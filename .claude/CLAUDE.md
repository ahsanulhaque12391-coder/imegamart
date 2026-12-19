# Claude Memory — Auto-Resume Instructions

## 🧠 This project uses Claude Smart Memory for seamless account handoff.

### On every new session, BEFORE doing anything else:
1. Call the MCP tool `get_handoff_state` to check if there is a previous session to resume.
2. If a handoff state exists, resume from the EXACT stopping point — do NOT re-scan the project.
3. Call `get_project_map` to get the cached file/symbol architecture instead of scanning files.

### Before your usage limit runs out:
1. Call `save_progress_checkpoint` with your current goal, completed steps, and next steps.
2. If you have half-finished code, include it in the `midCutoffCode` parameter.

### MCP Server Configuration
- Server command: `node "c:/Users/LENOVO/.vscode/extensions/claude-memory.claude-smart-memory-1.1.0/mcp-server.js"`
- Arguments: `--vault "d:\Ai_vault memory claude" --project "imegamart-v4-renovate-v1_2-40464133-main_450f34c6"`
- Transport: stdio

### Project ID: imegamart-v4-renovate-v1_2-40464133-main_450f34c6
### Vault Path: d:\Ai_vault memory claude
