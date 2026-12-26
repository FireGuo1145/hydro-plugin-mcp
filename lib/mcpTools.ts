import {
    ContestJournalEntry,
    ContestModel,
    getAlphabeticId,
    ObjectId,
    ProblemModel,
    RecordModel,
    STATUS,
    Tdoc,
    UserModel,
} from 'hydrooj';

export interface McpTokenConfig {
    name: string;
    token: string;
    enabled: boolean;
    allowUnfrozen: boolean;
    allowCode: boolean;
    allowedDomains: string[];
}

export interface McpPluginConfig {
    enabled: boolean;
    endpoint: string;
    requireAuth: boolean;
    authHeader: string;
    defaultDomainId: string;
    tokens: McpTokenConfig[];
}

export interface McpAuthContext {
    tokenName: string;
    allowUnfrozen: boolean;
    allowCode: boolean;
    allowedDomains: string[];
}

const STATUS_NAMES: Record<number, string> = {
    [STATUS.STATUS_WAITING]: 'WAITING',
    [STATUS.STATUS_ACCEPTED]: 'ACCEPTED',
    [STATUS.STATUS_WRONG_ANSWER]: 'WRONG_ANSWER',
    [STATUS.STATUS_TIME_LIMIT_EXCEEDED]: 'TIME_LIMIT_EXCEEDED',
    [STATUS.STATUS_MEMORY_LIMIT_EXCEEDED]: 'MEMORY_LIMIT_EXCEEDED',
    [STATUS.STATUS_OUTPUT_LIMIT_EXCEEDED]: 'OUTPUT_LIMIT_EXCEEDED',
    [STATUS.STATUS_RUNTIME_ERROR]: 'RUNTIME_ERROR',
    [STATUS.STATUS_COMPILE_ERROR]: 'COMPILE_ERROR',
    [STATUS.STATUS_SYSTEM_ERROR]: 'SYSTEM_ERROR',
    [STATUS.STATUS_CANCELED]: 'CANCELED',
    [STATUS.STATUS_ETC]: 'ETC',
    [STATUS.STATUS_COMPILING]: 'COMPILING',
    [STATUS.STATUS_JUDGING]: 'JUDGING',
    [STATUS.STATUS_FETCHED]: 'FETCHED',
};

const NO_PENALTY_STATUSES = new Set<number>([
    STATUS.STATUS_ACCEPTED,
    STATUS.STATUS_COMPILE_ERROR,
    STATUS.STATUS_FORMAT_ERROR,
    STATUS.STATUS_CANCELED,
    STATUS.STATUS_SYSTEM_ERROR,
    STATUS.STATUS_WAITING,
    STATUS.STATUS_COMPILING,
    STATUS.STATUS_JUDGING,
    STATUS.STATUS_FETCHED,
]);

export const MCP_TOOLS = [
    {
        name: 'list_contests',
        description: 'List contests in a Hydro domain with start/end time, lock status, rule, problem count and participant count.',
        inputSchema: {
            type: 'object',
            properties: {
                domainId: { type: 'string', description: 'Hydro domain ID (defaults to plugin defaultDomainId)' },
                rule: { type: 'string', enum: ['acm', 'oi', 'ioi', 'ledo', 'strictioi'], description: 'Optional contest rule filter' },
                query: { type: 'string', description: 'Optional title substring filter' },
                limit: { type: 'number', description: 'Max contests to return (default 20, max 100)' },
            },
        },
    },
    {
        name: 'get_contest_detail',
        description: 'Get full metadata of a single contest including problems (A, B, C...), schedule, lock/freeze state, and balloon colors.',
        inputSchema: {
            type: 'object',
            required: ['contestId'],
            properties: {
                domainId: { type: 'string', description: 'Hydro domain ID' },
                contestId: { type: 'string', description: 'Contest 24-char ObjectId' },
            },
        },
    },
    {
        name: 'get_contest_standings',
        description: 'Get computed ACM/XCPC contest standings (rank, school, team, members, solved, penalty, per-problem status, first blood). Respects freeze unless token has allowUnfrozen.',
        inputSchema: {
            type: 'object',
            required: ['contestId'],
            properties: {
                domainId: { type: 'string', description: 'Hydro domain ID' },
                contestId: { type: 'string', description: 'Contest 24-char ObjectId' },
                includeUnofficial: { type: 'boolean', description: 'Include unofficial/star teams (default true)' },
                includeUnfrozen: { type: 'boolean', description: 'Request unfrozen realtime data (requires token allowUnfrozen=true)' },
                school: { type: 'string', description: 'Optional school filter (substring match)' },
                group: { type: 'string', description: 'Optional group filter (e.g. official, unofficial, girls)' },
                limit: { type: 'number', description: 'Max rows to return (default 100, max 500)' },
            },
        },
    },
    {
        name: 'get_contest_submissions',
        description: 'Fetch contest submissions with exact submission timestamps (ISO + contest offset seconds/minutes), team info, problem letter, verdict and language.',
        inputSchema: {
            type: 'object',
            required: ['contestId'],
            properties: {
                domainId: { type: 'string', description: 'Hydro domain ID' },
                contestId: { type: 'string', description: 'Contest 24-char ObjectId' },
                teamId: { type: 'string', description: 'Optional team/user ID filter' },
                problemLetter: { type: 'string', description: 'Optional problem letter filter (e.g. A, B, C)' },
                status: { type: 'string', description: 'Optional status filter (e.g. ACCEPTED, WRONG_ANSWER, FROZEN)' },
                includeUnfrozen: { type: 'boolean', description: 'Request unfrozen verdicts (requires token allowUnfrozen=true)' },
                limit: { type: 'number', description: 'Max submissions to return (default 100, max 1000)' },
            },
        },
    },
    {
        name: 'get_team_last_ac_submissions',
        description: 'Get the last Accepted (AC) submission for each team/problem or each team overall, including exact submit time, contest offset, language, and optional source code (if token allowCode=true).',
        inputSchema: {
            type: 'object',
            required: ['contestId'],
            properties: {
                domainId: { type: 'string', description: 'Hydro domain ID' },
                contestId: { type: 'string', description: 'Contest 24-char ObjectId' },
                mode: {
                    type: 'string',
                    enum: ['per_team_overall', 'per_team_problem', 'per_problem_last'],
                    description: 'per_team_overall: last AC of each team across the contest; per_team_problem: last AC of each team on each problem; per_problem_last: latest AC on each problem across all teams (default per_team_overall)',
                },
                teamId: { type: 'string', description: 'Optional team/user ID filter' },
                problemLetter: { type: 'string', description: 'Optional problem letter filter (e.g. A, B)' },
                includeCode: { type: 'boolean', description: 'Include source code & runtime/memory (requires token allowCode=true)' },
                includeUnfrozen: { type: 'boolean', description: 'Include AC submissions during freeze (requires token allowUnfrozen=true)' },
                limit: { type: 'number', description: 'Max items to return (default 200, max 1000)' },
            },
        },
    },
    {
        name: 'get_submission_detail',
        description: 'Get detailed info of a single submission by submission_id (submit time, judge time, verdict, runtime, memory, and optional source code if token allowCode=true).',
        inputSchema: {
            type: 'object',
            required: ['submissionId'],
            properties: {
                domainId: { type: 'string', description: 'Hydro domain ID' },
                submissionId: { type: 'string', description: 'Submission 24-char ObjectId' },
                includeCode: { type: 'boolean', description: 'Include source code (requires token allowCode=true)' },
            },
        },
    },
];

function checkDomainAllowed(domainId: string, auth: McpAuthContext) {
    if (auth.allowedDomains.length > 0 && !auth.allowedDomains.includes(domainId)) {
        throw new Error(`Access denied for domain "${domainId}"`);
    }
}

function resolveStatus(tdoc: Tdoc, statusCode: number, submitMs: number, allowUnfrozen: boolean): string {
    const isLocked = ContestModel.isLocked(tdoc);
    if (isLocked && tdoc.lockAt && submitMs > tdoc.lockAt.getTime() && !allowUnfrozen) {
        return 'FROZEN';
    }
    return STATUS_NAMES[statusCode] || `STATUS_${statusCode}`;
}

function getSubmitMs(entry: ContestJournalEntry): number {
    const oid = entry.rid instanceof ObjectId ? entry.rid : new ObjectId(entry.rid);
    return oid.getTimestamp().getTime();
}

function parseMembers(udoc: any): string[] {
    if (!udoc || !udoc.members) return [];
    if (Array.isArray(udoc.members)) return udoc.members.map((m: any) => String(m).trim()).filter(Boolean);
    if (typeof udoc.members === 'string') return udoc.members.split(/[,，]/).map((m: string) => m.trim()).filter(Boolean);
    return [];
}

export async function executeMcpTool(
    toolName: string,
    args: Record<string, any>,
    auth: McpAuthContext,
    defaultDomainId: string,
) {
    const domainId = String(args?.domainId || defaultDomainId || 'system');
    checkDomainAllowed(domainId, auth);

    if (toolName === 'list_contests') {
        const limit = Math.min(100, Math.max(1, Number(args?.limit) || 20));
        const filter: Record<string, any> = {};
        if (args?.rule) filter.rule = String(args.rule);
        const all = await ContestModel.getMulti(domainId, filter).sort({ beginAt: -1 }).limit(limit * 2).toArray();
        const q = String(args?.query || '').trim().toLowerCase();
        const filtered = q ? all.filter((c) => c.title.toLowerCase().includes(q)) : all;
        const now = Date.now();
        return {
            domainId,
            count: Math.min(filtered.length, limit),
            contests: filtered.slice(0, limit).map((tdoc) => ({
                contestId: tdoc.docId.toHexString(),
                title: tdoc.title,
                rule: tdoc.rule,
                beginAt: tdoc.beginAt.toISOString(),
                endAt: tdoc.endAt.toISOString(),
                lockAt: tdoc.lockAt ? tdoc.lockAt.toISOString() : null,
                isLocked: ContestModel.isLocked(tdoc),
                isUnlocked: Boolean(tdoc.unlocked),
                status: now < tdoc.beginAt.getTime()
                    ? 'UPCOMING'
                    : now >= tdoc.endAt.getTime()
                        ? 'ENDED'
                        : (ContestModel.isLocked(tdoc) ? 'FROZEN' : 'RUNNING'),
                problemCount: tdoc.pids.length,
                attendCount: tdoc.attend || 0,
            })),
        };
    }

    if (toolName === 'get_contest_detail') {
        const contestId = String(args?.contestId || '');
        if (!ObjectId.isValid(contestId)) throw new Error('Invalid contestId');
        const tdoc = await ContestModel.get(domainId, new ObjectId(contestId));
        if (!tdoc) throw new Error(`Contest ${contestId} not found`);
        const pdict = await ProblemModel.getList(domainId, tdoc.pids, true, true, ['title', 'docId', 'pid']);
        return {
            domainId,
            contestId: tdoc.docId.toHexString(),
            title: tdoc.title,
            rule: tdoc.rule,
            beginAt: tdoc.beginAt.toISOString(),
            endAt: tdoc.endAt.toISOString(),
            lockAt: tdoc.lockAt ? tdoc.lockAt.toISOString() : null,
            isLocked: ContestModel.isLocked(tdoc),
            isUnlocked: Boolean(tdoc.unlocked),
            attendCount: tdoc.attend || 0,
            problems: tdoc.pids.map((pid, idx) => ({
                index: idx,
                letter: getAlphabeticId(idx),
                pid,
                title: pdict[pid]?.title || `Problem ${getAlphabeticId(idx)}`,
                balloon: tdoc.balloon?.[pid] || null,
            })),
        };
    }

    if (toolName === 'get_contest_standings') {
        const contestId = String(args?.contestId || '');
        if (!ObjectId.isValid(contestId)) throw new Error('Invalid contestId');
        const tdoc = await ContestModel.get(domainId, new ObjectId(contestId));
        if (!tdoc) throw new Error(`Contest ${contestId} not found`);

        const useUnfrozen = Boolean(args?.includeUnfrozen) && auth.allowUnfrozen;
        const includeUnofficial = args?.includeUnofficial !== false;
        const schoolFilter = String(args?.school || '').trim().toLowerCase();
        const groupFilter = String(args?.group || '').trim();
        const limit = Math.min(500, Math.max(1, Number(args?.limit) || 100));

        const tsdocs = await ContestModel.getMultiStatus(domainId, { docId: tdoc.docId }).toArray();
        const udict = tsdocs.length ? await UserModel.getList(domainId, tsdocs.map((i) => i.uid)) : {};

        const firstBloodMs: Record<number, number> = {};
        const rows: any[] = [];

        for (const tsdoc of tsdocs) {
            const udoc: any = udict[tsdoc.uid];
            if (!udoc) continue;
            const official = !tsdoc.unrank;
            if (!includeUnofficial && !official) continue;
            const groups = [
                ...(Array.isArray(udoc.group) ? udoc.group.filter((g: any) => typeof g === 'string' && !Number.isSafeInteger(+g)) : []),
                official ? 'official' : 'unofficial',
            ];
            if (groupFilter && !groups.includes(groupFilter)) continue;
            if (schoolFilter && !(udoc.school || '').toLowerCase().includes(schoolFilter)) continue;

            const journal = (tsdoc.journal || [])
                .slice()
                .sort((a, b) => getSubmitMs(a) - getSubmitMs(b));

            const probState: Record<string, any> = {};
            let solved = 0;
            let penaltyMinutes = 0;

            for (let p = 0; p < tdoc.pids.length; p++) {
                probState[getAlphabeticId(p)] = {
                    solved: false,
                    firstBlood: false,
                    wrongAttempts: 0,
                    pendingAttempts: 0,
                    solvedTimeMinutes: null,
                    solvedAt: null,
                };
            }

            for (const entry of journal) {
                const pIdx = tdoc.pids.indexOf(entry.pid);
                if (pIdx < 0) continue;
                const letter = getAlphabeticId(pIdx);
                const cell = probState[letter];
                if (cell.solved) continue;

                const submitMs = getSubmitMs(entry);
                const st = resolveStatus(tdoc, entry.status, submitMs, useUnfrozen);
                if (st === 'ACCEPTED') {
                    cell.solved = true;
                    const offsetMs = Math.max(0, submitMs - tdoc.beginAt.getTime());
                    const mins = Math.floor(offsetMs / 60000);
                    cell.solvedTimeMinutes = mins;
                    cell.solvedAt = new Date(submitMs).toISOString();
                    solved++;
                    penaltyMinutes += mins + cell.wrongAttempts * 20;
                    if (official && (firstBloodMs[pIdx] === undefined || offsetMs < firstBloodMs[pIdx])) {
                        firstBloodMs[pIdx] = offsetMs;
                    }
                } else if (st === 'FROZEN' || st === 'PENDING' || st === 'WAITING' || st === 'JUDGING' || st === 'COMPILING') {
                    cell.pendingAttempts++;
                } else if (!NO_PENALTY_STATUSES.has(entry.status)) {
                    cell.wrongAttempts++;
                }
            }

            rows.push({
                teamId: String(tsdoc.uid),
                name: udoc.displayName || udoc.uname,
                school: udoc.school || '',
                members: parseMembers(udoc),
                coach: udoc.coach || '',
                seat: udoc.seat || '',
                official,
                groups,
                solved,
                penaltyMinutes,
                problems: probState,
            });
        }

        // Mark first blood
        for (const r of rows) {
            if (!r.official) continue;
            for (let p = 0; p < tdoc.pids.length; p++) {
                const letter = getAlphabeticId(p);
                const cell = r.problems[letter];
                if (cell.solved && cell.solvedAt) {
                    const offsetMs = Math.max(0, new Date(cell.solvedAt).getTime() - tdoc.beginAt.getTime());
                    if (firstBloodMs[p] === offsetMs) cell.firstBlood = true;
                }
            }
        }

        rows.sort((a, b) => (b.solved - a.solved) || (a.penaltyMinutes - b.penaltyMinutes) || a.name.localeCompare(b.name));

        let officialIdx = 0;
        let lastSolved = -1;
        let lastPenalty = -1;
        let curRank = 0;
        for (const r of rows) {
            if (r.official) {
                officialIdx++;
                if (r.solved !== lastSolved || r.penaltyMinutes !== lastPenalty) {
                    curRank = officialIdx;
                    lastSolved = r.solved;
                    lastPenalty = r.penaltyMinutes;
                }
                r.rank = curRank;
            } else {
                r.rank = null;
            }
        }

        return {
            domainId,
            contestId: tdoc.docId.toHexString(),
            title: tdoc.title,
            isLocked: ContestModel.isLocked(tdoc),
            unfrozenView: useUnfrozen,
            totalTeams: rows.length,
            standings: rows.slice(0, limit),
        };
    }

    if (toolName === 'get_contest_submissions') {
        const contestId = String(args?.contestId || '');
        if (!ObjectId.isValid(contestId)) throw new Error('Invalid contestId');
        const tdoc = await ContestModel.get(domainId, new ObjectId(contestId));
        if (!tdoc) throw new Error(`Contest ${contestId} not found`);

        const useUnfrozen = Boolean(args?.includeUnfrozen) && auth.allowUnfrozen;
        const teamIdFilter = args?.teamId ? String(args.teamId) : '';
        const letterFilter = args?.problemLetter ? String(args.problemLetter).toUpperCase() : '';
        const statusFilter = args?.status ? String(args.status).toUpperCase() : '';
        const limit = Math.min(1000, Math.max(1, Number(args?.limit) || 100));

        const query: Record<string, any> = { docId: tdoc.docId };
        if (teamIdFilter && Number.isSafeInteger(+teamIdFilter)) query.uid = +teamIdFilter;
        const tsdocs = await ContestModel.getMultiStatus(domainId, query).toArray();
        const udict = tsdocs.length ? await UserModel.getList(domainId, tsdocs.map((i) => i.uid)) : {};

        const items: any[] = [];
        for (const tsdoc of tsdocs) {
            const udoc: any = udict[tsdoc.uid];
            for (const entry of tsdoc.journal || []) {
                const pIdx = tdoc.pids.indexOf(entry.pid);
                if (pIdx < 0) continue;
                const letter = getAlphabeticId(pIdx);
                if (letterFilter && letter !== letterFilter) continue;
                const submitMs = getSubmitMs(entry);
                const statusStr = resolveStatus(tdoc, entry.status, submitMs, useUnfrozen);
                if (statusFilter && statusStr !== statusFilter) continue;

                const offsetSec = Math.floor((submitMs - tdoc.beginAt.getTime()) / 1000);
                items.push({
                    submissionId: (entry.rid instanceof ObjectId ? entry.rid : new ObjectId(entry.rid)).toHexString(),
                    teamId: String(tsdoc.uid),
                    teamName: udoc ? (udoc.displayName || udoc.uname) : String(tsdoc.uid),
                    school: udoc?.school || '',
                    problemLetter: letter,
                    pid: entry.pid,
                    status: statusStr,
                    score: statusStr === 'FROZEN' ? null : (entry.score ?? null),
                    language: entry.lang || '',
                    submitTime: new Date(submitMs).toISOString(),
                    contestOffsetSeconds: offsetSec,
                    contestOffsetMinutes: Math.floor(Math.max(0, offsetSec) / 60),
                });
            }
        }

        items.sort((a, b) => new Date(b.submitTime).getTime() - new Date(a.submitTime).getTime());
        return {
            domainId,
            contestId: tdoc.docId.toHexString(),
            title: tdoc.title,
            unfrozenView: useUnfrozen,
            totalMatched: items.length,
            submissions: items.slice(0, limit),
        };
    }

    if (toolName === 'get_team_last_ac_submissions') {
        const contestId = String(args?.contestId || '');
        if (!ObjectId.isValid(contestId)) throw new Error('Invalid contestId');
        const tdoc = await ContestModel.get(domainId, new ObjectId(contestId));
        if (!tdoc) throw new Error(`Contest ${contestId} not found`);

        const mode = String(args?.mode || 'per_team_overall');
        const useUnfrozen = Boolean(args?.includeUnfrozen) && auth.allowUnfrozen;
        const includeCode = Boolean(args?.includeCode) && auth.allowCode;
        const teamIdFilter = args?.teamId ? String(args.teamId) : '';
        const letterFilter = args?.problemLetter ? String(args.problemLetter).toUpperCase() : '';
        const limit = Math.min(1000, Math.max(1, Number(args?.limit) || 200));

        const query: Record<string, any> = { docId: tdoc.docId };
        if (teamIdFilter && Number.isSafeInteger(+teamIdFilter)) query.uid = +teamIdFilter;
        const tsdocs = await ContestModel.getMultiStatus(domainId, query).toArray();
        const udict = tsdocs.length ? await UserModel.getList(domainId, tsdocs.map((i) => i.uid)) : {};

        const bucket = new Map<string, any>();

        for (const tsdoc of tsdocs) {
            const udoc: any = udict[tsdoc.uid];
            for (const entry of tsdoc.journal || []) {
                const pIdx = tdoc.pids.indexOf(entry.pid);
                if (pIdx < 0) continue;
                const letter = getAlphabeticId(pIdx);
                if (letterFilter && letter !== letterFilter) continue;
                const submitMs = getSubmitMs(entry);
                const statusStr = resolveStatus(tdoc, entry.status, submitMs, useUnfrozen);
                if (statusStr !== 'ACCEPTED') continue;

                const key = mode === 'per_team_problem'
                    ? `${tsdoc.uid}:${letter}`
                    : mode === 'per_problem_last'
                        ? letter
                        : String(tsdoc.uid);

                const prev = bucket.get(key);
                if (!prev || submitMs >= prev._submitMs) {
                    const offsetSec = Math.floor((submitMs - tdoc.beginAt.getTime()) / 1000);
                    bucket.set(key, {
                        _submitMs: submitMs,
                        submissionId: (entry.rid instanceof ObjectId ? entry.rid : new ObjectId(entry.rid)).toHexString(),
                        teamId: String(tsdoc.uid),
                        teamName: udoc ? (udoc.displayName || udoc.uname) : String(tsdoc.uid),
                        school: udoc?.school || '',
                        official: !tsdoc.unrank,
                        problemLetter: letter,
                        pid: entry.pid,
                        language: entry.lang || '',
                        submitTime: new Date(submitMs).toISOString(),
                        contestOffsetSeconds: offsetSec,
                        contestOffsetMinutes: Math.floor(Math.max(0, offsetSec) / 60),
                    });
                }
            }
        }

        let results = Array.from(bucket.values())
            .sort((a, b) => b._submitMs - a._submitMs)
            .slice(0, limit);

        if (includeCode && results.length) {
            const rids = results.map((r) => new ObjectId(r.submissionId));
            const rdict = await RecordModel.getList(domainId, rids, ['_id', 'code', 'time', 'memory', 'judgeAt']);
            results = results.map((r) => {
                const rdoc: any = rdict[r.submissionId];
                return {
                    ...r,
                    runtimeMs: rdoc?.time ?? null,
                    memoryKb: rdoc?.memory ?? null,
                    code: rdoc?.code ?? null,
                };
            });
        }

        const cleaned = results.map(({ _submitMs, ...rest }) => rest);
        return {
            domainId,
            contestId: tdoc.docId.toHexString(),
            title: tdoc.title,
            mode,
            unfrozenView: useUnfrozen,
            codeIncluded: includeCode,
            count: cleaned.length,
            lastAcSubmissions: cleaned,
        };
    }

    if (toolName === 'get_submission_detail') {
        const submissionId = String(args?.submissionId || '');
        if (!ObjectId.isValid(submissionId)) throw new Error('Invalid submissionId');
        const rdoc: any = await RecordModel.get(domainId, new ObjectId(submissionId));
        if (!rdoc) throw new Error(`Submission ${submissionId} not found`);

        let statusStr = STATUS_NAMES[rdoc.status] || `STATUS_${rdoc.status}`;
        const submitMs = rdoc._id.getTimestamp().getTime();
        if (rdoc.contest) {
            const tdoc = await ContestModel.get(domainId, rdoc.contest).catch(() => null);
            if (tdoc) statusStr = resolveStatus(tdoc, rdoc.status, submitMs, auth.allowUnfrozen);
        }

        const includeCode = Boolean(args?.includeCode) && auth.allowCode && statusStr !== 'FROZEN';
        return {
            domainId,
            submissionId: rdoc._id.toHexString(),
            contestId: rdoc.contest ? rdoc.contest.toHexString() : null,
            teamId: String(rdoc.uid),
            pid: rdoc.pid,
            status: statusStr,
            score: statusStr === 'FROZEN' ? null : rdoc.score,
            language: rdoc.lang || '',
            submitTime: new Date(submitMs).toISOString(),
            judgeAt: rdoc.judgeAt ? new Date(rdoc.judgeAt).toISOString() : null,
            runtimeMs: statusStr === 'FROZEN' ? null : (rdoc.time ?? null),
            memoryKb: statusStr === 'FROZEN' ? null : (rdoc.memory ?? null),
            ...(includeCode ? { code: rdoc.code || '' } : {}),
        };
    }

    throw new Error(`Unknown tool: ${toolName}`);
}
