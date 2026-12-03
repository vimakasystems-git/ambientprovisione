# Implantação e aceite do piloto

Faça a primeira implantação em uma conta AWS de sandbox, com dois usuários convidados. Utilize a mesma região para as VMs, as AMIs e a infraestrutura AWS. Abaixo estão a configuração inicial e os casos de aceite que antecedem a liberação para o time.

## 1. Preparar AWS e identidades

1. Separe uma VPC e uma sub-rede privada. Garanta DNS, IPv4 e HTTPS de saída para Systems Manager. Para uma sub-rede sem NAT, crie os endpoints necessários de SSM/SSM Messages conforme a região e habilite DNS privado. Autorize 443 no grupo dos endpoints a partir da rede ou do grupo da VM. O template cria um grupo de segurança de VM sem portas de entrada. Confirme que a rede e a política de egress atendem à política do sandbox.
2. Cadastre duas AMIs x86-64 aprovadas, com raiz EBS criptografada e **DeleteOnTermination** em todos os volumes usados no laboratório. AWS SAM recebe os IDs das suas AMIs. Use Ubuntu LTS com SSM Agent, Git, Python 3, Node.js, npm, curl e Ollama. Configure o Ollama com API em loopback e baixe `qwen2.5:1.5b` no contexto do serviço antes de publicar a imagem. Use Windows Server com SSM Agent, Git, Python 3 e .NET SDK no PATH de máquina. Valide as ferramentas sob a conta do agente SSM, e generalize a imagem no processo de criação de AMI.
3. Configure o Session Manager e o documento padrão `SSM-SessionManagerRunShell` na região. Inclua a função de acesso conforme `aws/session-access.example.json`, substituindo `REGION` e `ACCOUNT_ID` pelos valores reais, e use isso como política inline de um permission set dedicado no IAM Identity Center. Configure o atributo ABAC `VimakaOwner` com o e-mail verificado e em minúsculas, igual ao convite Base44. Selecione um atributo da fonte de identidade que retorne exatamente o e-mail aprovado. Para usuários comuns, padronize o AWS CLI com perfil SSO e Session Manager plugin.
4. Confira que uma sessão do proprietário tem privilégios locais adequados para administrar a própria VM. No Linux, teste a regra sudo do usuário de sessão. No Windows, confira a associação local ao grupo de Administradores. Esses direitos de VM são definidos na imagem e no Session Manager. O perfil AWS do solicitante tem acesso à sessão correspondente e não precisa administrar a conta AWS.
5. Crie um segredo no AWS Secrets Manager com um token aleatório de alta entropia de pelo menos 32 caracteres em **SecretString de texto puro**, sem objeto JSON. Anote o ARN e reserve uma cópia do valor para a configuração no Base44. Se usar uma chave KMS do cliente, conceda o decrypt apropriado à função de API.
6. Em um terminal autenticado com AWS CLI e AWS SAM CLI, a partir da raiz do pacote, execute:

```bash
sam validate --lint --template-file aws/template.json
sam build --template-file aws/template.json
sam deploy --guided
```

Informe `SharedSecret` (ARN), `AllowedOwners` (e-mails em minúsculas separados por vírgula, até 20), `Vpc`, `Subnet`, `LinuxAmi` e `WindowsAmi`. Use os tipos de instância padrão no primeiro teste. `IntakeMode` pode ser `open` ou `paused`; `HistoryDays` vai de 7 a 365; `AlarmTopicArn` é opcional para enviar alarmes a um tópico SNS operacional. A implantação cria funções e roles IAM. A rota HTTPS é acessível à função Base44 sem credencial AWS de cliente. A própria função de API exige o token compartilhado e aplica a lista de usuários. Copie a saída `BrokerUrl` com o caminho `/jobs`.

## 2. Publicar o portal Base44

Com uma conta Base44 que tenha funções de backend habilitadas, execute na raiz do projeto:

```bash
npm ci
npx base44 login
npx base44 whoami
npx base44 link --create --name vimaka-dev-environments
npx base44 deploy --build
```

Use um aplicativo novo dedicado ao piloto. O deploy sincroniza os agentes e skills encontrados no diretório, inclusive com possíveis remoções em um aplicativo existente. O projeto define visibilidade privada. Confira a visibilidade no painel e convide os dois usuários com os mesmos endereços usados na AWS.

No painel de segredos do Base44, cadastre:

| Nome | Valor |
|---|---|
| `PROVISIONER_URL` | Saída `BrokerUrl` do SAM, incluindo `/jobs` |
| `PROVISIONER_TOKEN` | Valor integral do segredo da AWS |
| `PLANNER_MODE` | `catalog` no teste inicial e `llm` no piloto com IA |

O CLI injeta o ID Base44 no build de produção. A variável opcional `VITE_BASE44_APP_URL` permite fixar a URL da publicação para testes locais de autenticação. O token do provisionador fica exclusivamente nos segredos do servidor. Para trocar o token, atualize as duas pontas na mesma janela.

## 3. Aceitar os dois sistemas operacionais

Para a execução com duas identidades, use o [roteiro de homologação AWS e coleta de evidências](HOMOLOGACAO-AWS.md).

| Caso | Critério de aprovação |
|---|---|
| Linux com IA | Solicitar “Ubuntu com Python e Ollama por 2 horas”. O plano seleciona Python e Qwen2.5 1.5B. O Session Manager conecta, `python3 --version` responde e o modelo devolve texto. |
| Windows | Solicitar “Windows Server com Git e SDK .NET por 2 horas”. A VM fica disponível somente após o smoke test. A sessão PowerShell aceita `git --version` e `dotnet --list-sdks`. |
| Portal e entrega | O solicitante baixa Markdown e JSON, identifica sua instância e acessa com o perfil SSO. O relatório traz prazo e como salvar os resultados. |
| Isolamento | O usuário B não lista as solicitações de A, não abre a sessão da VM de A e não pode consultar a visão da administração. Confirme os testes com as sessões AWS/Base44 separadas. |
| Reenvio e orçamento | Reenviar o mesmo UUID retorna o mesmo pedido. Enviar UUID diferente com VM ativa retorna conflito. Confira que uma solicitação rejeitada não cria outra stack. |
| Fora do catálogo | Solicitar GPU/Kubernetes. A IA orienta ajustar o pedido e o backend recusa dados fora dos perfis publicados. |
| Encerramento e expiração | Encerre uma VM pelo portal e deixe a outra vencer. Confirme o estado final, a remoção da stack e o fim da instância e dos volumes descartáveis. |
| Falha controlada | Em uma janela de teste, use uma imagem preparada sem uma ferramenta do perfil. Confira que o smoke test falha, que não há entrega e que a AWS remove a stack. |

Para abrir a sessão com AWS CLI, faça primeiro `aws sso login --profile SEU_PERFIL_SSO`. Use o comando do relatório. Caso o ambiente tenha um grupo recém-convidado, faça o teste cruzado de identidade antes de liberar o acesso.

## 4. Operar e retirar de serviço

O reconciliador roda por evento agendado e registra falhas em CloudWatch Logs. Os alarmes de atraso de limpeza, erro e ausência de invocações ficam no CloudWatch, com opção de notificar um tópico SNS. Consulte os eventos da stack `vimaka-dev-*` quando o painel ficar em “Provisionando” ou “Encerrando” além do esperado. Em caso de falha de remoção, verifique IAM, proteção contra término, o status da stack e os volumes. Preserve a esteira enquanto a exclusão estiver em andamento. Em um incidente que exija remoção manual, confirme no ledger e nas tags a identidade exata do ambiente, remova apenas a stack correspondente e verifique a situação dos volumes.

Para desativar o piloto, defina `IntakeMode=paused` na stack do broker, encerre ou aguarde as VMs em andamento, confirme que nenhuma stack de solicitação permanece na conta e só então remova a stack do provisionador. O recurso DynamoDB tem política de retenção. Após o encerramento, aplique a política de retenção de dados da organização antes de remover o registro.

Referências: [Funções Base44](https://docs.base44.com/developers/backend/resources/backend-functions/overview), [Deploy Base44](https://docs.base44.com/developers/references/cli/commands/deploy), [ABAC do IAM Identity Center](https://docs.aws.amazon.com/singlesignon/latest/userguide/attributesforaccesscontrol.html), [Políticas de Session Manager](https://docs.aws.amazon.com/systems-manager/latest/userguide/getting-started-restrict-access-quickstart.html).
