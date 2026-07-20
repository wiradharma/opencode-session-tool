import { tool, type Plugin } from "@opencode-ai/plugin"
import Database from "bun:sqlite"
import { existsSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"

const DEFAULT_DB_PATH = join(homedir(), ".local/share/opencode/opencode.db")

function getDb(dbPath?: string) {
  const p = dbPath || DEFAULT_DB_PATH
  if (!existsSync(p)) throw new Error(`Database not found: ${p}`)
  return new Database(p, { readonly: true })
}

function query(dbPath: string | undefined, sql: string, params: any[] = []): any[] {
  const db = getDb(dbPath)
  try {
    return db.query(sql).all(...params)
  } finally {
    db.close()
  }
}

function queryOne(dbPath: string | undefined, sql: string, params: any[] = []): any | null {
  const db = getDb(dbPath)
  try {
    return db.query(sql).get(...params) || null
  } finally {
    db.close()
  }
}

// ── db_query actions ────────────────────────────────────────────────

function actGetSession(dbPath: string | undefined, args: Record<string, any>) {
  const { session_id, slug } = args
  if (session_id) return queryOne(dbPath, "SELECT * FROM session WHERE id = ?", [session_id])
  if (slug) return queryOne(dbPath, "SELECT * FROM session WHERE slug = ?", [slug])
  throw new Error("session_id or slug required")
}

function actGetSessionsList(dbPath: string | undefined, args: Record<string, any>) {
  const limit = args.limit ?? 50
  const offset = args.offset ?? 0
  const search = args.search
  const order = args.order === "asc" ? "ASC" : "DESC"

  let where = ""
  const params: any[] = []
  if (search) {
    where = "WHERE (metadata LIKE ? OR title LIKE ?)"
    params.push(`%${search}%`, `%${search}%`)
  }

  return query(dbPath, `SELECT * FROM session ${where} ORDER BY id ${order} LIMIT ? OFFSET ?`, [
    ...params,
    limit,
    offset,
  ])
}

function actGetSessionParts(dbPath: string | undefined, args: Record<string, any>) {
  const { session_id, limit = 100, offset = 0 } = args
  const rows = query(
    dbPath,
    `SELECT data, time_created FROM part WHERE session_id = ? ORDER BY time_created LIMIT ? OFFSET ?`,
    [session_id, limit, offset],
  )
  return rows.map((r: any) => {
    let parsed: any = {}
    try { parsed = JSON.parse(r.data) } catch {}
    return { type: parsed.type ?? "unknown", text: parsed.text ?? "", time_created: r.time_created }
  })
}

function actGetSessionOverview(dbPath: string | undefined, args: Record<string, any>) {
  const { session_id } = args
  const db = getDb(dbPath)
  try {
    const total = (db.query("SELECT COUNT(*) as count FROM part WHERE session_id = ?").get(session_id) as any)?.count ?? 0

    const typeRows = db.query("SELECT data FROM part WHERE session_id = ?").all(session_id) as any[]
    const typeCounts: Record<string, number> = {}
    for (const row of typeRows) {
      try {
        const parsed = JSON.parse(row.data)
        const t = parsed.type ?? "unknown"
        typeCounts[t] = (typeCounts[t] ?? 0) + 1
      } catch {}
    }

    const times = db
      .query("SELECT MIN(m.time_created) as first, MAX(m.time_created) as last FROM message m WHERE m.session_id = ?")
      .get(session_id) as any

    return {
      session_id,
      total_parts: total,
      type_counts: typeCounts,
      first_message_time: times?.first ?? null,
      last_message_time: times?.last ?? null,
    }
  } finally {
    db.close()
  }
}

function actSearchSessions(dbPath: string | undefined, args: Record<string, any>) {
  const keyword = args.keyword ?? args.search
  const limit = args.limit ?? 20
  const results: any[] = []

  const sessions = query(
    dbPath,
    `SELECT id, slug, title, metadata, model, time_created
     FROM session WHERE metadata LIKE ? OR title LIKE ? LIMIT ?`,
    [`%${keyword}%`, `%${keyword}%`, limit],
  )
  for (const s of sessions) {
    results.push({ type: "session", id: s.id, slug: s.slug, title: s.title, metadata: s.metadata, model: s.model, time_created: s.time_created })
  }

  const messages = query(
    dbPath,
    `SELECT session_id, data, time_created FROM message WHERE data LIKE ? LIMIT ?`,
    [`%${keyword}%`, limit],
  )
  for (const m of messages) {
    let parsed: any = {}
    try { parsed = JSON.parse(m.data) } catch {}
    const text = parsed.content ?? parsed.text ?? ""
    results.push({ type: "message", session_id: m.session_id, content: text.slice(0, 200) })
  }

  return results
}

function actGetTodos(dbPath: string | undefined, args: Record<string, any>) {
  const { session_id, status, limit = 50 } = args
  let where = "WHERE session_id = ?"
  const params: any[] = [session_id]
  if (status) {
    where += " AND status = ?"
    params.push(status)
  }
  return query(dbPath, `SELECT * FROM todo ${where} ORDER BY priority, time_created LIMIT ?`, [...params, limit])
}

function actGetEvents(dbPath: string | undefined, args: Record<string, any>) {
  const { session_id, event_type, limit = 50 } = args
  let where = "WHERE aggregate_id = ?"
  const params: any[] = [session_id]
  if (event_type) {
    where += " AND type LIKE ?"
    params.push(`%${event_type}%`)
  }
  const rows = query(dbPath, `SELECT id, type, data FROM event ${where} ORDER BY seq LIMIT ?`, [...params, limit])
  return rows.map((r: any) => {
    let parsed: any = {}
    try { parsed = JSON.parse(r.data) } catch {}
    return { id: r.id, type: r.type, data: parsed }
  })
}

function actGetSessionInput(dbPath: string | undefined, args: Record<string, any>) {
  const { session_id, limit = 50 } = args
  return query(dbPath, "SELECT * FROM session_input WHERE session_id = ? ORDER BY time_created LIMIT ?", [session_id, limit])
}

function actGetProjectInfo(dbPath: string | undefined) {
  return queryOne(dbPath, "SELECT * FROM project LIMIT 1")
}

function actGetWorkspaceInfo(dbPath: string | undefined) {
  return queryOne(dbPath, "SELECT * FROM workspace LIMIT 1")
}

const DB_ACTIONS: Record<string, (dbPath: string | undefined, args: Record<string, any>) => any> = {
  get_session: actGetSession,
  get_sessions_list: actGetSessionsList,
  get_session_parts: actGetSessionParts,
  get_session_overview: actGetSessionOverview,
  search_sessions: actSearchSessions,
  get_todos: actGetTodos,
  get_events: actGetEvents,
  get_session_input: actGetSessionInput,
  get_project_info: actGetProjectInfo,
  get_workspace_info: actGetWorkspaceInfo,
}

// ── log_parser actions ──────────────────────────────────────────────

function actParseSession(dbPath: string | undefined, args: Record<string, any>) {
  const { session_id, limit = 100, offset = 0 } = args
  const parts = actGetSessionParts(dbPath, { session_id, limit, offset })

  const conversation: any[] = []
  let current: any = null

  for (const part of parts) {
    if (part.type === "text") {
      if (!current) current = { role: "user", messages: [] }
      current.messages.push(part.text)
    } else if (part.type === "step-start" || part.type === "step-finish") {
      if (current) { conversation.push(current); current = null }
    } else if (part.type === "reasoning") {
      if (current) current.reasoning = part.text
    }
  }
  if (current) conversation.push(current)

  return {
    session_id,
    total_parts: parts.length,
    offset,
    limit,
    has_more: parts.length === limit,
    conversation,
    overview: actGetSessionOverview(dbPath, { session_id }),
  }
}

function actExtractConversationFlow(dbPath: string | undefined, args: Record<string, any>) {
  const parsed = actParseSession(dbPath, args)
  return parsed.conversation.map((turn: any) => ({
    role: turn.role ?? "unknown",
    messages: turn.messages ?? [],
    reasoning: (turn.reasoning ?? "").slice(0, 500),
    message_count: (turn.messages ?? []).length,
  }))
}

function actExtractDecisions(dbPath: string | undefined, args: Record<string, any>) {
  const flow = actExtractConversationFlow(dbPath, args)
  const keywords = ["ok", "yes", "do", "lets", "we will", "plan"]
  const decisions: any[] = []

  for (const turn of flow) {
    if (turn.role === "user") {
      for (const msg of turn.messages) {
        if (keywords.some((k) => msg.toLowerCase().includes(k))) {
          decisions.push({ type: "decision", context: msg.slice(0, 200) })
        }
      }
    }
  }
  return decisions
}

function actExtractCollaborationPatterns(dbPath: string | undefined, args: Record<string, any>) {
  const flow = actExtractConversationFlow(dbPath, args)
  let humanDirects = 0
  let aiExecutes = 0
  let corrections = 0

  for (const turn of flow) {
    if (turn.role === "user") {
      for (const msg of turn.messages) {
        const lower = msg.toLowerCase()
        if (["plan", "create", "implement", "show", "where", "how"].some((k) => lower.includes(k))) humanDirects++
        if (["wrong", "error", "fix", "what happen", "why"].some((k) => lower.includes(k))) corrections++
      }
    } else if (turn.role === "assistant") {
      for (const msg of turn.messages) {
        if (["implemented", "created", "completed", "updated"].some((k) => msg.toLowerCase().includes(k))) aiExecutes++
      }
    }
  }

  return {
    human_directs: humanDirects,
    ai_executes: aiExecutes,
    corrections,
    total_turns: flow.length,
    collaboration_ratio: `${humanDirects}:${aiExecutes}`,
  }
}

const LOG_ACTIONS: Record<string, (dbPath: string | undefined, args: Record<string, any>) => any> = {
  parse_session: actParseSession,
  extract_conversation_flow: actExtractConversationFlow,
  extract_decisions: actExtractDecisions,
  extract_collaboration_patterns: actExtractCollaborationPatterns,
}

// ── plugin ──────────────────────────────────────────────────────────

function runAction(actions: Record<string, (dbPath: string | undefined, args: Record<string, any>) => any>, action: string, args: Record<string, any>) {
  const fn = actions[action]
  if (!fn) throw new Error(`Unknown action: ${action}`)
  return fn(args.db_path, args)
}

function jsonOut(data: any): string {
  return typeof data === "string" ? data : JSON.stringify(data, null, 2)
}

export const OcSessionToolsPlugin: Plugin = async () => ({
  tool: {
    oc_session_db: tool({
      description:
        "Query OpenCode session database. " +
        "Actions: get_session, get_sessions_list, get_session_parts, get_session_overview, " +
        "search_sessions, get_todos, get_events, get_session_input, get_project_info, get_workspace_info",
      args: {
        action: tool.schema.string().describe("Database action to perform"),
        session_id: tool.schema.string().optional().describe("Session ID (required for most actions)"),
        slug: tool.schema.string().optional().describe("Session slug (alternative to session_id for get_session)"),
        db_path: tool.schema.string().optional().describe("Database path (defaults to ~/.local/share/opencode/opencode.db)"),
        limit: tool.schema.number().optional().describe("Max results (default 50)"),
        offset: tool.schema.number().optional().describe("Pagination offset (default 0)"),
        search: tool.schema.string().optional().describe("Search keyword"),
        status: tool.schema.string().optional().describe("Filter by status"),
        event_type: tool.schema.string().optional().describe("Filter by event type"),
        order: tool.schema.string().optional().describe("Sort order: asc or desc (default desc)"),
      },
      async execute(args) {
        return { title: `db: ${args.action}`, output: jsonOut(runAction(DB_ACTIONS, args.action, args)) }
      },
    }),

    oc_session_log: tool({
      description:
        "Parse OpenCode session logs. " +
        "Actions: parse_session, extract_conversation_flow, extract_decisions, extract_collaboration_patterns",
      args: {
        action: tool.schema.string().describe("Parser action to perform"),
        session_id: tool.schema.string().describe("Session ID"),
        db_path: tool.schema.string().optional().describe("Database path"),
        limit: tool.schema.number().optional().describe("Max parts (default 100)"),
        offset: tool.schema.number().optional().describe("Pagination offset (default 0)"),
      },
      async execute(args) {
        return { title: `log: ${args.action}`, output: jsonOut(runAction(LOG_ACTIONS, args.action, args)) }
      },
    }),
  },
})

export default OcSessionToolsPlugin
