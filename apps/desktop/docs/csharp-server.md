# otto server in C# — port plan

Goal: otto like grunner — one small native process, no Electron, no Node. The React UI
(`apps/web`) stays as it is; the C# server keeps **the same HTTP/WebSocket API** so the UI does not
change.

## Shape

- One process: `zeithub.otto.exe` (WPF + WebView2 window, `apps/desktop/shell`) hosts the server
  in-process (ASP.NET Core / Kestrel on `127.0.0.1:43117`). One .NET runtime for the installer and
  the app.
- Same data: `%APPDATA%\@otto\desktop\app.db` (SQLite via `Microsoft.Data.Sqlite`), same
  `config.json`, same `workspace\`, same session token rules (`server/session.ts`).
- **Strangler port:** the C# server answers the routes already ported and proxies every other
  request (HTTP and WebSocket) to the Node server, which still runs as a child process. When the
  last route is ported, Node and `node_modules` leave the package.

## Size of the job (Node today)

~23.5k lines in 70 modules, ~115 routes in `api.ts`, chat/terminal/permission WebSockets,
47 test files. Biggest: `ollama.ts` (agent loop, 2.6k), `api.ts` (2.5k), `workspacetools.ts`,
`sshclient.ts`, `providers.ts`, `db.ts`, `taskrunner.ts`.

## Phases (each one ships and keeps otto working)

The database stays with Node until phase 4: Node opens `app.db` through node-sqlite3-wasm, which
does not lock the file, so two writers could corrupt it. Everything that reads or writes `app.db`
moves to C# in one step.


| # | What moves to C# | Node modules it replaces |
|---|---|---|
| 1 | Host in the shell: static UI, token/origin check, proxy of the rest (HTTP + WebSocket) | index, http, session |
| 2 | Files: tree, read/write, search, git status/branches, project index (no database) | filesearch, projectindex, symbols, git, changes, checkpoints |
| 3 | Models: providers (Ollama, OpenAI-compatible, Anthropic, Gemini…), model list, keys | providers, anthropic, netclient, modelcaps, hardware |
| 4 | **Database cutover** (all of `db.ts` at once: settings, projects, chats, messages, tasks, accounts) + agent loop + chat WebSocket + tools, permissions, memory, hooks | db, appconfig, nav, ollama, ws, workspacetools, permissions, memory, hooks, runguard, context, planner |
| 5 | Claude/Codex CLI runs and the MCP bridge for them | claudecli, codexcli, agentbridge |
| 6 | Agents, task runner, schedules, guided mode | agents, taskrunner, schedule, guided, steps, tasknote |
| 7 | Terminal (ConPTY) WebSocket, SSH (SSH.NET), DB admin (Npgsql, MySqlConnector), Docker, services | terminal, shell, sshclient, sshroutes, dbclient, dbadmin, dbxroutes, servicesummary |
| 8 | The rest: connectors (MCP), skills, plugins, preview/visual QA, web search, extract (PDF/DOCX/XLSX), templates, site builder, Claude import/sync, remote access, GitHub | connectors, skills, pluginstore, preview, visualqa, web, extract, templates, sitebuilder, claudeimport, claudesync, remote, github, … |
| 9 | Remove Node from the package; installer = the app exe itself (one runtime) | — |

Each phase ports the matching tests (xUnit) and is checked against the Node server on the same
requests before its routes stop being proxied.

## Expected result

Installer about 30–40 MB (vs 221), one process plus WebView2, fast start. Linux/macOS: the server
part is cross-platform .NET; the window would need Avalonia or a browser tab there.
