# oc-session-tools

Pure Bun/TypeScript opencode plugin for querying OpenCode session data. No Python dependency.

## What It Does

Exposes two native opencode tools:

| Tool | Purpose |
|------|---------|
| `oc_session_db` | Query the OpenCode SQLite database (sessions, parts, todos, events, etc.) |
| `oc_session_log` | Parse and analyze session conversation logs |

## Installation

### 1. Copy the plugin

```bash
cp oc-session-tools.ts ~/.config/opencode/plugins/
```

### 2. Register in config

Add to your `~/.config/opencode/opencode.json` (global) or `<project>/opencode.json` (per-project):

```json
{
  "plugin": ["~/.config/opencode/plugins/oc-session-tools.ts"]
}
```

Or copy the provided config:

```bash
cat opencode.json  # shows the snippet above
```

### 3. Restart opencode

The plugin auto-loads on startup. Two new tools will be available: `oc_session_db` and `oc_session_log`.

## Usage

The agent calls these as native tool calls — no bash wrapping needed.

### oc_session_db

```typescript
// List sessions
oc_session_db(action="get_sessions_list", limit=10)

// Get session overview
oc_session_db(action="get_session_overview", session_id="ses_...")

// Search sessions
oc_session_db(action="search_sessions", search="agents")

// Get session parts (paginated)
oc_session_db(action="get_session_parts", session_id="ses_...", limit=50, offset=0)

// Get todos
oc_session_db(action="get_todos", session_id="ses_...", status="completed")

// Get events
oc_session_db(action="get_events", session_id="ses_...", event_type="session")

// Get user prompts
oc_session_db(action="get_session_input", session_id="ses_...")

// Project & workspace info
oc_session_db(action="get_project_info")
oc_session_db(action="get_workspace_info")
```

### oc_session_log

```typescript
// Parse full session
oc_session_log(action="parse_session", session_id="ses_...")

// Extract conversation flow
oc_session_log(action="extract_conversation_flow", session_id="ses_...")

// Extract decisions
oc_session_log(action="extract_decisions", session_id="ses_...")

// Analyze collaboration patterns
oc_session_log(action="extract_collaboration_patterns", session_id="ses_...")
```

## Database Path

Defaults to `~/.local/share/opencode/opencode.db`. Override with `db_path` parameter:

```typescript
oc_session_db(action="get_sessions_list", db_path="/path/to/opencode.db")
```

## Requirements

- Bun runtime (opencode native)
- OpenCode SQLite database at default or specified path

## License

Private — For personal use only
