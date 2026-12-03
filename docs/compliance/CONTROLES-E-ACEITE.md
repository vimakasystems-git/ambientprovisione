# Compliance do piloto · Vimaka Ambientes de Desenvolvimento

Este documento é a matriz de evidências e critérios de liberação do piloto. O prompt mestre já contém os requisitos operacionais para o Builder. As referências de LGPD orientam a avaliação da organização quanto a finalidade, necessidade, segurança, prevenção e prestação de contas.

## Dados, fluxo e retenção

| Dado | Finalidade | Local e tratamento atual | Critério antes do piloto real |
|---|---|---|---|
| Identidade do solicitante | Autorização e administração da VM | O Base44 autentica. O broker usa o e-mail no ledger e em tags AWS para vincular a VM à identidade. | Confirmar finalidade, base legal, acesso e necessidade da tag com o responsável de privacidade. Avaliar identificador opaco federado antes de ampliar o público. |
| Prompt e resposta da IA | Interpretar o pedido e propor perfil | A aplicação envia o prompt ao planejador escolhido. O ledger AWS guarda o plano validado e os eventos, sem prompt bruto. A política de retenção do fornecedor é independente. | Aprovar provedor, região, transferência e condições de uso; orientar dados sintéticos. A triagem do portal bloqueia padrões comuns de credencial antes da chamada. Validar política de conteúdo sensível, retenção do fornecedor e uso de dados sintéticos. |
| Pedido, validade e histórico | Acompanhar esteira, auditar e tratar falhas | DynamoDB guarda até 30 solicitações por proprietário. O reconciliador elimina pedidos encerrados após `HistoryDays`, com 30 dias por padrão. O UUID e o horário de criação podem permanecer por até 30 dias para bloquear duplicação. Logs têm retenção padrão de 30 dias e o ledger tem recuperação pontual de sete dias. | Definir prazo, descarte e procedimento de exportação ou exclusão. Validar retenção de logs, backups e estado antes de habilitar uso real. |
| Tokens, senhas e chaves | Autenticar funções e operar o ambiente | Segredos no Base44, gateway ou AWS. A senha administrativa do Azure Windows pode persistir no estado Terraform. | Usar cofres e rotação. Para Terraform, exigir backend remoto com criptografia, controle de acesso, auditoria e política de retenção do estado. |
| Metadados DevOps e observabilidade | Acompanhamento administrativo | Gateway consulta o escopo configurado e devolve campos selecionados. O MCP pode expor esses metadados aos clientes autorizados. | Validar sensibilidade dos nomes, projetos e alertas. Aprovar clientes MCP, limitar acesso de rede e usar credenciais dedicadas. |
| Artefatos e volumes da VM | Handoff e trabalho temporário | Markdown e JSON dão acesso e instruções. O ciclo AWS remove a stack após expiração ou encerramento. Os módulos Azure/GCP têm tags de validade e dependem de limpeza externa. | Confirmar exclusão de instâncias e volumes em sandbox. Definir armazenamento aprovado para resultados que precisam ser preservados. |

## Matriz de controles

| ID | Controle | Situação no pacote | Evidência para aprovação |
|---|---|---|---|
| AC-01 | Portal privado, autenticação e escopo por proprietário | Implementado no código; identidades reais dependem de configuração | Testar dois solicitantes e um administrador. A não lista, encerra nem acessa B. |
| AC-02 | Acesso local à VM e menor privilégio | Configuração AWS IAM Identity Center/SSM e exemplo de política | Validar sessão proprietária e negação cruzada para Linux e Windows. |
| SEG-01 | Segredos fora de logs, frontend e manifesto | Controles de fluxo implementados; rotação é operacional | Inspecionar tráfego do navegador, logs e downloads. Registrar rotação e revogação no sandbox. |
| SEG-02 | Rede privada, sem portas de administração abertas | Template AWS e módulos Terraform sem IP público. O acesso depende da rede configurada. | Verificar rotas, regras de entrada/saída e ausência de IP público na conta real. |
| IA-01 | Validação do plano, catálogo e provedores configurados | Validação e triagem de padrões de credencial implementadas no portal. Classificação completa de dados pessoais e governança de fornecedores dependem de política e validação. | Exercitar JSON fora do schema, requisitos fora do catálogo e provedor indisponível. Registrar a aprovação do provedor externo. |
| IA-02 | Controle de custo por autorização, cota e escopo | Autorização explícita, limites por usuário no broker e limite por processo no gateway | Testar duplicidade, excesso de cota e monitoramento de consumo nas contas usadas. |
| CIC-01 | Idempotência, smoke test e remoção | Implementado para a esteira AWS. Azure e Google Cloud têm inventário e infraestrutura preparada. | Testar falha de validação, encerramento, expiração e remoção comprovada, com ID da stack e horário. |
| AUD-01 | Eventos com etapas e horários e trilha de evidência | Histórico operacional com prazo configurável, métricas e alarmes de falha, ausência e atraso do reconciliador. Prazos de longo prazo e envio de notificações dependem da conta. | Registrar as fontes de auditoria, duração, exclusão e perfis de acesso. |
| LGPD-01 | Finalidade, base, minimização, fornecedor e transferências | Referência de desenho. Avaliação da organização pendente. | Documentar inventário, base legal aplicável, responsabilidades contratuais, região, retenção, direitos do titular e tratamento de incidentes. |
| CI-01 | Validação rastreável no GitHub e GitLab | Workflows incluídos, sem deploy automático e sem credenciais de nuvem nos testes. | Registrar URL do pipeline, commit, data e resultado. Rodar `terraform validate` no runner antes de aplicar. |

Para cada execução de aceite, preencha **ID do controle, versão ou commit, conta ou modo de teste, data, operador, resultado, evidência sanitizada e ação pendente**. Marque separadamente demonstração, mocks, sandbox real e produção. O aceite operacional não constitui certificação.

## Bloqueios de liberação

Mantenha a demonstração quando faltarem ambiente sandbox autorizado, isolamento entre solicitantes, imagem aprovada, confirmação de remoção, responsável por incidentes ou política de dados. O acesso de teste da AWS exige configuração prévia de rede, imagens e federação. A inferência externa fica condicionada à aprovação do provedor. Azure e Google Cloud ficam no inventário até a esteira correspondente ser validada. Em caso de perda de credencial ou suspeita de acesso indevido, restrinja o acesso, preserve evidências relevantes e encaminhe ao procedimento de incidentes da organização para avaliação das medidas e comunicações aplicáveis.

Referências: [Lei Geral de Proteção de Dados Pessoais](https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm) e [Comunicação de incidentes de segurança à ANPD](https://www.gov.br/anpd/pt-br/assuntos/incidente-de-seguranca).
