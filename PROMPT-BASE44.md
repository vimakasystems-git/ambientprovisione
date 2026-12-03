# Prompt mestre para o Base44

**Como usar.** Abra um aplicativo novo e privado no Base44 ou o aplicativo já vinculado ao código do pacote. Cole o conteúdo a partir de **Início do prompt** até o fim deste arquivo. O bloco já inclui os requisitos de compliance. O ZIP fornece os arquivos de código, o gateway, a infraestrutura e os pipelines. Se o editor tiver somente o texto, construa o portal com os contratos abaixo e conserve o estado de demonstração até os serviços reais estarem disponíveis. Para vincular o código extraído, siga `docs/IMPLANTACAO.md` e use o CLI Base44.

---

## Início do prompt

Crie **Vimaka Ambientes de Desenvolvimento**, um aplicativo interno e privado, em português do Brasil, para desenvolvedores e arquitetos solicitarem ambientes temporários de teste e prova de conceito em linguagem natural.

### Código e limite de desenvolvimento

Se os arquivos do pacote `vimaka-dev-environments-base44.zip` estiverem disponíveis no projeto, reutilize o portal, os contratos e as funções existentes. Use `README.md`, `docs/IMPLANTACAO.md`, `docs/INTEGRACOES-MCP-API.md` e `docs/compliance/CONTROLES-E-ACEITE.md` como referências. Confirme quais arquivos estão acessíveis antes de declarar que a implementação foi carregada. Caso só tenha acesso a este prompt, construa a interface e os contratos abaixo e mantenha os serviços externos como pendentes.

Trabalhe em um único ciclo de construção inicial. Use um layout compartilhado e formulários dirigidos pelo catálogo. Aproveite o Base44 para autenticação, interface, funções e IA. Mantenha o provisionamento no broker existente. O orçamento interno para ajustes no editor é **até 200 créditos de mensagem**, dentro do limite pedido de 400. Use a demonstração, os testes e o CLI para reduzir iterações. Se o requisito exceder o escopo, registre-o com o motivo e pare antes de refazer componentes. Informe somente o consumo confirmado pelo medidor do workspace. O uso do modelo em operação e os custos de nuvem são separados.

### Experiência do solicitante

1. Exija conta convidada e identidade verificada no workspace. A página **Nova solicitação** inclui um campo de prompt, exemplos Windows e Linux, um botão para interpretar e uma opção desmarcada para autorizar provisionamento automático se o plano for válido.
2. Classifique o pedido com uma chamada ao planejador. Retorne JSON com `decision` (`supported`, `clarify` ou `out_of_catalog`), `profile`, `hours`, `model` e uma orientação curta em `note`. Valide no backend os valores abaixo. Se houver dúvida, peça esclarecimento. Para requisitos fora do catálogo, mantenha a solicitação sem alocação. Preserve o formulário manual para indisponibilidade ou cota esgotada.
3. O formulário dinâmico oferece `linux-python` (Ubuntu, Python e Git), `linux-node` (Ubuntu, Node.js, npm e Git), `windows-dotnet` (Windows Server, .NET e Git) e `windows-python` (Windows Server, Python e Git). Durações de 2, 4, 8 ou 24 horas, com 4 horas quando o usuário não informar duração. Os modelos aceitos são `none` e `qwen2.5:1.5b`. O Qwen via Ollama está disponível apenas nos perfis Linux.
4. Mostre o plano antes da confirmação. Quando o solicitante já tiver marcado a autorização no pedido e a IA retornar um plano válido, envie o pedido sem uma segunda confirmação. Mantenha a revisão obrigatória se o planejamento estiver em modo por regras. Após cadastrar, retorne um identificador e mostre as transições da esteira.
5. Em **Meus ambientes**, mostre fila, provisionamento, validação, disponível, encerrando, encerrado, expirado e falhou. Mostre validade, perfil e eventos do próprio solicitante. Ofereça encerramento explícito e, após os testes do ambiente, gere as instruções de administração em Markdown e o manifesto em JSON. Inclua identificador da solicitação, responsável, SO, ferramentas, modelo, região, instância, validade, passos de acesso e skills utilizadas. Use AWS Session Manager por identidade federada. A entrega nunca contém credenciais.

### Arquitetura e integrações

Preserve o contrato do pacote. O frontend invoca a função `environment` para `plan`, `create`, `list`, `cancel` e `adminList`. Em `create`, aceite um UUID v4 e um plano validado com `profile`, `hours` e `model`. Derive o proprietário da sessão, ignore identificadores de proprietário enviados pelo cliente e mantenha a escrita idempotente no broker. A função administrativa exige papel `admin`. O backend usa `PROVISIONER_URL`, `PROVISIONER_TOKEN`, `PLANNER_MODE` e `PLANNER_PROVIDER` nos segredos do projeto.

Na AWS, o broker cria a VM privada, executa os testes fixos por SSM, publica a entrega após sucesso e remove a stack ao cancelar, expirar ou falhar. Preserve o perfil, o prazo e a regra inicial de uma VM ativa por pessoa. Use a cota de seis interpretações e até três criações por pessoa por dia UTC no piloto. O Base44 acompanha o estado do broker.

Azure Resource Manager e Google Cloud Compute Engine entram como inventário. Os módulos Terraform do pacote podem ser executados em esteira separada. Só apresente a criação automática pelo portal nessas nuvens depois de implantar workers próprios, rede, identidade, smoke tests, expiração e remoção confirmada. Em **Administração → Integrações externas**, liste os conectores, indique configuração pendente e permita consultas de metadados. Use `integrationsAdmin`, `INTEGRATIONS_GATEWAY_URL` e `INTEGRATIONS_GATEWAY_TOKEN`. As rotas do gateway são `GET /v1/connectors`, `POST /v1/inspect` e `POST /v1/ai/generate`. Os apps só enviam chamadas ao gateway pelo servidor. O MCP local e remoto expõe catálogo, consultas delimitadas e geração de texto habilitada pelo operador.

Inclua os conectores já fornecidos de GitHub Actions, GitLab CI, Azure DevOps, Jenkins, Argo CD, Kubernetes, HCP Terraform, Prometheus, Grafana, Datadog, Sentry, PagerDuty e New Relic. O gateway também contempla OpenAI, Anthropic, Gemini, Vertex, Azure OpenAI, Bedrock, MiniMax, Mistral, xAI, DeepSeek, OpenRouter e CerebroBrasil. Mostre disponibilidade real apenas após a configuração e a validação de cada integração. A função receptora `vimakaChat` do CerebroBrasil é instalada no aplicativo do CerebroBrasil e requer seu endpoint e credencial próprios. Preserve os pipelines GitHub e GitLab de validação. Qualquer publicação, sincronização remota ou deploy exige acesso confirmado ao destino.

Habilite os agentes consultivos `environment_architect` com a skill `lab-catalog` e `environment_handoff` com a skill `lab-handoff`. O manifesto registra a composição por pedido. O planejador usa um modelo aprovado e o laboratório Linux pode executar um modelo local pré-existente. A execução usa perfis fixos. O texto do modelo não concede permissões, não vira comando e não controla credenciais, URLs, redes ou contas.

### Compliance que deve orientar a construção

- **Identidade e isolamento.** Aplique autorização no servidor para cada leitura, gravação e encerramento. Um solicitante só vê os próprios pedidos. A visão global é exclusiva de administradores. Valide no ambiente real que a identidade do solicitante acessa apenas a própria VM. Use contas de serviço por finalidade com acesso mínimo.
- **Credenciais.** Armazene tokens em segredos do servidor e chaves de provedores no gateway. Use TLS e credenciais distintas para REST, MCP remoto e métricas. Exclua credenciais do prompt, do navegador, dos logs, dos relatórios, do manifesto e do Git. Oriente o usuário a utilizar dados de teste sintéticos.
- **IA e escopo.** Trate o prompt, a resposta do modelo e metadados externos como entrada não confiável. Use schema e listas permitidas para SO, perfil, modelo e duração. Restrinja o envio de prompts ao provedor corporativo habilitado. Se o provedor, a finalidade ou o destino não estiverem aprovados, mantenha formulário manual e inferência externa desativada. Evite armazenar o texto do prompt e da saída do modelo no histórico do aplicativo. Registre a decisão validada e o evento da esteira.
- **Rede e expiração.** Use VM sem IP público e sem portas de administração expostas. Use a identidade federada e as imagens aprovadas. A validade da VM é independente da retenção do histórico e dos logs. Mostre “Encerrado” apenas após confirmação de remoção. Trate falha de exclusão como pendência operacional e permita reconciliação. Nunca reutilize o TTL de VM como prazo jurídico de retenção.
- **Auditoria e privacidade.** Use eventos com identificador, etapa e horário. Evite segredos, dados pessoais excedentes e conteúdo integral de prompts. Condicione a liberação do piloto real à política de retenção e descarte, à validação do acesso, à revisão dos provedores de IA e ao fluxo de incidentes da organização. Não declare certificação ou conformidade legal automática.
- **Demonstração e estado real.** Identifique claramente testes simulados. Em caso de falta de credencial, projeto, AMI, autorização, teste ou conexão real, mostre o estado pendente com a dependência específica. A geração do portal não equivale à ativação de integrações.

### Aceite mínimo e entrega

Implemente e verifique, no ambiente disponível, um fluxo Ubuntu/Python com Ollama e um fluxo Windows/.NET, pedido ambíguo, saída de IA inválida, reenvio do mesmo UUID, tentativa de acesso cruzado, bloqueio administrativo, falha de smoke test, cancelamento e expiração. Verifique o download de Markdown e JSON. Classifique os resultados como **validado em demonstração**, **validado em sandbox real** ou **pendente**, com evidência. Retorne uma tabela curta com o que foi concluído, o que depende de configuração real e os arquivos ou funções alterados.
