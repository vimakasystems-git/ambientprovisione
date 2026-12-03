import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { buildMcp } from './mcp-server.js';
import { createGateway } from './gateway.js';
import { IntegrationError } from './request.js';

const routes = {
  'GET /v1/connectors': 'list_integrations',
  'POST /v1/inspect': 'inspect_service',
  'POST /v1/ai/generate': 'generate_text',
};
function equal(received, expected) {
  const a = Buffer.from(received || '');
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
async function readJson(request) {
  if (!request.headers['content-type']?.startsWith('application/json')) throw new IntegrationError(415, 'Use Content-Type application/json.');
  let size = 0;
  const chunks = [];
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > 96 * 1024) throw new IntegrationError(413, 'O corpo excedeu 96 KiB.');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new IntegrationError(400, 'JSON inválido.'); }
}

export function serverFor({ token, metricsToken, mcpToken, invoke = createGateway() }) {
  const tokens = [token, metricsToken, mcpToken].filter(Boolean);
  if (!token || tokens.some((value) => value.length < 32) || new Set(tokens).size !== tokens.length) {
    throw new Error('Configure tokens independentes com pelo menos 32 caracteres.');
  }
  const counts = new Map();
  function answer(res, status, value, plain = false) {
    res.writeHead(status, {
      'content-type': plain ? 'text/plain; version=0.0.4; charset=utf-8' : 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    });
    res.end(plain ? value : JSON.stringify(value));
  }

  const server = createServer({ headersTimeout: 5000, requestTimeout: 15000 }, async (req, res) => {
    const route = req.method + ' ' + req.url;
    if (route === 'GET /healthz') return answer(res, 200, { status: 'ok' });
    if (route === 'GET /metrics' && metricsToken && equal(req.headers.authorization, 'Bearer ' + metricsToken)) {
      const lines = ['# TYPE vimaka_gateway_requests_total counter'];
      for (const [labels, total] of counts) lines.push('vimaka_gateway_requests_total{' + labels + '} ' + total);
      return answer(res, 200, lines.join('\n') + '\n', true);
    }
    if (req.url === '/mcp' && mcpToken) {
      if (req.headers.origin || !equal(req.headers.authorization, 'Bearer ' + mcpToken)) return answer(res, 401, { error: 'Autenticação MCP obrigatória.' });
      const rpcError = (status, error) => answer(res, status, { jsonrpc: '2.0', id: null, error: { code: -32000, message: error } });
      if (req.method !== 'POST') return rpcError(405, 'Use POST para chamadas MCP sem sessão persistente.');
      try {
        const input = await readJson(req);
        if (!input || Array.isArray(input) || typeof input !== 'object') return rpcError(400, 'Envie uma mensagem MCP individual.');
        const mcp = buildMcp(invoke);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.once('close', () => { void mcp.close().catch(() => {}); });
        await mcp.connect(transport);
        await transport.handleRequest(req, res, input);
      } catch (error) {
        if (!res.headersSent) rpcError(error instanceof IntegrationError ? error.status : 502,
          error instanceof IntegrationError ? error.message : 'Falha no transporte MCP.');
        else res.end();
      }
      return;
    }
    if (req.headers.origin || !equal(req.headers.authorization, 'Bearer ' + token)) return answer(res, 401, { error: 'Autenticação obrigatória.' });
    if (!Object.hasOwn(routes, route)) return answer(res, 404, { error: 'Rota inexistente.' });
    const name = routes[route];
    let status = 200;
    try {
      const result = await invoke(name, req.method === 'GET' ? {} : await readJson(req));
      answer(res, status, result);
    } catch (error) {
      status = error instanceof IntegrationError ? error.status : 502;
      answer(res, status, { error: error instanceof IntegrationError ? error.message : 'Falha na integração externa.' });
    } finally {
      const labels = 'operation="' + name + '",status="' + status + '"';
      counts.set(labels, (counts.get(labels) || 0) + 1);
    }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  serverFor({
    token: process.env.INTEGRATIONS_TOKEN, metricsToken: process.env.INTEGRATIONS_METRICS_TOKEN,
    mcpToken: process.env.INTEGRATIONS_MCP_TOKEN,
  })
    .listen(Number(process.env.PORT || 8787), process.env.HOST || '127.0.0.1');
}
