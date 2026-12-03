import { bearer, endpoint, IntegrationError, json, segment } from './request.js';

export const models = {
  openai: { name: 'OpenAI', prefix: 'OPENAI', base: 'https://api.openai.com/v1', tokenParam: 'max_completion_tokens' },
  anthropic: { name: 'Anthropic Claude', prefix: 'ANTHROPIC', type: 'anthropic' },
  gemini: { name: 'Google Gemini', prefix: 'GEMINI', base: 'https://generativelanguage.googleapis.com/v1beta/openai' },
  vertex: { name: 'Google Vertex AI', prefix: 'VERTEX', type: 'vertex', requires: ['GOOGLE_CLOUD_PROJECT', 'VERTEX_LOCATION'] },
  azure_openai: { name: 'Azure OpenAI / Microsoft Foundry', prefix: 'AZURE_OPENAI', baseEnv: 'AZURE_OPENAI_BASE_URL', type: 'azure_openai', tokenParam: 'max_completion_tokens' },
  bedrock: { name: 'Amazon Bedrock', prefix: 'BEDROCK', baseEnv: 'BEDROCK_BASE_URL' },
  minimax: { name: 'MiniMax', prefix: 'MINIMAX', base: 'https://api.minimax.io/v1' },
  mistral: { name: 'Mistral AI', prefix: 'MISTRAL', base: 'https://api.mistral.ai/v1' },
  xai: { name: 'xAI Grok', prefix: 'XAI', base: 'https://api.x.ai/v1' },
  deepseek: { name: 'DeepSeek', prefix: 'DEEPSEEK', base: 'https://api.deepseek.com' },
  openrouter: { name: 'OpenRouter', prefix: 'OPENROUTER', base: 'https://openrouter.ai/api/v1' },
  cerebrobrasil: { name: 'CerebroBrasil', prefix: 'CEREBROBRASIL', baseEnv: 'CEREBROBRASIL_CHAT_URL', type: 'cerebrobrasil' },
};

export function requirements(model) {
  const keys = [model.prefix + '_MODEL', ...(model.requires || [])];
  if (model.type !== 'vertex') keys.push(model.prefix + '_API_KEY');
  if (model.baseEnv) keys.push(model.baseEnv);
  return keys;
}

const outputError = () => new IntegrationError(502, 'O modelo não devolveu texto utilizável.');
const extractText = (parts) => Array.isArray(parts) ? parts.filter((p) => !p.thought).map((p) => p.text || '').join('') : '';

export async function generate(c, id, prompt, limit) {
  const config = Object.hasOwn(models, id) ? models[id] : null;
  if (!config) throw new IntegrationError(400, 'Provedor de IA desconhecido.');
  if (c.env.INTEGRATIONS_ENABLE_INFERENCE !== '1') throw new IntegrationError(403, 'A inferência está desabilitada neste gateway.');
  const model = c.need(config.prefix + '_MODEL');
  if (config.type === 'vertex') {
    const project = c.seg('GOOGLE_CLOUD_PROJECT');
    const region = c.need('VERTEX_LOCATION');
    if (!/^(global|[a-z]+(?:-[a-z0-9]+)+)$/.test(region)) throw new IntegrationError(503, 'Região Vertex inválida.');
    const host = region === 'global' ? 'aiplatform.googleapis.com' : region + '-aiplatform.googleapis.com';
    const result = await c.request(endpoint('https://' + host, 'v1/projects/' + project + '/locations/' + region
      + '/publishers/google/models/' + segment(model) + ':generateContent'), json({
      contents: [{ role: 'user', parts: [{ text: prompt }] }], generationConfig: { maxOutputTokens: limit },
    }, bearer(await c.vertex())));
    const output = extractText(result.candidates?.[0]?.content?.parts);
    if (!output) throw outputError();
    return output;
  }

  const apiKey = c.need(config.prefix + '_API_KEY');
  if (config.type === 'anthropic') {
    const result = await c.request(endpoint('https://api.anthropic.com', 'v1/messages'), json({
      model, max_tokens: limit, messages: [{ role: 'user', content: prompt }],
    }, { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }));
    const output = extractText(result.content?.filter((p) => p.type === 'text'));
    if (!output) throw outputError();
    return output;
  }

  const base = config.baseEnv ? c.need(config.baseEnv) : config.base;
  const url = endpoint(base, config.type === 'cerebrobrasil' ? '' : 'chat/completions');
  if (config.type === 'cerebrobrasil' && !['cerebrobrasil.com.br', 'www.cerebrobrasil.com.br', 'cerebrobrasil-com-br.base44.app'].includes(url.hostname)) {
    throw new IntegrationError(503, 'O adaptador CerebroBrasil exige um host oficial da plataforma.');
  }
  const headers = config.type === 'azure_openai' ? { 'api-key': apiKey } : bearer(apiKey);
  const result = await c.request(url, json({
    model, [config.tokenParam || 'max_tokens']: limit, messages: [{ role: 'user', content: prompt }],
  }, headers));
  const output = result.choices?.[0]?.message?.content;
  if (typeof output !== 'string' || !output.trim()) throw outputError();
  return output;
}
