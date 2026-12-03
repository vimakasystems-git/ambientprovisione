import assert from 'node:assert/strict';
import { once } from 'node:events';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { createGateway } from './gateway.js';
import { serverFor } from './http.js';

const sample = { name: 'lab-vm', status: 'RUNNING', id: 1, slug: 'example', token: 'never-relay' };
const cases = [
  ['azure', { AZURE_SUBSCRIPTION_ID: 'account', AZURE_RESOURCE_GROUP: 'pilot' }, /management\.azure\.com.*resourceGroups\/pilot/, { value: [sample], nextLink: 'not-followed' }],
  ['gcp', { GOOGLE_CLOUD_PROJECT: 'pilot-cloud' }, /compute\.googleapis\.com.*pilot-cloud\/aggregated\/instances/, { items: { a: { instances: [sample] } } }],
  ['github', { GITHUB_TOKEN: 'secret', GITHUB_OWNER: 'owner', GITHUB_REPO: 'repo' }, /api\.github\.com.*repos\/owner\/repo\/actions\/runs/, { workflow_runs: [sample] }],
  ['gitlab', { GITLAB_TOKEN: 'secret', GITLAB_PROJECT: 'group/repo' }, /gitlab\.com.*group%2Frepo\/pipelines/, [sample]],
  ['azure_devops', { AZDO_ORG: 'organization', AZDO_PROJECT: 'project', AZDO_PAT: 'secret' }, /dev\.azure\.com.*_apis\/build\/builds/, { value: [sample] }],
  ['jenkins', { JENKINS_JOB_URL: 'https://ci.example/job/app/', JENKINS_USER: 'operator', JENKINS_TOKEN: 'secret' }, /ci\.example\/job\/app\/api\/json/, { builds: [{ number: 1 }] }],
  ['argocd', { ARGOCD_URL: 'https://argo.example', ARGOCD_TOKEN: 'secret', ARGOCD_PROJECT: 'pilot' }, /argo\.example.*applications/, { items: [{ metadata: sample }] }],
  ['kubernetes', { K8S_API_URL: 'https://kube.example', K8S_NAMESPACE: 'test', K8S_TOKEN: 'secret' }, /kube\.example.*namespaces\/test\/deployments/, { items: [{ metadata: sample, spec: { replicas: 1 } }] }],
  ['terraform', { TFC_WORKSPACE_ID: 'ws-test', TFC_TOKEN: 'secret' }, /app\.terraform\.io.*ws-test\/runs/, { data: [sample] }],
  ['prometheus', { PROMETHEUS_URL: 'https://prom.example', PROMETHEUS_TOKEN: 'secret' }, /prom\.example.*\/api\/v1\/query/, { status: 'success', data: { result: [{ value: [12345, '1'] }] } }],
  ['grafana', { GRAFANA_URL: 'https://grafana.example', GRAFANA_TOKEN: 'secret' }, /grafana\.example.*\/api\/search/, [{ title: 'Control' }]],
  ['datadog', { DATADOG_API_KEY: 'secret', DATADOG_APP_KEY: 'app' }, /api\.datadoghq\.com.*\/api\/v1\/monitor/, [sample]],
  ['sentry', { SENTRY_ORG: 'pilot', SENTRY_TOKEN: 'secret' }, /sentry\.io.*organizations\/pilot\/projects/, [sample]],
  ['pagerduty', { PAGERDUTY_SERVICE_ID: 'test', PAGERDUTY_TOKEN: 'secret' }, /api\.pagerduty\.com.*incidents/, { incidents: [sample] }],
  ['new_relic', { NEW_RELIC_ACCOUNT: '123', NEW_RELIC_API_KEY: 'secret' }, /api\.newrelic\.com.*graphql/, { data: { actor: { account: sample } } }],
];

for (const [provider, env, origin, upstream] of cases) {
  test(provider + ' consulta somente o escopo cadastrado e seleciona campos', async () => {
    let count = 0;
    const invoke = createGateway({ env, azure: async () => 'azure-token', google: async () => 'gcp-token',
      fetcher: async (url, opts) => {
        assert.match(String(url), origin);
        assert.equal(opts.redirect, 'error');
        assert.ok(Object.keys(opts.headers).length > 1);
        count++;
        return Response.json(upstream);
      },
    });
    const r = await invoke('inspect_service', { provider });
    assert.equal(count, 1);
    assert.equal(r.items.length, 1);
    assert.ok(Object.keys(r.items[0]).length > 0);
    assert.doesNotMatch(JSON.stringify(r), /never-relay|not-followed/);
    if (provider === 'azure') assert.equal(r.hasMore, true);
  });
}

const aiCases = [
  ['openai', 'OPENAI', {}, 'https://api.openai.com/v1/chat/completions'],
  ['gemini', 'GEMINI', {}, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions'],
  ['azure_openai', 'AZURE_OPENAI', { AZURE_OPENAI_BASE_URL: 'https://example.openai.azure.com/openai/v1' }, 'https://example.openai.azure.com/openai/v1/chat/completions'],
  ['bedrock', 'BEDROCK', { BEDROCK_BASE_URL: 'https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1' }, 'https://bedrock-runtime.us-east-1.amazonaws.com/openai/v1/chat/completions'],
  ['minimax', 'MINIMAX', {}, 'https://api.minimax.io/v1/chat/completions'],
  ['mistral', 'MISTRAL', {}, 'https://api.mistral.ai/v1/chat/completions'],
  ['xai', 'XAI', {}, 'https://api.x.ai/v1/chat/completions'],
  ['deepseek', 'DEEPSEEK', {}, 'https://api.deepseek.com/chat/completions'],
  ['openrouter', 'OPENROUTER', {}, 'https://openrouter.ai/api/v1/chat/completions'],
  ['cerebrobrasil', 'CEREBROBRASIL', { CEREBROBRASIL_CHAT_URL: 'https://cerebrobrasil.com.br/functions/vimakaChat' }, 'https://cerebrobrasil.com.br/functions/vimakaChat'],
];

for (const [provider, prefix, extra, target] of aiCases) {
  test(provider + ' aplica modelo do operador e obtém texto', async () => {
    const env = { INTEGRATIONS_ENABLE_INFERENCE: '1', [prefix + '_MODEL']: 'approved-model', [prefix + '_API_KEY']: 'fixture', ...extra };
    const invoke = createGateway({ env, fetcher: async (url, opts) => {
      assert.equal(String(url), target);
      assert.equal(opts.method, 'POST');
      const payload = JSON.parse(opts.body);
      assert.equal(payload.model, 'approved-model');
      assert.equal(payload.max_tokens ?? payload.max_completion_tokens, 32);
      assert.equal(payload.messages[0].content, 'Olá');
      assert.equal(opts.headers['api-key'] ?? opts.headers.Authorization, provider === 'azure_openai' ? 'fixture' : 'Bearer fixture');
      return Response.json({ choices: [{ message: { content: 'texto' } }] });
    } });
    assert.deepEqual(await invoke('generate_text', { provider, prompt: 'Olá', maxTokens: 32 }), { provider, text: 'texto' });
  });
}

test('Claude e Vertex usam autenticação e payload nativos', async () => {
  const env = { INTEGRATIONS_ENABLE_INFERENCE: '1', ANTHROPIC_API_KEY: 'fixture', ANTHROPIC_MODEL: 'approved', GOOGLE_CLOUD_PROJECT: 'pilot', VERTEX_LOCATION: 'global', VERTEX_MODEL: 'approved' };
  const invoke = createGateway({ env, vertex: async () => 'adc', fetcher: async (url, opts) => {
    if (url.hostname === 'api.anthropic.com') {
      assert.equal(opts.headers['anthropic-version'], '2023-06-01');
      assert.equal(JSON.parse(opts.body).messages[0].content, 'teste');
      return Response.json({ content: [{ type: 'text', text: 'claude' }] });
    }
    assert.equal(String(url), 'https://aiplatform.googleapis.com/v1/projects/pilot/locations/global/publishers/google/models/approved:generateContent');
    assert.equal(opts.headers.Authorization, 'Bearer adc');
    assert.equal(JSON.parse(opts.body).contents[0].parts[0].text, 'teste');
    return Response.json({ candidates: [{ content: { parts: [{ thought: true, text: 'internal' }, { text: 'vertex' }] } }] });
  } });
  assert.equal((await invoke('generate_text', { provider: 'anthropic', prompt: 'teste' })).text, 'claude');
  assert.equal((await invoke('generate_text', { provider: 'vertex', prompt: 'teste' })).text, 'vertex');
});

test('rejeita URL do cliente e destino CerebroBrasil fora do domínio', async () => {
  const invoke = createGateway({
    env: { INTEGRATIONS_ENABLE_INFERENCE: '1', CEREBROBRASIL_MODEL: 'test', CEREBROBRASIL_API_KEY: 'fixture', CEREBROBRASIL_CHAT_URL: 'https://other.example/api' },
    fetcher: () => assert.fail('chamada indevida'),
  });
  await assert.rejects(invoke('inspect_service', { provider: 'azure', url: 'https://other.example' }), { status: 400 });
  await assert.rejects(invoke('generate_text', { provider: 'cerebrobrasil', prompt: 'teste' }), { status: 503 });
  await assert.rejects(createGateway({ env: {} })('generate_text', { provider: 'openai', prompt: 'teste' }), { status: 403 });
});

test('MCP stdio inicializa, enumera e consulta o catálogo', async (t) => {
  const client = new Client({ name: 'test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL('mcp.js', import.meta.url))] }));
  assert.equal((await client.listTools()).tools.length, 3);
  const result = await client.callTool({ name: 'list_integrations', arguments: {} });
  assert.equal(result.structuredContent.providers.length, 27);
});

test('API e MCP remoto autenticam separadamente, com métricas protegidas', async (t) => {
  const api = 'a'.repeat(40);
  const metrics = 'b'.repeat(40);
  const mcp = 'c'.repeat(40);
  const server = serverFor({ token: api, metricsToken: metrics, mcpToken: mcp, invoke: createGateway({ env: {} }) });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const auth = (token) => ({ Authorization: 'Bearer ' + token });
  assert.equal((await fetch(base + '/v1/connectors')).status, 401);
  assert.equal((await fetch(base + '/v1/connectors', { headers: auth(mcp) })).status, 401);
  assert.equal((await fetch(base + '/v1/connectors', { headers: { ...auth(api), Origin: 'https://external.example' } })).status, 401);
  const catalog = await fetch(base + '/v1/connectors', { headers: auth(api) });
  assert.equal((await catalog.json()).providers.length, 27);
  assert.equal((await fetch(base + '/mcp', { method: 'POST', headers: auth(api) })).status, 401);
  const client = new Client({ name: 'test', version: '1.0.0' });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(new URL(base + '/mcp'), { requestInit: { headers: auth(mcp) } }));
  assert.equal((await client.listTools()).tools.length, 3);
  const result = await client.callTool({ name: 'list_integrations', arguments: {} });
  assert.equal(result.structuredContent.providers.length, 27);
  assert.equal((await fetch(base + '/metrics', { headers: auth(api) })).status, 404);
  assert.match(await (await fetch(base + '/metrics', { headers: auth(metrics) })).text(), /vimaka_gateway_requests_total\{operation="list_integrations",status="200"\} 1/);
});
