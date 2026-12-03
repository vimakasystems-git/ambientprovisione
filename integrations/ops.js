import { DefaultAzureCredential } from '@azure/identity';
import { GoogleAuth } from 'google-auth-library';
import { basic, bearer, endpoint, IntegrationError, json, segment, select } from './request.js';

export function googleToken(scope) {
  let auth;
  return async () => {
    auth ??= new GoogleAuth({ scopes: [scope] });
    const token = await auth.getAccessToken();
    if (!token) throw new IntegrationError(503, 'Credencial ADC do Google indisponível.');
    return token;
  };
}

export function azureToken() {
  let credential;
  return async () => {
    credential ??= new DefaultAzureCredential();
    const token = await credential.getToken('https://management.azure.com/.default', { abortSignal: AbortSignal.timeout(10000) });
    if (!token?.token) throw new IntegrationError(503, 'Credencial Azure indisponível.');
    return token.token;
  };
}

const connector = (name, category, requires, read) => ({ name, category, requires: requires.split(' '), read });
const result = (items, more = false) => ({ items, hasMore: Boolean(more) });
const rows = (data, keys, more = false) => result(select(data, keys), more || (Array.isArray(data) && data.length > 20));
export const ops = {
  azure: connector('Azure Resource Manager', 'cloud', 'AZURE_SUBSCRIPTION_ID AZURE_RESOURCE_GROUP', async (c) => {
    const path = 'subscriptions/' + c.seg('AZURE_SUBSCRIPTION_ID') + '/resourceGroups/' + c.seg('AZURE_RESOURCE_GROUP');
    const d = await c.get('https://management.azure.com', path + '/providers/Microsoft.Compute/virtualMachines',
      { 'api-version': '2025-04-01' }, bearer(await c.azure()));
    return rows(d.value, ['name', 'location', 'type'], d.nextLink);
  }),
  gcp: connector('Google Cloud Compute Engine', 'cloud', 'GOOGLE_CLOUD_PROJECT', async (c) => {
    const path = 'compute/v1/projects/' + c.seg('GOOGLE_CLOUD_PROJECT') + '/aggregated/instances';
    const d = await c.get('https://compute.googleapis.com', path, {
      maxResults: 20, returnPartialSuccess: 'true', fields: 'items/instances(name,zone,status),nextPageToken',
    }, bearer(await c.google()));
    return rows(Object.values(d.items || {}).flatMap((x) => x.instances || []), ['name', 'zone', 'status'], d.nextPageToken);
  }),
  github: connector('GitHub Actions', 'devops', 'GITHUB_TOKEN GITHUB_OWNER GITHUB_REPO', async (c) => {
    const d = await c.get('https://api.github.com', 'repos/' + c.seg('GITHUB_OWNER') + '/' + c.seg('GITHUB_REPO') + '/actions/runs',
      { per_page: 20 }, { ...c.bearer('GITHUB_TOKEN'), 'X-GitHub-Api-Version': '2022-11-28' });
    return rows(d.workflow_runs, ['id', 'name', 'status', 'conclusion', 'created_at'], d.total_count > 20);
  }),
  gitlab: connector('GitLab CI/CD', 'devops', 'GITLAB_TOKEN GITLAB_PROJECT', async (c) => rows(
    await c.get(c.env.GITLAB_URL || 'https://gitlab.com', 'api/v4/projects/' + c.seg('GITLAB_PROJECT') + '/pipelines',
      { per_page: 21 }, { 'PRIVATE-TOKEN': c.need('GITLAB_TOKEN') }), ['id', 'status', 'ref', 'created_at'],
  )),
  azure_devops: connector('Azure DevOps Pipelines', 'devops', 'AZDO_ORG AZDO_PROJECT AZDO_PAT', async (c) => {
    const d = await c.get('https://dev.azure.com', c.seg('AZDO_ORG') + '/' + c.seg('AZDO_PROJECT') + '/_apis/build/builds',
      { '$top': 21, 'api-version': '7.1' }, basic('', c.need('AZDO_PAT')));
    return rows(d.value, ['id', 'buildNumber', 'status', 'result', 'queueTime']);
  }),
  jenkins: connector('Jenkins', 'devops', 'JENKINS_JOB_URL JENKINS_USER JENKINS_TOKEN', async (c) => {
    const d = await c.get(c.need('JENKINS_JOB_URL'), 'api/json',
      { tree: 'builds[number,result,building,timestamp]{0,21}' }, basic(c.need('JENKINS_USER'), c.need('JENKINS_TOKEN')));
    return rows(d.builds, ['number', 'result', 'building', 'timestamp']);
  }),
  argocd: connector('Argo CD', 'devops', 'ARGOCD_URL ARGOCD_TOKEN ARGOCD_PROJECT', async (c) => {
    const d = await c.get(c.need('ARGOCD_URL'), 'api/v1/applications', { projects: c.need('ARGOCD_PROJECT') }, c.bearer('ARGOCD_TOKEN'));
    return rows(d.items?.map((x) => ({ name: x.metadata?.name, sync: x.status?.sync?.status, health: x.status?.health?.status })), ['name', 'sync', 'health']);
  }),
  kubernetes: connector('Kubernetes Deployments', 'sre', 'K8S_API_URL K8S_NAMESPACE K8S_TOKEN', async (c) => {
    const d = await c.get(c.need('K8S_API_URL'), 'apis/apps/v1/namespaces/' + c.seg('K8S_NAMESPACE') + '/deployments',
      { limit: 20 }, c.bearer('K8S_TOKEN'));
    return rows(d.items?.map((x) => ({ name: x.metadata?.name, desired: x.spec?.replicas, available: x.status?.availableReplicas ?? 0 })),
      ['name', 'desired', 'available'], d.metadata?.continue);
  }),
  terraform: connector('HCP Terraform', 'devops', 'TFC_WORKSPACE_ID TFC_TOKEN', async (c) => {
    const d = await c.get('https://app.terraform.io', 'api/v2/workspaces/' + c.seg('TFC_WORKSPACE_ID') + '/runs',
      { 'page[size]': 20 }, c.bearer('TFC_TOKEN'));
    return rows(d.data?.map((x) => ({ id: x.id, status: x.attributes?.status, created: x.attributes?.['created-at'] })),
      ['id', 'status', 'created'], d.links?.next);
  }),
  prometheus: connector('Prometheus', 'observability', 'PROMETHEUS_URL PROMETHEUS_TOKEN', async (c) => {
    const d = await c.get(c.need('PROMETHEUS_URL'), 'api/v1/query', { query: 'count(up) or vector(0)' }, c.bearer('PROMETHEUS_TOKEN'));
    if (d.status !== 'success') throw new IntegrationError(502, 'O Prometheus não concluiu a consulta.');
    return rows(d.data?.result?.map((x) => ({ metric: 'targets', value: x.value?.[1] })), ['metric', 'value']);
  }),
  grafana: connector('Grafana', 'observability', 'GRAFANA_URL GRAFANA_TOKEN', async (c) => rows(
    await c.get(c.need('GRAFANA_URL'), 'api/search', { type: 'dash-db', limit: 21 }, c.bearer('GRAFANA_TOKEN')), ['uid', 'title', 'folderTitle'],
  )),
  datadog: connector('Datadog', 'observability', 'DATADOG_API_KEY DATADOG_APP_KEY', async (c) => {
    const site = c.env.DATADOG_SITE || 'datadoghq.com';
    if (!['datadoghq.com', 'datadoghq.eu', 'us3.datadoghq.com', 'us5.datadoghq.com', 'ap1.datadoghq.com', 'ap2.datadoghq.com', 'ddog-gov.com'].includes(site)) {
      throw new IntegrationError(503, 'Site do Datadog inválido.');
    }
    const d = await c.get('https://api.' + site, 'api/v1/monitor',
      { page: 0, page_size: 21 }, { 'DD-API-KEY': c.need('DATADOG_API_KEY'), 'DD-APPLICATION-KEY': c.need('DATADOG_APP_KEY') });
    return rows(d, ['id', 'name', 'type', 'overall_state']);
  }),
  sentry: connector('Sentry', 'observability', 'SENTRY_ORG SENTRY_TOKEN', async (c) => rows(
    await c.get(c.env.SENTRY_URL || 'https://sentry.io', 'api/0/organizations/' + c.seg('SENTRY_ORG') + '/projects/',
      { per_page: 21 }, c.bearer('SENTRY_TOKEN')), ['id', 'slug', 'name', 'platform'],
  )),
  pagerduty: connector('PagerDuty', 'sre', 'PAGERDUTY_TOKEN PAGERDUTY_SERVICE_ID', async (c) => {
    const d = await c.get('https://api.pagerduty.com', 'incidents', {
      limit: 20, 'service_ids[]': c.need('PAGERDUTY_SERVICE_ID'), 'statuses[]': 'triggered',
    }, { Authorization: 'Token token=' + c.need('PAGERDUTY_TOKEN'), Accept: 'application/vnd.pagerduty+json;version=2' });
    return rows(d.incidents, ['id', 'title', 'status', 'urgency', 'created_at'], d.more);
  }),
  new_relic: connector('New Relic', 'observability', 'NEW_RELIC_API_KEY NEW_RELIC_ACCOUNT', async (c) => {
    const account = Number(c.need('NEW_RELIC_ACCOUNT'));
    if (!Number.isSafeInteger(account) || account < 1 || account > 2147483647) throw new IntegrationError(503, 'Conta New Relic inválida.');
    const base = c.env.NEW_RELIC_REGION === 'eu' ? 'https://api.eu.newrelic.com' : 'https://api.newrelic.com';
    const d = await c.request(endpoint(base, 'graphql'), json({
      query: 'query ($id:Int!) { actor { account(id:$id) { id name } } }', variables: { id: account },
    }, { 'API-Key': c.need('NEW_RELIC_API_KEY') }));
    if (d.errors?.length || !d.data?.actor?.account) throw new IntegrationError(502, 'A conta New Relic não pôde ser consultada.');
    return rows([d.data.actor.account], ['id', 'name']);
  }),
};
