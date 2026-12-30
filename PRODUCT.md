# Polaris-Agent

## Product

Polaris-Agent is a local AI Agent Harness with an Electron desktop workspace, a React frontend, and a Python Host connected over JSON-RPC. Product facts are grounded in README.md and the existing application.

## Users and work

The workspace supports sustained conversation, planning, tool execution, and inspection of ongoing work. Users need to read responses, switch conversations, inspect runs and approvals, and configure models and extensions.

## Existing capabilities

- Conversations, streaming responses, reasoning and tool status; normal and plan modes.
- Run lifecycle, checkpoints, interruption, recovery, usage, evidence and traces.
- Approvals, automations, artifacts, computer operations, memory, skills and MCP configuration.
- OpenAI, DeepSeek, Qwen and Anthropic provider settings.

## Confirmed redesign constraints

- Preserve existing functionality and business behavior. Keep drafts, tool activity, plans and approvals scoped to their conversation.
- Prioritize icon consistency, sidebar, conversation area, typography and spacing.
- Use a deep navy welcome screen with a winter illustration. Keep the reading surface free of scenery. Offer cool white and system themes.
- Use Impeccable and Taste Skill to avoid generic AI interface styling and establish a coherent visual system.

## Platform constraints

The desktop frontend must continue to load bundled assets in Electron. Fonts are local assets with their licenses. Preserve automatic dark appearance and support narrower window widths. Do not require network font requests.

## Product name

Polaris-Agent uses the blue-and-white North Star for the application and the blue-hatted robot for assistant messages. The winter welcome illustration places the robot next to snowmen. Preserve the existing data locations and internal identifiers. Use native Apple system fonts on macOS and bundled Inter and Noto Sans SC elsewhere.
