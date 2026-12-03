export class InvalidRequest extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export async function readPortalJson(req, maxBytes) {
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers.get("content-type") || "")) {
    throw new InvalidRequest(415, "Use Content-Type application/json.");
  }
  const reader = req.body?.getReader();
  if (!reader) throw new InvalidRequest(400, "JSON inválido.");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let body = "";
  let bytes = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBytes) throw new InvalidRequest(413, "Solicitação muito longa.");
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch (error) {
    if (error instanceof InvalidRequest) throw error;
    throw new InvalidRequest(400, "JSON inválido.");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

const credentialPatterns = [
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/i,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|sk-(?:proj-|ant-)?[A-Za-z0-9_-]{30,})\b/,
  /\bAuthorization\s*:\s*Bearer\s+[A-Za-z0-9._~+\/-]{16,}/i,
  /\b(?:password|passwd|senha|api[_-]?key|access[_-]?token|client[_-]?secret)\s*[:=]\s*["']?[^\s"']{8,}/i,
];

export function hasCredentialPattern(prompt) {
  return credentialPatterns.some((pattern) => pattern.test(prompt));
}
