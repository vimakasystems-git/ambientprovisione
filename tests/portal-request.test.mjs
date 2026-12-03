import assert from 'node:assert/strict';
import test from 'node:test';
import { hasCredentialPattern, readPortalJson } from '../base44/shared/request.js';

function request(body, type = 'application/json; charset=utf-8') {
  return new Request('https://example.test/', { method: 'POST', headers: { 'Content-Type': type }, body });
}

test('accepts JSON within the byte limit, including UTF-8', async () => {
  assert.deepEqual(await readPortalJson(request('{"prompt":"São Paulo"}'), 100), { prompt: 'São Paulo' });
});

test('rejects oversized requests in bytes, wrong media types, and invalid JSON', async () => {
  await assert.rejects(readPortalJson(request('"é"'), 3), { status: 413 });
  await assert.rejects(readPortalJson(request('{}', 'text/plain'), 100), { status: 415 });
  await assert.rejects(readPortalJson(request('{'), 100), { status: 400 });
});

test('detects common credential patterns without blocking general password requirements', () => {
  assert.equal(hasCredentialPattern('Use autenticação com senha; precisamos de Python.'), false);
  assert.equal(hasCredentialPattern('Configuração do Ubuntu com Python, Node e Git.'), false);
  assert.equal(hasCredentialPattern('senha=segredo-de-exemplo'), true);
  assert.equal(hasCredentialPattern('Authorization: Bearer ' + 'a'.repeat(24)), true);
  assert.equal(hasCredentialPattern('-----BEGIN PRIVATE KEY-----'), true);
});
