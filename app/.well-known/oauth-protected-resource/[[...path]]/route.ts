import { MCP_PATH } from "@/lib/api/mcp";
import { appBaseUrl, mcpConfig } from "@/lib/server/mcp";

export const dynamic = "force-dynamic";

/** RFC 9728: memberi tahu klien MCP server otorisasi mana yang dipakai. Publik, tanpa data pengguna. */
export async function GET(req: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path?.join("/") ?? "";
  if (path && `/${path}` !== MCP_PATH) return new Response("Not found", { status: 404 });
  const cfg = mcpConfig();
  if (!cfg) return new Response("Not found", { status: 404 });
  return Response.json({
    resource: `${appBaseUrl(req)}${MCP_PATH}`,
    authorization_servers: [cfg.issuer],
    bearer_methods_supported: ["header"],
  });
}
