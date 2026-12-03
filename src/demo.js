import { catalogPlan } from '../base44/functions/environment/catalog.js';

const key = 'vimaka-labs-demo-v1';
const active = (state) => !['closed', 'expired', 'failed'].includes(state);
const timeline = [
  [0, 'queued', 'Solicitação registrada na demonstração'],
  [2, 'launching', 'Perfil e rede privada simulados'],
  [4, 'verifying', 'Smoke test simulado'],
  [6, 'ready', 'Entrega simulada disponível'],
];

export function demoGateway(storage = localStorage, time = () => Math.floor(Date.now() / 1000)) {
  return async ({ action, prompt, id, plan }) => {
    const now = time();
    const jobs = JSON.parse(storage.getItem(key) || '[]');
    const save = () => storage.setItem(key, JSON.stringify(jobs.slice(0, 30)));
    for (const job of jobs) {
      if (!active(job.state)) continue;
      if (now >= job.expires) {
        job.state = 'expired';
        job.events.push({ at: now, label: 'Expiração simulada' });
        continue;
      }
      const steps = timeline.filter(([offset]) => job.created + offset <= now);
      job.state = steps.at(-1)[1];
      job.events = steps.map(([offset, , label]) => ({ at: job.created + offset, label }));
    }
    const existing = jobs.find((job) => job.id === id);
    if (action === 'plan') return { plan: catalogPlan(prompt), planner: 'catalog' };
    if (action === 'create') {
      if (existing) return { job: existing };
      if (jobs.some((job) => active(job.state))) throw new Error('Encerre o ambiente ativo antes de criar outro.');
      const job = {
        ...plan, id, owner: 'usuário da demonstração', demo: true, state: 'queued',
        region: 'simulação', created: now, expires: now + plan.hours * 3600,
        events: [{ at: now, label: timeline[0][2] }],
      };
      jobs.unshift(job);
      save();
      return { job };
    }
    if (action === 'cancel' && existing && active(existing.state)) {
      existing.state = 'closed';
      existing.events.push({ at: now, label: 'Encerramento simulado' });
    }
    save();
    return action === 'list' ? { jobs } : { job: existing };
  };
}
