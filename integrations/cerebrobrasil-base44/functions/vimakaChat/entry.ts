// Função opcional para instalar no app Base44 do CerebroBrasil.
import { createClientFromRequest } from "npm:@base44/sdk@0.8.64";
import { secrets } from "base44:runtime";

const reply = (data, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
async function equal(input, expected) {
  const encoder = new TextEncoder();
  const hashes = await Promise.all([input, expected].map((x) => crypto.subtle.digest("SHA-256", encoder.encode(x))));
  const [a, b] = hashes.map((hash) => new Uint8Array(hash));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

export default async function (req: Request): Promise<Response> {
  if (req.method !== "POST") return reply({ error: "Use POST." }, 405);
  const token = secrets.get("VIMAKA_INFERENCE_TOKEN");
  const alias = secrets.get("VIMAKA_INFERENCE_ALIAS");
  if (!token || token.length < 32 || !alias) return reply({ error: "Rota indisponível." }, 503);
  if (!await equal(req.headers.get("Authorization") || "", "Bearer " + token)) return reply({ error: "Não autorizado." }, 401);
  try {
    const raw = await req.text();
    if (raw.length > 96 * 1024) return reply({ error: "Corpo muito longo." }, 413);
    const body = JSON.parse(raw || "{}");
    const prompt = body?.messages?.[0]?.content;
    if (body?.model !== alias || !Array.isArray(body?.messages) || body.messages.length !== 1 ||
        body.messages[0].role !== "user" || typeof prompt !== "string" || !prompt.trim() || prompt.length > 12000 ||
        !Number.isInteger(body.max_tokens) || body.max_tokens < 16 || body.max_tokens > 1200) {
      return reply({ error: "Modelo ou mensagem inválida." }, 400);
    }
    const client = createClientFromRequest(req);
    const output = await client.asServiceRole.integrations.Core.InvokeLLM({
      prompt: "Responda de forma concisa com até " + body.max_tokens + " tokens.\n\n" + prompt,
    });
    if (typeof output !== "string" || !output.trim()) return reply({ error: "Sem resposta textual." }, 502);
    return reply({ model: alias, choices: [{ message: { role: "assistant", content: output.slice(0, 12000) } }] });
  } catch (error) {
    if (error instanceof SyntaxError) return reply({ error: "JSON inválido." }, 400);
    return reply({ error: "Inferência indisponível." }, 502);
  }
}
