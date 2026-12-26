import crypto from 'crypto';
import {
    Context,
    Handler,
    Logger,
    Schema,
} from 'hydrooj';
import {
    executeMcpTool,
    MCP_TOOLS,
    McpAuthContext,
    McpPluginConfig,
    McpTokenConfig,
} from './lib/mcpTools';

export const name = 'mcp';
const logger = new Logger('mcp');

const MCP_PROTOCOL_VERSION = '2025-03-26';

const TokenItemSchema = Schema.object({
    name: Schema.string().default('default').description('令牌备注名（如 AI 客户端名称）'),
    token: Schema.string().required().description('鉴权密钥（请求头 Authorization: Bearer <密钥>）'),
    enabled: Schema.boolean().default(true).description('是否启用该令牌'),
    allowUnfrozen: Schema.boolean().default(false).description('允许读取封榜期间的真实未封榜结果'),
    allowCode: Schema.boolean().default(false).description('允许读取提交的源代码'),
    allowedDomains: Schema.array(Schema.string()).default([]).description('允许访问的域 ID 列表（留空表示允许全部域）'),
});

export const Config = Schema.object({
    enabled: Schema.boolean().default(true).description('是否启用 Hydro MCP 服务'),
    endpoint: Schema.string().default('/mcp').description('MCP 服务挂载路径（默认 /mcp）'),
    requireAuth: Schema.boolean().default(true).description('是否开启 Authorization 鉴权'),
    authHeader: Schema.string().default('authorization').description('鉴权请求头名称（默认 authorization，可改 x-api-key 等）'),
    defaultDomainId: Schema.string().default('system').description('工具未传 domainId 时的默认域 ID'),
    tokens: Schema.array(TokenItemSchema).default([]).role('table').description('MCP 授权令牌列表（Authorization 配置）'),
}).description('Hydro MCP 服务配置');

function safeEqual(a: string, b: string): boolean {
    const bufA = Buffer.from(a, 'utf8');
    const bufB = Buffer.from(b, 'utf8');
    if (bufA.length !== bufB.length) return false;
    return crypto.timingSafeEqual(bufA, bufB);
}

function extractRawToken(headerValue: unknown): string {
    if (!headerValue) return '';
    const str = Array.isArray(headerValue) ? String(headerValue[0] || '') : String(headerValue);
    const trimmed = str.trim();
    if (/^bearer\s+/i.test(trimmed)) {
        return trimmed.replace(/^bearer\s+/i, '').trim();
    }
    return trimmed;
}

function authenticate(headers: Record<string, any>, config: McpPluginConfig): McpAuthContext | null {
    if (!config.requireAuth) {
        return {
            tokenName: 'anonymous',
            allowUnfrozen: false,
            allowCode: false,
            allowedDomains: [],
        };
    }

    const headerName = (config.authHeader || 'authorization').toLowerCase();
    const rawToken = extractRawToken(headers[headerName]);
    if (!rawToken) return null;

    const activeTokens: McpTokenConfig[] = (config.tokens || []).filter((t) => t && t.enabled !== false && t.token);
    for (const item of activeTokens) {
        if (safeEqual(rawToken, item.token)) {
            return {
                tokenName: item.name || 'token',
                allowUnfrozen: Boolean(item.allowUnfrozen),
                allowCode: Boolean(item.allowCode),
                allowedDomains: Array.isArray(item.allowedDomains) ? item.allowedDomains.filter(Boolean) : [],
            };
        }
    }
    return null;
}

interface JsonRpcRequest {
    jsonrpc?: string;
    id?: string | number | null;
    method?: string;
    params?: Record<string, any>;
}

function jsonRpcResult(id: string | number | null | undefined, result: any) {
    return {
        jsonrpc: '2.0',
        id: id ?? null,
        result,
    };
}

function jsonRpcError(id: string | number | null | undefined, code: number, message: string, data?: any) {
    return {
        jsonrpc: '2.0',
        id: id ?? null,
        error: {
            code,
            message,
            ...(data !== undefined ? { data } : {}),
        },
    };
}

export async function apply(ctx: Context, config: McpPluginConfig) {
    if (config.enabled === false) {
        logger.info('Hydro MCP plugin is disabled by config.');
        return;
    }

    const endpointPath = (config.endpoint || '/mcp').startsWith('/')
        ? (config.endpoint || '/mcp')
        : `/${config.endpoint}`;

    class McpEndpointHandler extends Handler {
        noCheckPermView = true;
        notUsage = true;
        allowCors = true;

        private setCorsHeaders() {
            this.response.addHeader('Access-Control-Allow-Origin', '*');
            this.response.addHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            this.response.addHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-API-Key, Mcp-Session-Id');
        }

        async options() {
            this.setCorsHeaders();
            this.response.status = 204;
            this.response.body = '';
        }

        async get() {
            this.setCorsHeaders();
            const auth = authenticate(this.request.headers, config);
            if (!auth) {
                this.response.status = 401;
                this.response.body = {
                    error: 'Unauthorized',
                    message: `Missing or invalid ${config.authHeader || 'Authorization'} token`,
                };
                return;
            }
            this.response.body = {
                name: 'hydro-mcp',
                version: '1.0.0',
                protocolVersion: MCP_PROTOCOL_VERSION,
                transport: 'streamable-http',
                endpoint: endpointPath,
                authenticatedAs: auth.tokenName,
                permissions: {
                    allowUnfrozen: auth.allowUnfrozen,
                    allowCode: auth.allowCode,
                    allowedDomains: auth.allowedDomains.length ? auth.allowedDomains : ['*'],
                },
                tools: MCP_TOOLS.map((t) => t.name),
            };
        }

        async post() {
            this.setCorsHeaders();
            const auth = authenticate(this.request.headers, config);
            if (!auth) {
                this.response.status = 401;
                this.response.body = jsonRpcError(
                    null,
                    -32001,
                    `Unauthorized: missing or invalid ${config.authHeader || 'Authorization'} token`,
                );
                return;
            }

            const rawBody = (this.context?.request?.body ?? this.request.body) as JsonRpcRequest | JsonRpcRequest[];
            if (!rawBody || typeof rawBody !== 'object') {
                this.response.status = 400;
                this.response.body = jsonRpcError(null, -32700, 'Parse error: expected JSON-RPC 2.0 object');
                return;
            }

            const handleSingle = async (req: JsonRpcRequest) => {
                const { id, method, params } = req;
                if (!method || typeof method !== 'string') {
                    return jsonRpcError(id, -32600, 'Invalid Request: missing method');
                }

                // Notifications (no id)
                if (method.startsWith('notifications/')) {
                    return null;
                }

                if (method === 'initialize') {
                    return jsonRpcResult(id, {
                        protocolVersion: MCP_PROTOCOL_VERSION,
                        capabilities: {
                            tools: { listChanged: false },
                        },
                        serverInfo: {
                            name: 'hydro-mcp',
                            version: '1.0.0',
                        },
                        instructions: 'Hydro v5.0.7 MCP Server. Use list_contests, get_contest_standings, get_contest_submissions, and get_team_last_ac_submissions to inspect contest results.',
                    });
                }

                if (method === 'ping') {
                    return jsonRpcResult(id, {});
                }

                if (method === 'tools/list') {
                    return jsonRpcResult(id, { tools: MCP_TOOLS });
                }

                if (method === 'tools/call') {
                    const toolName = String(params?.name || '');
                    const toolArgs = (params?.arguments && typeof params.arguments === 'object') ? params.arguments : {};
                    try {
                        const data = await executeMcpTool(
                            toolName,
                            toolArgs,
                            auth,
                            config.defaultDomainId || 'system',
                        );
                        return jsonRpcResult(id, {
                            content: [
                                {
                                    type: 'text',
                                    text: JSON.stringify(data, null, 2),
                                },
                            ],
                            structuredContent: data,
                            isError: false,
                        });
                    } catch (err) {
                        const msg = err instanceof Error ? err.message : String(err);
                        return jsonRpcResult(id, {
                            content: [
                                {
                                    type: 'text',
                                    text: `Error: ${msg}`,
                                },
                            ],
                            isError: true,
                        });
                    }
                }

                return jsonRpcError(id, -32601, `Method not found: ${method}`);
            };

            if (Array.isArray(rawBody)) {
                const results = (await Promise.all(rawBody.map(handleSingle))).filter((r) => r !== null);
                if (!results.length) {
                    this.response.status = 202;
                    this.response.body = '';
                    return;
                }
                this.response.body = results;
                return;
            }

            const result = await handleSingle(rawBody);
            if (result === null) {
                this.response.status = 202;
                this.response.body = '';
                return;
            }
            this.response.body = result;
        }
    }

    ctx.Route('hydro_mcp_endpoint', endpointPath, McpEndpointHandler);
    logger.info('Hydro MCP server registered at %s (requireAuth=%s, tokens=%d)', endpointPath, config.requireAuth, (config.tokens || []).length);
}
