# AmbientProvisione · QA, segurança e jornadas

Revisão de 3 de dezembro de 2026. Aplicação [AmbientProvisione](https://ambientprovisione.base44.app), checkpoint Base44 `21b925269f572f26c4a3a24a29d9c14b08f0b8e5`. A aplicação TanStack do Base44 usa um código-fonte próprio. Este repositório contém o portal de referência, o broker AWS, o gateway de integrações e os módulos Terraform. As evidências foram obtidas em quatro superfícies distintas: inspeção de código, testes com fixtures, navegador com o componente nativo e broker simulado, e consultas HTTP anônimas ao site publicado.

## Resultado e aderência à proposta

| Proposta inicial | Implementação revisada | Aceite |
|---|---|---|
| Solicitar ambiente rapidamente | Pedido por texto ou formulário com perfil, duração e modelo quando aplicável. Windows não apresenta seletor de modelo local. | Formulário real testado em Chromium com serviços simulados. |
| A IA entende e aprova a composição | Planejamento restringe SO, perfil, duração e modelo ao contrato. Pedidos ambíguos, versões exatas e software em homologação pedem revisão. IA externa pode ser usada via gateway, mediante configuração e reserva de cota no broker. | Classificação e seleção validadas localmente; gateway externo simulado. |
| Provisionar Windows e Linux automaticamente | Broker AWS com quatro perfis, validação por SSM, entrega, expiração e remoção. O portal mapeia estados do broker e condiciona o acesso à confirmação da VM. | Código e ciclo simulado. Sandbox com VMs reais, AMIs e identidades ainda pendente. |
| Integrar GitHub, GitLab, IA e ferramentas | GitHub e Google são opcionais para pedir VM. GitHub Actions e GitLab CI estão no repositório. Gateway MCP e REST contempla 27 provedores e serviços. A consulta de integração não instala software na VM. | GitHub CI verificado; GitLab depende de projeto de destino. Validar credenciais, acesso e quotas dos provedores em sandbox. |
| Provisionar em Azure e Google Cloud | Inventário e módulos Terraform privados separados do fluxo de VM do portal. | Falta implementar workers, handoff por identidade e descarte como parte do mesmo pedido. |
| Agentes e software montados dinamicamente | Agentes consultivos, manifesto e modelos de catálogo, com o runtime Ollama opcional nas imagens Linux. | Geração autônoma de stacks arbitrárias, agentes por pedido e treinamento de modelos ficam fora do piloto. |

## Catálogo revisado

### Perfis aceitos pela API AWS

| Perfil | Imagem de referência | Verificação no código de smoke test |
|---|---|---|
| `linux-python` | Ubuntu 24.04 LTS | Git e Python 3 |
| `linux-node` | Ubuntu 24.04 LTS | Git, Node.js e npm |
| `windows-dotnet` | Windows Server 2022 | Git e .NET SDK |
| `windows-python` | Windows Server 2022 | Git e Python |

As imagens da tabela são referências do catálogo. A AMI, região e tipo EC2 são configurados pelo operador e ainda exigem comprovação no sandbox. O smoke test atual verifica presença e execução das ferramentas. Atestar a versão instalada depende de estender o manifesto do broker e testar a AMI correspondente. Prazos aceitos: 2, 4, 8 ou 24 horas. O modelo `qwen2.5:1.5b` é opcional em perfis Linux.

### Candidatos de homologação

- **Imagens:** Ubuntu 26.04 LTS, Debian 13, Amazon Linux 2023 e Windows Server 2025.
- **Runtimes:** Python 3.14, Node.js 24 LTS, .NET 10 LTS e Java 21.
- **Serviços locais:** Docker/Compose, Podman, PostgreSQL, Redis e JupyterLab.
- **Infra e observabilidade:** Kubernetes, Helm, Terraform, OpenTelemetry, Prometheus e Grafana. A consulta via gateway e a instalação dentro da VM são operações distintas.

O portal bloqueia o envio de artefatos incompatíveis e os campos extras que o contrato AWS não aplica. Integrações por perfil e dependências instaláveis precisam de catálogo versionado no broker, com testes e aprovação das imagens.

## Jornadas

```mermaid
flowchart TD
  A["Escolher como pedir"] --> B["Descrever a POC"]
  A --> C["Selecionar perfil"]
  B --> D{"Pedido cabe no catálogo?"}
  D -->|Sim| E["Revisar o plano"]
  D -->|Não ou ambíguo| F["Ajustar o pedido"]
  C --> E
  E --> G["Enviar e acompanhar"]
  G --> H{"Validação concluída?"}
  H -->|Sim| I["Abrir entrega e acessar"]
  H -->|Falha ou pendência| J["Consultar status e dependência"]
  I --> K["Encerrar ou aguardar expiração"]
  K --> L["Confirmar remoção"]
```

```mermaid
flowchart TD
  A["Administração do piloto"] --> B["Validar broker, AMI e identidade"]
  A --> C["Validar gateway e conectores"]
  B --> D["Abrir fluxo AWS no sandbox"]
  C --> E["Verificar escopo e consumo"]
  D --> F["Conferir entrega e remoção"]
  F --> G{"Limpeza confirmada?"}
  G -->|Sim| H["Registrar evidência"]
  G -->|Não| I["Acompanhar alarme e retentativas"]
```

As quatro jornadas também estão na seção [Jornadas do usuário](https://ambientprovisione.base44.app/catalogo#jornadas) dentro do portal. O painel perdeu a etapa obrigatória aparente de conectar GitHub ou Google. A montagem passou de quatro etapas para um formulário. Em um perfil já escolhido e com duração padrão, basta enviar o pedido. As integrações e os artefatos continuam acessíveis nas áreas próprias.

## Segurança e integrações

| Verificação | Evidência e decisão |
|---|---|
| Transporte e cabeçalhos | A amostra pública de `/login` apresentou HTTPS, HSTS de um ano, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin` e cache privado. CSP e Permissions Policy não foram observadas nessa amostra. Validar uma política CSP em staging antes de aplicar ao login federado e aos agentes. |
| Autorização | Revisão do middleware de sessão, role de administrador e escopo por usuário. O broker valida proprietário e catálogo no servidor. Repetir com dois usuários reais e duas identidades AWS antes da liberação. |
| IA e custos | Padrões de credenciais barrados antes do modelo. O refinamento estruturado virou formatação determinística. A IA do pedido usa a cota do broker; respostas de modelo que trocam perfil, prazo ou modelo reconhecidos caem para revisão por regras. Validar o consumo de créditos na conta real. |
| Broker AWS e IAM | Obrigatórios para POC real. A URL HTTPS `/jobs`, token Bearer, AWS Session Manager e federação devem ser verificados em sandbox. O teste de expiração precisa comprovar remoção da VM e discos. |
| Gateway e SCM | Gateway REST/MCP, GitHub, GitLab, Google e provedores de IA são integrações por finalidade. Confirmar permissões mínimas, credenciais e escopo por cliente. As 27 capacidades foram exercitadas com respostas simuladas no repositório. |
| Segredos, PII e observabilidade | Verificação de código e mocks. Nenhum segredo de produção foi inspecionado. Confirmar rotação, políticas e retenção do fornecedor, alarmes e responsável pelo plantão. |

## Medições e testes

- Base44 passou em lint e build. Os testes do backend simularam reserva de cota, recusa de Docker no perfil atual, credencial no prompt, inferência externa, divergência de perfil e validação do pedido.
- O repositório passou novamente pelos **45 testes automatizados**. Os **12 cenários de classificação** e as **seis verificações de catálogo** foram exercitados sobre os novos módulos. O Chromium testou o componente de montagem em **390 px e 1366 px** com serviços simulados: perfil Windows, duração de 8 h, formulário sem modelo local, falha de rede, reenvio com o mesmo UUID e rejeição de artefato incompatível.
- O painel passou de **cinco consultas iniciais para duas**: lista e cotas. Contas externas, conversas e lista completa de artefatos são consultadas quando o usuário acessa as áreas associadas. Os resultados de lista e cotas ganharam janelas curtas de cache no cliente.
- Antes da alteração, cinco requisições independentes por rota tiveram TTFB mediano de **6,18 a 6,47 s** no executor. Na amostra com a conexão reaproveitada, o primeiro documento levou **6,43 s** até o primeiro byte, com **5,85 s** gastos antes de transferir a requisição, durante a abertura do canal. As requisições seguintes tiveram TTFB de **487 ms** no login, **287 ms** na montagem e **320 ms** no catálogo. A amostra descreve o caminho de rede deste executor e HTML público anônimo.
- Após publicar, três sequências devolveram HTTP 200 nas quatro rotas. Medianas do primeiro TTFB e de TLS na raiz: **6,48 s** e **5,91 s**. Com conexão reaproveitada, o TTFB mediano foi **281 ms** no login, **376 ms** na montagem e **283 ms** no catálogo. A variação entre amostras não sustenta uma alegação de melhora da latência HTTP.
- Os tempos públicos não medem o conteúdo autenticado, LCP, INP, CLS, taxa de erros, latência do broker nem tempo de criação das VMs. Instrumentar os percentis do navegador e da esteira antes de declarar um SLO atendido.

## Pendências priorizadas

| Prioridade | Lacuna | Aceite recomendado |
|---|---|---|
| P0 · Piloto | AWS real, AMIs, segregação e descarte | Linux e Windows com dois usuários. Confirmar isolamento, instância e volumes removidos, e alerta de limpeza. |
| P0 · Catálogo | Capacidade publicada pelo broker | Endpoint que informe AMI aprovada, SO, versões, ferramentas, região, ações e disponibilidade por perfil. Verificar esses dados antes de exibir a oferta como ativa. |
| P1 · Integrações | SCM e provedores externos nas contas certas | Exercitar GitHub/GitLab com projeto piloto, CerebroBrasil e gateway com permissões específicas, cotas e rastreabilidade. |
| P1 · Segurança | Validação da sessão real, dependências e políticas de browser | Rodar auditoria da árvore nativa com lockfile reproduzível, avaliar CSP em staging e testar sessão federada e revogação. |
| P1 · Performance | Telemetria ponta a ponta | Medir primeira visita e visita quente em desktop/mobile, desempenho autenticado e tempos por etapa do broker, com volume representativo. |
| P2 · Produto | Perfis e provedores adicionais | Homologar as AMIs candidatas, criar workers Azure/GCP e adicionar conexões por perfil sem prometer instalação implícita. |

### Referências

- [Ubuntu Security Maintenance](https://ubuntu.com/security/esm)
- [Windows Server 2022](https://learn.microsoft.com/en-us/lifecycle/products/windows-server-2022) e [Windows Server 2025](https://learn.microsoft.com/en-us/lifecycle/products/windows-server-2025)
- [Debian stable](https://www.debian.org/releases/stable/) e [versões do Python](https://devguide.python.org/versions/)
- [Node.js Release Working Group](https://github.com/nodejs/Release) e [política de suporte do .NET](https://dotnet.microsoft.com/en-us/platform/support/policy)
- [OWASP API Security](https://owasp.org/API-Security/) e [Web Vitals](https://web.dev/articles/vitals)
