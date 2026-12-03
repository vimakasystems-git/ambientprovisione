import { z } from 'zod';
import { azureToken, googleToken, ops } from './ops.js';
import { generate, models, requirements } from './ai.js';
import { bearer, endpoint, IntegrationError, requestJson, requireSetting, segment } from './request.js';

export const serviceInput = z.object({ provider: z.string().min(1).max(60) }).strict();
export const aiInput = serviceInput.extend({ prompt: z.string().trim().min(1).max(12000), maxTokens: z.number().int().min(16).max(1200).optional() });
const emptyInput = z.object({}).strict();

export const tools = {
  list_integrations: { schema: emptyInput, title: 'Catálogo de integrações', description: 'Lista capacidades e configuração local, sem acessar fornecedores.' },
  inspect_service: { schema: serviceInput, title: 'Consultar serviço', description: 'Consulta metadados do escopo cadastrado de nuvem, DevOps ou observabilidade.' },
  generate_text: { schema: aiInput, title: 'Gerar texto', description: 'Envia o texto ao provedor selecionado e pode consumir cota de IA.' },
};

export function createGateway({
  env = process.env, fetcher = fetch, azure = azureToken(),
  google = googleToken('https://www.googleapis.com/auth/compute.readonly'),
  vertex = googleToken('https://www.googleapis.com/auth/cloud-platform'),
} = {}) {
  const need = (key) => requireSetting(env, key);
  const request = (url, options) => requestJson(fetcher, url, options);
  const c = {
    env, request, need, azure, google, vertex,
    seg: (key) => segment(need(key)), bearer: (key) => bearer(need(key)),
    get: (base, path, params, headers) => request(endpoint(base, path, params), { headers }),
  };
  const configured = (keys) => keys.every((key) => !!env[key]?.trim());
  const catalog = () => [
    ...Object.entries(ops).map(([id, cfg]) => ({
      id, name: cfg.name, category: cfg.category, capability: 'inspect', configured: configured(cfg.requires),
    })),
    ...Object.entries(models).map(([id, cfg]) => ({
      id, name: cfg.name, category: 'ai', capability: 'generate', configured: configured(requirements(cfg)),
    })),
  ];

  let bucket = { minute: 0, calls: 0 };
  function limit() {
    const minute = Math.floor(Date.now() / 60000);
    if (bucket.minute !== minute) bucket = { minute, calls: 0 };
    if (bucket.calls >= 30) throw new IntegrationError(429, 'Limite de chamadas externas por minuto atingido.');
    bucket.calls++;
  }

  return async function invoke(name, input = {}) {
    if (!Object.hasOwn(tools, name)) throw new IntegrationError(404, 'Operação desconhecida.');
    const parsed = tools[name].schema.safeParse(input);
    if (!parsed.success) throw new IntegrationError(400, 'Parâmetros da integração inválidos.');
    if (name === 'list_integrations') return { providers: catalog(), inferenceEnabled: env.INTEGRATIONS_ENABLE_INFERENCE === '1' };
    const { provider } = parsed.data;
    if (name === 'inspect_service') {
      if (!Object.hasOwn(ops, provider)) throw new IntegrationError(400, 'Serviço não cadastrado.');
      if (!configured(ops[provider].requires)) throw new IntegrationError(503, 'O serviço ainda precisa ser configurado.');
      limit();
      return { provider, ...await ops[provider].read(c) };
    }
    limit();
    return { provider, text: (await generate(c, provider, parsed.data.prompt, parsed.data.maxTokens ?? 512)).slice(0, 12000) };
  };
}
