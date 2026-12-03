import test from 'node:test';
import assert from 'node:assert/strict';
import { catalogPlan, handoff, validatePlan } from '../base44/functions/environment/catalog.js';
import { demoGateway } from '../src/demo.js';

test('interpreta Linux com LLM e Windows com .NET', () => {
  const linux = catalogPlan('Ubuntu com Python e Ollama por 4 horas.');
  const windows = catalogPlan('Windows com .NET e Git por 8 horas.');
  assert.deepEqual([linux.decision, linux.profile, linux.model, linux.hours], ['supported', 'linux-python', 'qwen2.5:1.5b', 4]);
  assert.deepEqual([windows.decision, windows.profile, windows.model, windows.hours], ['supported', 'windows-dotnet', 'none', 8]);
});
test('bloqueia combinações fora do catálogo e pede clarificação de plataforma', () => {
  assert.equal(catalogPlan('Windows e Linux para testar').decision, 'clarify');
  assert.equal(catalogPlan('Linux com GPU para Kubernetes').decision, 'out_of_catalog');
  assert.equal(catalogPlan('Windows com Python e Ollama').decision, 'out_of_catalog');
  assert.equal(catalogPlan('Linux com Python por 100 horas').decision, 'out_of_catalog');
  assert.equal(validatePlan({ profile: 'linux-python', hours: '4', model: 'none' }), false);
});
test('simula provisionamento, entrega e encerramento sem serviços externos', async () => {
  const memory = new Map();
  let now = 100;
  const gateway = demoGateway({ getItem: (key) => memory.get(key), setItem: (key, value) => memory.set(key, value) }, () => now);
  const plan = catalogPlan('Windows e .NET por 2 horas');
  const { job } = await gateway({ action: 'create', plan, id: 'example' });
  assert.equal(job.state, 'queued');
  await assert.rejects(gateway({ action: 'create', plan, id: 'duplicate' }));
  now += 6;
  assert.equal((await gateway({ action: 'create', plan, id: 'example' })).job.state, 'ready');
  const { jobs } = await gateway({ action: 'list' });
  assert.match(handoff(jobs[0]), /Simulação local/);
  assert.equal((await gateway({ action: 'cancel', id: 'example' })).job.state, 'closed');
});
