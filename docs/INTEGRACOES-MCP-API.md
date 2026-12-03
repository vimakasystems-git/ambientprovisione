# Gateway de integrações MCP e API

O portal Base44 usa a API do gateway para administrar integrações e, opcionalmente, interpretar pedidos com um provedor externo de IA. O mesmo gateway oferece MCP remoto via Streamable HTTP. O MCP por stdio usa o mesmo catálogo e pode rodar localmente em IDEs e clientes compatíveis.

## Catálogo

| ID da integração | Serviço | Operação |
|---|---|---|
| `azure` | Azure Resource Manager | Consultar VMs no resource group cadastrado |
| `gcp` | Google Cloud Compute Engine | Consultar VMs do projeto cadastrado |
| `github` | GitHub Actions | Consultar últimas execuções do repositório |
| `gitlab` | GitLab CI/CD | Consultar pipelines do projeto |
| `azure_devops` | Azure DevOps Pipelines | Consultar builds do projeto |
| `jenkins` | Jenkins | Consultar builds do job cadastrado |
| `argocd` | Argo CD | Consultar saúde e sincronização das aplicações do projeto |
| `kubernetes` | Kubernetes | Consultar réplicas de deployments do namespace |
| `terraform` | HCP Terraform | Consultar execuções do workspace |
| `prometheus` | Prometheus | Consultar quantidade de targets da métrica `up` |
| `grafana` | Grafana | Consultar dashboards acessíveis à conta de serviço |
| `datadog` | Datadog | Consultar metadados e status de monitores |
| `sentry` | Sentry | Consultar projetos da organização |
| `pagerduty` | PagerDuty | Consultar incidentes acionados de um serviço |
| `new_relic` | New Relic NerdGraph | Verificar acesso à conta via consulta de metadados |

Para IA, use os IDs `openai`, `anthropic`, `gemini`, `vertex`, `azure_openai`, `bedrock`, `minimax`, `mistral`, `xai`, `deepseek`, `openrouter` ou `cerebrobrasil`. Os adaptadores devolvem texto e usam o modelo configurado para cada conta. Ao usar Azure OpenAI, informe a URL terminada em `/openai/v1` e o **nome do deployment** como modelo. No Bedrock, informe o endpoint de Chat Completions compatível com seu modelo, como a base `https://bedrock-runtime.REGIAO.amazonaws.com/openai/v1`, com uma chave Bedrock autorizada. Configure Vertex com ADC, região e ID do modelo do publisher Google.

O catálogo indica que as configurações obrigatórias estão preenchidas. Para Azure e Google Cloud, valide também a credencial ambiente e execute a consulta real. O catálogo informa a capacidade do conector. A consulta é que confirma acesso ao fornecedor. As consultas retornam metadados de até 20 itens e um indicador de resultados adicionais quando o serviço o fornece.

## Executar e configurar o Base44

Requer Node.js 22 ou superior. A partir da pasta `integrations/`:

```bash
npm ci
npm test
cp .env.example .env
npm start
```

No Windows, use `Copy-Item .env.example .env` em vez de `cp`, se necessário. Preencha os tokens gerados aleatoriamente com pelo menos 32 caracteres e as variáveis dos fornecedores que deseja ativar. Use valores distintos para API, MCP remoto e métricas. O servidor padrão escuta somente em loopback. Em produção, publique o processo ou contêiner atrás de um proxy HTTPS, com acesso ao escopo de rede necessário aos fornecedores. Use `HOST=0.0.0.0` se o processo precisar aceitar tráfego de um proxy em outro contêiner. O `Dockerfile` inclui apenas o gateway e o transporte MCP remoto.

Configure os segredos no portal Base44:

| Nome | Uso |
|---|---|
| `INTEGRATIONS_GATEWAY_URL` | Origem HTTPS dedicada ao gateway, sem subcaminho |
| `INTEGRATIONS_GATEWAY_TOKEN` | Mesmo token de `INTEGRATIONS_TOKEN` no gateway |
| `PLANNER_MODE` | `llm` para planejamento assistido por IA |
| `PLANNER_PROVIDER` | `base44` ou o ID de um provedor externo cadastrado |

Em **Administração → Integrações externas**, carregue o catálogo e selecione um serviço configurado. A função do Base44 valida o papel administrativo antes de consultar o gateway. Para ativar a inferência externa, configure `INTEGRATIONS_ENABLE_INFERENCE=1` e o provedor escolhido. A troca de provedor acontece apenas no servidor e preserva a validação do catálogo de ambientes e a cota do planejador. O portal pode pedir revisão se o provedor falhar ou devolver um plano inválido.

### API REST

A especificação está em `integrations/openapi.json`. Envie o token do gateway como Bearer nas rotas `/v1`.

| Método e rota | Corpo ou finalidade |
|---|---|
| `GET /healthz` | Estado do processo |
| `GET /v1/connectors` | Capacidade e configuração local por provedor |
| `POST /v1/inspect` | `{"provider":"github"}` |
| `POST /v1/ai/generate` | `{"provider":"openai","prompt":"Resuma o objetivo deste ambiente de POC.","maxTokens":128}` |
| `GET /metrics` | Exposição Prometheus com o token de métricas |

O servidor usa uma janela de 30 chamadas externas por minuto por processo. Use quotas no provedor e no ambiente de hospedagem para limites compartilhados entre réplicas. Configure contas de serviço, projetos, repositórios e namespaces dedicados ao piloto. Os modelos recebem o texto solicitado. As consultas de observabilidade e DevOps devolvem metadados ao operador ou cliente MCP.

### MCP

Para um cliente local que suporte a estrutura `mcpServers`:

```json
{
  "mcpServers": {
    "vimaka-integrations": {
      "command": "node",
      "args": [
        "--env-file=/caminho/absoluto/integrations/.env",
        "/caminho/absoluto/integrations/mcp.js"
      ]
    }
  }
}
```

Para um cliente remoto, selecione Streamable HTTP e aponte para `https://SEU-GATEWAY/mcp` com o header `Authorization: Bearer SEU_TOKEN_MCP`. A rota só é ativada se `INTEGRATIONS_MCP_TOKEN` estiver configurado. A sessão é sem estado e as respostas são JSON. O cliente deve suportar configuração de headers Bearer. A API REST usa credencial separada.

| Ferramenta MCP | Capacidade |
|---|---|
| `list_integrations` | Lista os serviços e o estado da configuração |
| `inspect_service` | Consulta um serviço no escopo cadastrado |
| `generate_text` | Envia mensagem ao modelo configurado, mediante habilitação de inferência |

### CerebroBrasil

O repositório da Vimaka identifica o app Base44 como a fonte canônica e o Worker do domínio como gateway. A versão publicada do contrato de chat ainda precisa ser confirmada. Se já existir um endpoint compatível com Chat Completions, configure a URL HTTPS completa em `CEREBROBRASIL_CHAT_URL`, a chave em `CEREBROBRASIL_API_KEY` e o ID em `CEREBROBRASIL_MODEL`.

O pacote também inclui a função receptora `integrations/cerebrobrasil-base44/functions/vimakaChat/entry.ts`. Para instalar no app Base44 do **CerebroBrasil**, copie a pasta `vimakaChat` para o diretório de funções do projeto canônico. Configure `VIMAKA_INFERENCE_TOKEN` e `VIMAKA_INFERENCE_ALIAS` nesse app e faça deploy apenas desse recurso. Use o mesmo token e alias no gateway. Confirme a URL da função publicada antes de preencher `CEREBROBRASIL_CHAT_URL`. A função receptora chama o modelo padrão do CerebroBrasil via InvokeLLM. O limite informado ao receber o pedido orienta o tamanho da resposta no prompt. A cobrança segue o modelo e os limites configurados no app CerebroBrasil.

### Identidades e observabilidade

| Serviço | Escopo inicial |
|---|---|
| Azure | `DefaultAzureCredential` com identidade gerenciada ou service principal. Use Reader no resource group piloto. |
| Google Cloud | Application Default Credentials com Workload Identity Federation ou identidade do workload. Use as permissões de leitura de instâncias no projeto do piloto. Vertex precisa de acesso de inferência próprio. |
| GitHub, GitLab, Azure DevOps e Jenkins | Leitura das execuções no repositório, projeto ou job cadastrado. |
| Kubernetes e Argo CD | Kubernetes RBAC com `list` de deployments no namespace. No Argo CD, permissão de leitura de aplicações no projeto. |
| Prometheus e Grafana | Leitura pelo endpoint HTTPS protegido e conta de serviço com acesso aos dashboards previstos. |
| Datadog, Sentry, PagerDuty e New Relic | Credenciais de leitura limitadas à conta, organização, serviço ou visibilidade necessária. |

O exemplo `integrations/observability/otel-collector.example.yaml` usa um Collector com receptor Prometheus para coletar os contadores HTTP do gateway. Informe `INTEGRATIONS_METRICS_HOST` no formato `host[:porta]`, o segredo de métricas e o endpoint OTLP de destino. O contador inclui a operação REST e o status, sem o prompt, o token e o nome de usuário. O mesmo endpoint pode ser coletado diretamente pelo Prometheus.

## Infraestrutura Azure e Google Cloud

Os diretórios `integrations/infra/azure` e `integrations/infra/gcp` contêm raízes Terraform para preparar VMs privadas Windows ou Linux. Cada ambiente requer uma imagem aprovada, uma rede privada existente e seu próprio estado Terraform. Use um backend remoto criptografado com bloqueio e autorização do workspace. No Azure Windows, a senha do convidado é sensível, enviada por meio do ambiente de execução e persistida no estado Terraform. No Google Cloud, prepare OS Login/IAP para Linux e o acesso Windows pela rede privada do time. No Azure, configure Bastion ou acesso privado equivalente antes de liberar as sessões.

Copie `example.tfvars` para `pilot.tfvars`, preencha os valores da conta e mantenha senhas no ambiente da esteira. Execute `terraform init`, `terraform validate` e `terraform plan -var-file=pilot.tfvars` no diretório do provedor. Aplique e destrua pela esteira autenticada da sua organização. A tag de validade registra a data planejada de remoção. Conecte o processo de remoção externo a essa tag antes de usar a infraestrutura em autoatendimento.

O portal continua usando o broker AWS para provisionamento e encerramento automáticos. O gateway integra **inventário** Azure e Google Cloud e os modelos Terraform deixam preparado o plano de infraestrutura. A criação, entrega e expiração multicloud pelo mesmo pedido exigem workers dedicados aos dois provedores, com processamento idempotente e teste de acesso por identidade.

## Aceite sugerido

1. Publique o gateway com credenciais de teste e carregue o catálogo no Base44 como administrador.
2. Valide o inventário em um resource group Azure e em um projeto Google Cloud. Valide uma execução de pipeline e um serviço de observabilidade.
3. Em um cliente MCP, execute `list_integrations` e `inspect_service` pelo transporte escolhido. Confira o bloqueio com o token errado.
4. Com uma chave de sandbox, ative inferência e consulte um modelo. Valide o planejamento no Base44 com uma descrição suportada. Repita com o CerebroBrasil após a publicação da função receptora.
5. Valide um plano Terraform por SO e nuvem com as imagens da organização. Confira rede privada, estado remoto e procedimento de destruição.

Referências: [Azure Compute REST](https://learn.microsoft.com/en-us/rest/api/compute/virtual-machines/list?view=rest-compute-2025-04-01), [Compute Engine](https://cloud.google.com/compute/docs/reference/rest/v1/instances/aggregatedList), [MCP SDK](https://ts.sdk.modelcontextprotocol.io/), [GitHub Actions REST](https://docs.github.com/en/rest/actions/workflow-runs), [API Prometheus](https://prometheus.io/docs/prometheus/latest/querying/api/), [OpenTelemetry Collector](https://opentelemetry.io/docs/collector/configuration/), [MiniMax](https://platform.minimax.io/docs/api-reference/text-openai-api), [CerebroBrasil](https://github.com/vimakasystems-git/cerebrobrasil.com.br).

## GitHub e GitLab

O GitHub Actions usa `.github/workflows/validate.yml` e o GitLab CI usa `.gitlab-ci.yml`. Os dois pipelines validam o build do portal, os testes Node.js e Python e a configuração Terraform dos dois provedores. Nenhum job aplica Terraform, publica no Base44 ou precisa de chaves dos fornecedores.

Use o repositório da Vimaka no GitHub como fonte principal. No GitLab, importe esse repositório para um projeto privado do grupo da organização e configure o espelhamento de pull, se disponível para seu plano. Se o espelhamento não estiver disponível, use um segundo remoto na sua esteira corporativa. Em ambos os casos, confirme que o runner GitLab está disponível para o projeto. Após a primeira execução em cada serviço, cadastre no gateway o repositório GitHub e o projeto GitLab, com credenciais de leitura das execuções.

Validação local do Terraform nesta entrega chegou ao download dos provedores verificados e à formatação dos arquivos. A inicialização do processo de validação por esquema parou porque o ambiente local bloqueou a abertura de socket Unix pelos plugins. Os runners de CI executam essa validação.
