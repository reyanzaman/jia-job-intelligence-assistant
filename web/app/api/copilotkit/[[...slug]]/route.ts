import { HttpAgent } from "@ag-ui/client";
import { CopilotRuntime, createCopilotRuntimeHandler } from "@copilotkit/runtime/v2";

const AGENT_URL = process.env.AGENT_URL ?? `${process.env.JIA_API ?? "http://localhost:8000"}/agui`;

// One HttpAgent per request, so the passcode and Jia session id from the browser reach the Python agent.
const runtime = new CopilotRuntime({
  agents: ({ request }) => ({
    default: new HttpAgent({
      url: AGENT_URL,
      headers: {
        "X-Passcode": request.headers.get("x-passcode") ?? "",
        "X-Jia-Session": request.headers.get("x-jia-session") ?? "",
      },
    }),
  }),
  // The Python agent emits A2UI v0.9 itself (tool result {"a2ui_operations": [...]}); no injected render tool.
  a2ui: { injectA2UITool: false },
});

const handler = createCopilotRuntimeHandler({ runtime, basePath: "/api/copilotkit" });

export const GET = handler;
export const POST = handler;
export const OPTIONS = handler;
