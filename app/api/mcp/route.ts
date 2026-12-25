import { handleMcp } from "@/lib/api/mcp";
import { appBaseUrl, mcpConfig } from "@/lib/server/mcp";

export const dynamic = "force-dynamic";

async function handle(req: Request) {
  const cfg = mcpConfig();
  if (!cfg) return Response.json({ error: "MCP is not available." }, { status: 503 });
  return handleMcp(req, { clientFor: cfg.clientFor, baseUrl: appBaseUrl(req) });
}

export { handle as GET, handle as POST, handle as DELETE };
