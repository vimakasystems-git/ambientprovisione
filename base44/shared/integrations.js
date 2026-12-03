import { secrets } from "base44:runtime";

const paths = {
  catalog: { pathname: "/v1/connectors", method: "GET" },
  inspect: { pathname: "/v1/inspect", method: "POST" },
  generate: { pathname: "/v1/ai/generate", method: "POST" },
};

export async function callIntegration(operation, body) {
  const base = secrets.get("INTEGRATIONS_GATEWAY_URL");
  const token = secrets.get("INTEGRATIONS_GATEWAY_TOKEN");
  if (!base || !token || token.length < 32) {
    return { status: 503, data: { error: "Configure o gateway de integrações no servidor." } };
  }
  try {
    const url = new URL(base);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) throw new Error();
    const path = paths[operation];
    const response = await fetch(new URL(path.pathname, url.origin), {
      method: path.method, redirect: "error", signal: AbortSignal.timeout(22000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: path.method === "POST" ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    return { status: response.status, data };
  } catch {
    return { status: 502, data: { error: "Gateway de integrações indisponível." } };
  }
}
