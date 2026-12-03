# Arquitetura, escopo e créditos

## Fluxo por solicitação

```mermaid
flowchart TD
  U["Solicitante autenticado"] --> P["Pedido em linguagem natural"]
  P --> I["InvokeLLM com saída estruturada"]
  I --> V{"Perfil válido no catálogo"}
  V -->|Sim| F["Formulário ou autorização no pedido"]
  V -->|Dúvida| P
  V -->|Fora do catálogo| M["Orientar o solicitante"]
  U --> F
  F --> D["Registro com chave idempotente"]
  D --> A["VM privada na AWS"]
  A --> S{"Smoke test via SSM"}
  S -->|Aprovado| E["Entrega e acesso ao solicitante"]
  S -->|Falha| R["Remover recursos"]
  E -->|TTL ou encerramento| R
```

A função Base44 deriva o proprietário da sessão e envia um pedido HTTPS autenticado ao provisionador. O catálogo é aplicado no gateway e novamente na AWS. A saída do modelo é dado de entrada para o formulário. A configuração executável vem dos perfis autorizados, com imagens e rede cadastradas pelo operador.

O DynamoDB registra o pedido e a revisão em uma escrita condicional. A esteira usa um nome estável da stack por solicitação e reconcilia estados a cada minuto. O histórico tem até 30 solicitações por proprietário e descarta registros encerrados após o prazo configurado em `HistoryDays` (30 dias por padrão). O broker conserva UUID e horário de criação por até 30 dias para bloquear o reprocessamento de pedidos já retirados do histórico. Um encerramento em andamento ocupa a vaga daquele solicitante até a confirmação da remoção. A operação está dimensionada para até 20 usuários cadastrados, uma VM em ciclo ativo e até três criações por usuário por dia UTC. A janela de provisionamento é de até 20 minutos antes de iniciar a limpeza. O tempo efetivo de remoção depende da AWS e do reconciliador.

## IA, agentes e integrações

A interpretação do pedido usa uma chamada ao InvokeLLM com JSON Schema quando `PLANNER_MODE=llm`. A opção de provisionamento automático permite que o solicitante autorize a alocação no próprio pedido. Planos confirmados pela IA e válidos seguem sem uma segunda confirmação. No modo por regras, o piloto real mantém a revisão antes de alocar. A entrega e o encerramento são automáticos após a configuração inicial. O formulário manual continua disponível se a IA falhar ou se a cota diária de seis interpretações por usuário for atingida.

Os dois agentes Base44 com skills são assistentes consultivos do aplicativo. Em cada entrega o sistema gera um manifesto com a composição apropriada ao pedido. A esteira utiliza serviços AWS e scripts de verificação fixos. O MVP não treina modelos nem cria agentes nativos adicionais a cada pedido. Para POCs de IA em Linux, a VM pode ter um Qwen2.5 1.5B funcional por Ollama, com inferência local e smoke test. Nesse MVP, a AMI Linux padrão já inclui esse runtime e seus pesos. Selecionar “Sem modelo local” desativa o serviço Ollama na VM antes da entrega. A imagem continua contendo o runtime e os pesos pré-carregados.

A esteira principal integra Base44 Auth, Base44 InvokeLLM, API Gateway, Lambda, DynamoDB, CloudFormation, EC2, Secrets Manager, EventBridge e AWS Systems Manager. Git vem instalado nas imagens. A extensão 0.2 acrescenta um gateway REST e MCP com inventário Azure/Google Cloud, DevOps, observabilidade e inferência externa. Consulte o guia de integrações para a lista e trate a automação completa de outro provedor como uma etapa própria.

## Plano abaixo de 400 créditos de desenvolvimento

O código é publicado pelo CLI a partir deste pacote. A rota principal usa **zero mensagens do chat Builder**. A tabela define limites internos para a eventual necessidade de alterações pelo editor. Consumo real do Base44 deve ser acompanhado no medidor do workspace. Os limites são tetos planejados, não estimativas da cobrança por prompt.

| Etapa | Teto de créditos de mensagem |
|---|---:|
| Rodar demonstração, testes e build locais | 0 |
| Vincular, configurar e publicar pelo CLI, sem prompts de construção | 0 orçamento de mensagens |
| Ajustes pontuais pelo editor, se necessários | 40 |
| Correções descobertas no aceite Windows e Linux | 80 |
| Reserva para ajustes de implantação e regressões | 80 |
| **Teto total planejado** | **200** |

Registre o saldo antes do primeiro uso do editor. Compare o consumo após cada ajuste e, se atingir 160 créditos de desenvolvimento, passe as correções restantes para código local com publicação por CLI. Use o plano Builder ou superior conforme os recursos disponíveis no workspace. O plano Builder publicado pela Base44 oferece 250 créditos de mensagem por mês. A disponibilidade remanescente depende do uso daquele workspace.

Chamadas a InvokeLLM e interação com agentes no aplicativo pertencem ao consumo de operação. O custo de AWS, inclusive VMs, Windows Server, armazenamento e rede, é separado. Para medir o piloto, comece com duas contas, uma VM Linux e uma Windows e quatro interpretações, e compare o medidor Base44 antes e depois. Use AWS Budgets na conta dedicada de sandbox se a organização já tiver um teto financeiro.

Referências: [Preços Base44](https://base44.com/pt/pricing), [CLI e deploy](https://docs.base44.com/developers/references/cli/commands/deploy), [Agent Skills](https://docs.base44.com/developers/backend/resources/agents/agent-skills), [Qwen2.5 1.5B](https://ollama.com/library/qwen2.5:1.5b).
