export class IntegrationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireSetting(env, key) {
  const value = env[key]?.trim();
  if (!value) throw new IntegrationError(503, 'A integração ainda precisa ser configurada.');
  return value;
}

export function segment(value) {
  if (!value || value === '.' || value === '..') throw new IntegrationError(503, 'Escopo da integração inválido.');
  return encodeURIComponent(value);
}

export function endpoint(base, path = '', params = {}) {
  try {
    const url = new URL(base);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash) throw new Error();
    if (path) url.pathname = url.pathname.replace(/\/$/, '') + '/' + path.replace(/^\//, '');
    for (const [name, value] of Object.entries(params)) url.searchParams.set(name, value);
    return url;
  } catch {
    throw new IntegrationError(503, 'O endpoint deve ser HTTPS e livre de credenciais na URL.');
  }
}

export async function requestJson(fetcher, url, options = {}) {
  try {
    const result = await fetcher(url, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { Accept: 'application/json', ...options.headers },
    });
    if (!result.ok) {
      await result.body?.cancel();
      throw new IntegrationError(result.status === 429 ? 429 : 502, 'O serviço externo respondeu com HTTP ' + result.status + '.');
    }
    const reader = result.body?.getReader();
    if (!reader) throw new IntegrationError(502, 'Resposta JSON indisponível.');
    const text = new TextDecoder();
    let body = '', size = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > 1024 * 1024) throw new IntegrationError(502, 'A resposta excedeu 1 MiB. Reduza o escopo do serviço.');
        body += text.decode(value, { stream: true });
      }
      return JSON.parse(body + text.decode());
    } finally {
      await reader.cancel().catch(() => {});
      reader.releaseLock();
    }
  } catch (error) {
    if (error instanceof IntegrationError) throw error;
    throw new IntegrationError(502, 'Não foi possível obter JSON do serviço externo.');
  }
}

export const bearer = (token) => ({ Authorization: 'Bearer ' + token });
export const basic = (user, key) => ({ Authorization: 'Basic ' + Buffer.from(user + ':' + key).toString('base64') });
export const json = (body, headers) => ({ method: 'POST', body: JSON.stringify(body), headers: { ...headers, 'Content-Type': 'application/json' } });
export function select(items, keys) {
  return (Array.isArray(items) ? items : []).slice(0, 20).map((item) => Object.fromEntries(
    keys.filter((key) => ['string', 'number', 'boolean'].includes(typeof item?.[key]))
      .map((key) => [key, typeof item[key] === 'string' ? item[key].slice(0, 250) : item[key]]),
  ));
}
