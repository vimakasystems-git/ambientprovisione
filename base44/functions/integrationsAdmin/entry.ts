import { createClientFromRequest } from "npm:@base44/sdk@0.8.54";
import { callIntegration } from "../../shared/integrations.js";

const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });

export default async function (req: Request): Promise<Response> {
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  try {
    const client = createClientFromRequest(req);
    const user = await client.auth.me().catch((error) => {
      if ([401, 403].includes(error.status)) return null;
      throw error;
    });
    if (!user) return reply({ error: "Autenticação obrigatória." }, 401);
    if (user.role !== "admin") return reply({ error: "Operação exclusiva de administradores." }, 403);
    const raw = await req.text();
    if (raw.length > 1000) return reply({ error: "Solicitação muito longa." }, 413);
    const body = JSON.parse(raw || "{}");
    if (body?.action === "catalog") {
      const result = await callIntegration("catalog");
      return reply(result.data, result.status);
    }
    if (body?.action === "inspect" && typeof body.provider === "string" && /^[a-z][a-z0-9_]{1,59}$/.test(body.provider)) {
      const result = await callIntegration("inspect", { provider: body.provider });
      return reply(result.data, result.status);
    }
    return reply({ error: "Operação de integração inválida." }, 400);
  } catch (error) {
    if (error instanceof SyntaxError) return reply({ error: "JSON inválido." }, 400);
    return reply({ error: "Integrações temporariamente indisponíveis." }, 503);
  }
}
