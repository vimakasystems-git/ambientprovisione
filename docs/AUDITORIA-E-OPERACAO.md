# Auditoria e operação do AmbientProvisione

A revisão de 3 de dezembro de 2026 abrangeu o portal, as funções Base44, os contratos REST e MCP, o broker AWS, a infraestrutura, o armazenamento e o CI. Os testes locais usam simulação dos serviços externos. O aceite de produção depende da operação com identidades, rede, serviços e métricas das contas de destino.

| Área | O que foi verificado ou incorporado | Evidência operacional pendente |
|---|---|---|
| Login, autorização e isolamento | Portal privado, papel administrativo, proprietário obtido da sessão e escopo aplicado no broker; remover o usuário da lista AWS agenda a limpeza | Validar com dois usuários Base44 e dois perfis do IAM Identity Center, inclusive após revogar o acesso. Evitar reutilizar e-mails antes do descarte do histórico e avaliar identidade imutável antes de ampliar o piloto |
| Solicitação, autorização e custo | Catálogo validado no servidor, limite de interpretações e criações, deduplicação por UUID e modo `IntakeMode` | Confirmar quotas EC2, orçamento e alertas na conta; validar pausa e retomada |
| Reenvio e concorrência | UUID reaproveitado na aba para reenvio do mesmo plano; escrita condicional e identificadores recentes conservados após retirada do detalhe | Testar perda de conexão durante uma criação real e reenvio simultâneo |
| Provisionamento com rede privada | Imagens autorizadas pelo operador, VMs privadas, acesso por SSM, smoke tests e entrega condicionada à validação | Validar AMIs Windows/Linux, criptografia dos discos, rede, privilégios locais e SSOs reais |
| Vencimento e remoção | O portal deixa de emitir entrega no vencimento; remoção usa tentativas graduais e sinaliza atraso | Verificar término efetivo de sessão, instância, volumes e custos residuais no sandbox |
| Continuidade da esteira | Logs com prazo definido; alarmes de atraso, erro e falta de invocações | Vincular SNS, testar recebimento e executar um ensaio de pausa do reconciliador |
| Proteção de dados e IA | Limite de corpo por bytes, validação por schema e bloqueio no planejador de padrões comuns de credencial | Revisar retenção do modelo, dados pessoais, transferência, contratos e controles de uso do gateway REST/MCP |
| Backup e descarte | Histórico com prazo configurável, limite de 30 entradas, cópia recuperável do ledger por sete dias, logs novos com 30 dias | Testar recuperação em tabela separada e conciliar tags/stack antes de reconectar um broker restaurado |
| Integrações REST/MCP | Escopos definidos no servidor, credenciais distintas e testes com respostas simuladas | Validar chaves, identidade e acesso de cada fornecedor; homologar CerebroBrasil com a função receptora real |
| Azure e Google Cloud | Inventário e módulos Terraform privados | Implementar e aceitar workers, handoff por identidade e descarte automático antes de habilitar provisionamento pelo portal |
| Entrega e operação | Instruções de uso, manifesto, histórico de eventos e avisos de remoção atrasada | Validar com solicitantes e operador de plantão; definir canal, responsável e SLAs internos |
| Dependências e repositório | Checagens de vulnerabilidades em dependências de produção e validação dos templates AWS no CI, além de testes e Terraform | Ativar regras de revisão da branch conforme política do time e obter CI do GitLab no projeto de destino |
| Resiliência e acessibilidade | Formulários rotulados, foco no teclado e testes de navegação básica | Testar leitor de tela, carga representativa, falhas de rede e indisponibilidade da conta cloud; definir SLO antes de escalar |

## Procedimentos de plantão

- **Conter novas alocações.** Atualize a stack do broker com `IntakeMode=paused`. Novos pedidos e interpretações ficam pausados. Reenvios de registros existentes, cancelamentos e o reconciliador continuam operando. Para revogar um usuário do piloto, retire-o de `AllowedOwners` e revogue o permission set correspondente no IAM Identity Center. A lista vazia bloqueia todos os solicitantes e agenda limpeza de seus pedidos ativos.
- **Ambiente vencido ou remoção atrasada.** Identifique a solicitação e a stack correspondente. Use os eventos do CloudFormation e os logs do worker para corrigir a causa. O portal oculta a entrega no vencimento. Sessões AWS já abertas e recursos residuais exigem que a remoção na AWS seja concluída. O aviso dispara quando a limpeza fica a partir de dez minutos em andamento. A esteira continua tentando, com intervalo de até 30 minutos.
- **Reconciliador sem atividade.** Verifique as invocações e falhas da Lambda, regra EventBridge, concorrência reservada e acesso ao ledger. Preserve o reconciliador durante a investigação. Confira o tópico SNS e as assinaturas de operadores, se configurados.
- **Restaurar o ledger.** Restaure em uma tabela separada. Compare stacks e VMs do ambiente com o ponto restaurado, trate divergências e reative a entrada só após validar o acesso e a remoção. A retenção do histórico não altera o prazo de backups, logs legados e políticas dos fornecedores.
- **Upgrade.** Valide o SAM em sandbox e atualize broker e worker da mesma stack. Só depois publique o frontend e as funções do Base44. Confirme que o token do provisionador tem pelo menos 32 caracteres e configure o tópico de alarmes. Os log groups novos passam a ter retenção de 30 dias. Aplique à parte a política de retenção aos log groups criados pela versão anterior.

Referências: [OWASP API Security](https://owasp.org/API-Security/), [CloudWatch Alarm](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-resource-cloudwatch-alarm.html) e [Recuperação do DynamoDB](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-properties-dynamodb-table-pointintimerecoveryspecification.html).
