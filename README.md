# `@hydrooj/plugin-mcp` — Hydro v5.0.7 MCP 插件

为 **Hydro v5.0.7** 提供标准 **Model Context Protocol (MCP, Streamable HTTP / JSON-RPC 2.0)** 服务端能力，支持在 Hydro 后台可视化配置多个 `Authorization` Token 与细粒度权限，让 AI 客户端直接安全地查询比赛结果、提交时间与每个最后 AC 提交。

---

## 提供的 MCP Tools

| 工具名 | 功能说明 |
| :--- | :--- |
| `list_contests` | 列出指定域下的比赛（起止时间、封榜状态、赛制、题数、参赛人数） |
| `get_contest_detail` | 获取单场比赛详情（题目列表 A~M、题名、气球颜色、封榜时间） |
| `get_contest_standings` | 获取比赛排行榜（排名、学校、队名、队员、过题数、罚时、每题通过时间与一血） |
| `get_contest_submissions` | 爬取比赛提交记录与精确提交时间（ISO 时间 + 距开赛秒/分钟数、结果、语言） |
| `get_team_last_ac_submissions` | 获取**每个最后 AC 的提交**（支持 `per_team_overall` 每队整场最后 AC、`per_team_problem` 每队每题最后 AC、`per_problem_last` 每题全网最后 AC） |
| `get_submission_detail` | 按 `submissionId` 查询单条提交详情（耗时、内存，开启 `allowCode` 时含源码） |

---

## 后台 Authorization 配置

在 Hydro 后台 **控制面板 → 插件配置 → `plugin-mcp`** 中可直接配置：

```yaml
plugin-mcp:
  enabled: true
  endpoint: /mcp
  requireAuth: true
  authHeader: authorization
  defaultDomainId: system
  tokens:
    - name: AI-Assistant
      token: your-secret-mcp-token
      enabled: true
      allowUnfrozen: false   # 是否允许读取封榜期间的真实结果
      allowCode: false       # 是否允许读取提交源代码
      allowedDomains: []     # 留空表示允许全部域
```

---

## MCP 客户端接入配置示例

适用于 Cursor / Claude Desktop / Antigravity / Dify 等支持 Streamable HTTP MCP 的客户端：

```json
{
  "mcpServers": {
    "hydro-contest": {
      "url": "http://127.0.0.1:8888/mcp",
      "headers": {
        "Authorization": "Bearer hydro-mcp-demo-token-2026"
      }
    }
  }
}
```

---

## 安装到 Hydro v5.0.7

```bash
hydrooj addon add /path/to/hydro-plugin-mcp
pm2 restart hydrooj
```
