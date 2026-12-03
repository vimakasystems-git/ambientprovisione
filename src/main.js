import { fields, handoff, profiles, validatePlan } from '../base44/functions/environment/catalog.js';
import { demoGateway } from './demo.js';

const byId = (id) => document.getElementById(id);
const appId = import.meta.env?.VITE_BASE44_APP_ID;
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const demo = local && (!appId || new URLSearchParams(location.search).get('demo') === '1');
const statuses = {
  queued: 'Na fila', launching: 'Provisionando', verifying: 'Validando',
  ready: 'Disponível', closing: 'Encerrando', closed: 'Encerrado', expired: 'Expirado', failed: 'Falhou',
};
const terminal = ['closed', 'expired', 'failed'];
const active = (job) => !terminal.includes(job.state);
const date = (seconds) => new Date(seconds * 1000).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
let gateway;
let jobSignature;
let requestScope;
let pendingInMemory;

function idFor(plan) {
  const key = "vimaka.pending." + requestScope;
  const fingerprint = JSON.stringify(plan);
  let pending = pendingInMemory;
  try { pending = JSON.parse(sessionStorage.getItem(key)) ?? pending; } catch { /* Browser storage is optional. */ }
  if (pending?.fingerprint === fingerprint && Date.now() - pending.at < 86400000) return pending.id;

  const id = crypto.randomUUID();
  pendingInMemory = { id, fingerprint, at: Date.now() };
  try { sessionStorage.setItem(key, JSON.stringify(pendingInMemory)); } catch { /* Allow restricted browsers. */ }
  return id;
}

function clearPending() {
  pendingInMemory = undefined;
  try { sessionStorage.removeItem("vimaka.pending." + requestScope); } catch { /* Allow restricted browsers. */ }
}
let busy = false;
let refreshing = false;
let jobs = [];
let client;

function element(tag, value, className) {
  const item = document.createElement(tag);
  item.textContent = value ?? '';
  if (className) item.className = className;
  return item;
}
function notice(id, message, error = false) {
  const box = byId(id);
  box.textContent = message;
  box.dataset.error = String(error);
  box.hidden = !message;
}
function addOptions(id, values, label) {
  byId(id).replaceChildren(...values.map((value) => new Option(label(value), value)));
}
function controls() {
  byId('plan-button').disabled = !gateway || busy;
  byId('create-button').disabled = !gateway || busy || jobs.some(active);
  byId('refresh').disabled = !gateway || refreshing;
  document.querySelectorAll('[data-cancel]').forEach((button) => { button.disabled = busy; });
}
function syncForm() {
  const profile = profiles[byId('profile').value];
  byId('model-field').hidden = profile.os !== 'Linux';
  if (profile.os !== 'Linux') byId('model').value = 'none';
  byId('tools').textContent = profile.tools.join(' · ') + ' · Acesso via Session Manager';
}
function download(filename, content, mime) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const link = element('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function manifest(job) {
  return {
    version: 1,
    request: job.id, profile: job.profile,
    agents: [
      { name: 'environment_architect', skills: ['lab-catalog'], role: 'planejar' },
      { name: 'environment_handoff', skills: ['lab-handoff'], role: 'orientar a administração da VM' },
    ],
    model: job.model === 'none' ? null : { provider: 'ollama', id: job.model, url: 'http://127.0.0.1:11434' },
    pipeline: ['validar', 'criar VM privada', 'testar por SSM', 'entregar', 'encerrar'],
  };
}
function button(label, action, classes = 'secondary') {
  const target = element('button', label, classes);
  target.type = 'button';
  target.addEventListener('click', action);
  return target;
}
function stillAvailable(job) {
  return job.state === 'ready' && Date.now() < job.expires * 1000;
}

function deliver(job, filename, content, mime) {
  if (!stillAvailable(job)) {
    notice('job-status', 'A validade terminou. A entrega foi desabilitada.');
    render();
    return;
  }
  download(filename, content(), mime);
}

function render() {
  const signature = JSON.stringify(jobs) + jobs.filter(stillAvailable).map((job) => job.id).join();
  if (jobSignature === signature) return;
  jobSignature = signature;
  const cards = jobs.map((job) => {
    const card = element('article', '', 'job');
    const state = job.state === 'ready' && !stillAvailable(job) ? 'closing' : job.state;
    const badge = element('span', statuses[state] || state, 'pill');
    badge.dataset.state = state;
    card.append(badge, element('h3', profiles[job.profile].label),
      element('p', 'Validade ' + date(job.expires) + (job.model === 'none' ? '' : ' · ' + job.model)));
    if (job.ended_at) card.append(element('p', 'Remoção registrada em ' + date(job.ended_at)));
    if (job.cleanup_delayed) card.append(element('p', 'A remoção está atrasada. A esteira continuará tentando.', 'notice'));
    const history = element('details');
    history.append(element('summary', 'Histórico da esteira'));
    const timeline = element('ol');
    for (const event of job.events) timeline.append(element('li', date(event.at) + ' · ' + event.label));
    history.append(timeline);
    card.append(history);
    const actions = element('div', '', 'job-actions');
    if (stillAvailable(job)) {
      actions.append(button('Baixar entrega', () => deliver(job, 'entrega-' + job.id + '.md', () => handoff(job), 'text/markdown;charset=utf-8')));
      actions.append(button('Baixar manifesto', () => deliver(job, 'manifesto-' + job.id + '.json', () => JSON.stringify(manifest(job), null, 2), 'application/json')));
    }
    if (active(job) && state !== 'closing') {
      const cancel = button('Encerrar', () => {
        if (confirm('Encerrar este ambiente? Os dados locais da VM serão removidos.')) mutate({ action: 'cancel', id: job.id });
      }, 'secondary danger');
      cancel.dataset.cancel = '1';
      actions.append(cancel);
    }
    card.append(actions);
    return card;
  });
  byId('jobs').replaceChildren(...(cards.length ? cards : [element('p', 'Nenhum ambiente solicitado.', 'muted')]));
}

async function refresh(automatic = false) {
  if (!gateway || refreshing) return;
  refreshing = true;
  controls();
  try {
    ({ jobs } = await gateway({ action: 'list' }));
    render();
  } catch (error) {
    if (!automatic) notice('job-status', error.message, true);
  } finally {
    refreshing = false;
    controls();
  }
}
async function mutate(input) {
  if (!gateway || busy) return;
  busy = true;
  controls();
  notice('job-status', '');
  try {
    await gateway(input);
    if (input.action === 'create') {
      clearPending();
      notice('job-status', 'Pedido registrado. O painel acompanha a esteira.');
    }
    await refresh();
  } catch (error) {
    notice('job-status', error.message, true);
    await refresh(true);
  } finally {
    busy = false;
    controls();
  }
}

addOptions('profile', fields.profile.enum, (id) => profiles[id].label);
addOptions('hours', fields.hours.enum, (hours) => hours + ' horas');
addOptions('model', fields.model.enum, (model) => model === 'none' ? 'Sem modelo local' : model);
byId('hours').value = '4';
syncForm();
byId('config-form').addEventListener('change', syncForm);
document.querySelectorAll('[data-example]').forEach((target) => target.addEventListener('click', () => {
  byId('prompt').value = target.dataset.example;
  byId('prompt').focus();
}));
byId('auto-provision').addEventListener('change', (event) => {
  byId('plan-button').textContent = event.target.checked ? 'Solicitar e provisionar' : 'Interpretar pedido';
});
byId('prompt-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  if (!gateway || busy) return;
  busy = true;
  controls();
  notice('plan-status', 'Interpretando o pedido…');
  const automatic = byId('auto-provision').checked;
  let automaticPlan;
  try {
    const { plan, planner } = await gateway({ action: 'plan', prompt: byId('prompt').value });
    notice('plan-status', plan.note, plan.decision !== 'supported');
    if (plan.decision === 'supported') {
      byId('profile').value = plan.profile;
      byId('hours').value = String(plan.hours);
      byId('model').value = plan.model;
      syncForm();
      byId('catalog').open = true;
      if (automatic && (planner === 'llm' || demo) && !jobs.some(active)) {
        automaticPlan = { profile: plan.profile, hours: plan.hours, model: plan.model };
      } else if (automatic) {
        const message = jobs.some(active) ? 'Encerre o ambiente ativo para enviar este plano.' :
          'O planejamento por regras está ativo. Revise o plano e confirme para provisionar.';
        notice('plan-status', message);
      }
    }
  } catch (error) {
    notice('plan-status', error.message, true);
  } finally {
    busy = false;
    controls();
  }
  if (automaticPlan) {
    await mutate({ action: 'create', id: idFor(automaticPlan), plan: automaticPlan });
  }
});
byId('config-form').addEventListener('submit', (event) => {
  event.preventDefault();
  const plan = { profile: byId('profile').value, hours: Number(byId('hours').value), model: byId('model').value };
  if (!validatePlan(plan)) return notice('plan-status', 'Revise as opções do catálogo.', true);
  mutate({ action: 'create', id: idFor(plan), plan });
});
byId('refresh').addEventListener('click', () => { notice('job-status', ''); refresh(); });
byId('admin-refresh').addEventListener('click', async () => {
  const target = byId('admin-list');
  const action = byId('admin-refresh');
  if (!gateway || action.disabled) return;
  action.disabled = true;
  target.textContent = 'Consultando…';
  try {
    const { environments } = await gateway({ action: 'adminList' });
    if (!environments.length) {
      target.textContent = 'Nenhuma solicitação registrada.';
      return;
    }
    const table = element('table');
    const head = table.createTHead().insertRow();
    for (const label of ['Solicitante', 'Perfil', 'Status', 'Vencimento']) {
      const header = element('th', label);
      header.scope = 'col';
      head.append(header);
    }
    const rows = table.createTBody();
    for (const job of environments) {
      const row = rows.insertRow();
      for (const value of [job.owner, profiles[job.profile].label, job.cleanup_delayed ? 'Remoção atrasada' : statuses[job.state], date(job.expires)]) {
        row.append(element('td', value));
      }
    }
    const scroll = element('div', '', 'admin-table');
    scroll.append(table);
    target.replaceChildren(scroll);
  } catch (error) {
    target.textContent = error.message;
  } finally {
    action.disabled = false;
  }
});
async function integrationCall(body) {
  try {
    return (await client.functions.invoke('integrationsAdmin', body)).data;
  } catch (error) {
    throw new Error(error.response?.data?.error || error.data?.error || 'Integração indisponível.');
  }
}
byId('integration-load').addEventListener('click', async (event) => {
  const target = byId('integration-output');
  const action = event.currentTarget;
  action.disabled = true;
  target.textContent = 'Carregando catálogo…';
  try {
    const { providers, inferenceEnabled } = await integrationCall({ action: 'catalog' });
    const queryable = providers.filter((item) => item.configured && item.capability === 'inspect');
    byId('integration-select').replaceChildren(...queryable.map((item) => new Option(item.name, item.id)));
    byId('integration-form').hidden = queryable.length === 0;
    const list = element('ul');
    for (const item of providers) {
      list.append(element('li', item.name + ' · ' + (item.configured ? 'Configuração preenchida' : 'Configuração pendente')));
    }
    target.replaceChildren(element('p', inferenceEnabled ? 'Inferência habilitada no gateway.' : 'Inferência desabilitada no gateway.'), list);
  } catch (error) {
    byId('integration-form').hidden = true;
    target.textContent = error.message;
  } finally {
    action.disabled = false;
  }
});
byId('integration-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const target = byId('integration-output');
  const submit = event.submitter;
  if (submit) submit.disabled = true;
  target.textContent = 'Consultando serviço…';
  try {
    const { items, hasMore } = await integrationCall({ action: 'inspect', provider: byId('integration-select').value });
    target.replaceChildren(element('pre', JSON.stringify(items, null, 2), 'integration-result'));
    if (hasMore) target.append(element('p', 'Esta consulta mostra até 20 resultados.'));
  } catch (error) {
    target.textContent = error.message;
  } finally {
    if (submit) submit.disabled = false;
  }
});
byId('login').addEventListener('click', () => client.auth.redirectToLogin(location.href));

async function init() {
  controls();
  if (demo) {
    byId('mode').hidden = false;
    byId('mode').textContent = 'Demonstração local';
    requestScope = "demo";
    gateway = demoGateway();
  } else if (!appId) {
    notice('startup', 'Configure o ID do aplicativo Base44 para ativar o portal.', true);
  } else {
    try {
      const { createClient } = await import('@base44/sdk');
      client = createClient({ appId, appBaseUrl: import.meta.env.VITE_BASE44_APP_URL || location.origin });
      try {
        const user = await client.auth.me();
        requestScope = user.id;
        byId('admin').hidden = user.role !== 'admin';
      } catch (error) {
        if ([401, 403].includes(error.status ?? error.response?.status)) {
          byId('login').hidden = false;
          notice('startup', 'Entre com a conta convidada para abrir o portal.');
          byId('jobs').replaceChildren(element('p', 'Aguardando autenticação.', 'muted'));
          return;
        }
        throw error;
      }
      gateway = async (body) => {
        try {
          return (await client.functions.invoke('environment', body)).data;
        } catch (error) {
          const status = error.response?.status ?? error.status;
          if (status === 401) byId('login').hidden = false;
          throw new Error(error.response?.data?.error || error.data?.error || 'Operação indisponível. Atualize o painel.');
        }
      };
    } catch {
      notice('startup', 'Não foi possível conectar ao Base44.', true);
    }
  }
  controls();
  if (gateway) {
    await refresh();
    setInterval(() => {
      if (!document.hidden && jobs.some(active)) {
        render();
        refresh(true);
      }
    }, demo ? 1000 : 30000);
  } else {
    byId('jobs').replaceChildren(element('p', 'Aguardando configuração.', 'muted'));
  }
}
init();
