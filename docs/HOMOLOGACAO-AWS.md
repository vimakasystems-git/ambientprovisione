# Homologação com VMs reais na AWS

Este roteiro valida o caminho do [AmbientProvisione](https://ambientprovisione.base44.app) ao broker AWS para duas VMs descartáveis. O verificador `scripts/aws-homologacao.py` usa somente consultas AWS CLI. A criação e o encerramento são solicitados pelo portal, e as sessões são abertas via AWS Session Manager. O aceite exige as evidências dos três caminhos.

## Preparar o sandbox

- Use a conta de sandbox, a região e a stack do broker aprovadas. Confira as AMIs, a rede privada, o acesso SSM e o orçamento do teste. Siga [Implantação e aceite do piloto](IMPLANTACAO.md) se o broker ainda não estiver disponível.
- Separe três perfis AWS CLI. O perfil de auditoria precisa de STS, leitura da stack e descrições EC2 e SSM. Os perfis A e B precisam corresponder a dois usuários distintos do IAM Identity Center, com `VimakaOwner` igual ao e-mail verificado usado por cada um no Base44. Confirme os convites e a lista `AllowedOwners`. Use a [política de acesso por proprietário](../aws/session-access.example.json) como referência.
- Instale AWS CLI v2, Session Manager plugin e Python 3. Entre nos três perfis por SSO em um terminal e abra duas sessões independentes do Base44.
- Configure a URL `/jobs` e o token do broker pelo mecanismo de segredos do Base44. Mantenha tokens, senhas, arquivos de perfil e chaves fora das evidências.

## Executar e registrar

### 1. Pré-checagem

Substitua os nomes e IDs de exemplo na raiz do repositório.

```bash
aws sso login --profile auditoria
aws sso login --profile piloto-a
aws sso login --profile piloto-b

python3 scripts/aws-homologacao.py --profile auditoria --region sa-east-1 --account 012345678901 \
  preflight --stack ambientprovisione-sandbox --profile-a piloto-a --profile-b piloto-b \
  --owner-a piloto-a@example.test --owner-b piloto-b@example.test
```

O verificador confere a conta, dois usuários distintos de IAM Identity Center, stack estável, admissão aberta, presença dos dois proprietários na lista do broker e AMIs disponíveis com disco raiz EBS. Verifique o acesso de rede e a política da sessão na conta conforme o guia de implantação.

### 2. Provisionar pelo portal

| Pessoa | Pedido | Duração | Critério |
|---|---|---|---|
| A | Ubuntu com Python e Git | 2 horas | O broker valida Git e Python, o portal chega a **Disponível** e o relatório mostra o ID da instância. |
| B | Windows Server com .NET e Git | 2 horas | O broker valida Git e .NET, o portal chega a **Disponível** e o relatório mostra o ID da instância. |

Registre o UUID de cada pedido e os horários de envio e de disponibilidade. Assim que ambas as VMs estiverem disponíveis, capture os IDs dos discos antes de encerrar qualquer pedido:

```bash
python3 scripts/aws-homologacao.py --profile auditoria --region sa-east-1 --account 012345678901 \
  capture --stack ambientprovisione-sandbox --owner-a piloto-a@example.test --owner-b piloto-b@example.test \
  --linux-request UUID_LINUX --windows-request UUID_WINDOWS --output evidencias-antes-aws.json
```

A captura correlaciona cada VM com seu UUID e sua stack, confere o proprietário e a AMI configurada. Também verifica SSM online, IMDSv2, ausência de IP público e regras de entrada, e discos EBS criptografados e marcados para exclusão. O arquivo inclui todos os IDs EBS encontrados, inclusive se alguma verificação reprovar. Guarde-o em armazenamento de evidências do time.

### 3. Acesso positivo e isolado

Faça quatro tentativas a partir das sessões dos dois usuários. Use a configuração do Session Manager aprovada para o sandbox.

| Identidade | Alvo | Resultado esperado |
|---|---|---|
| A | Linux de A | Sessão abre. Execute `uname -s`, `python3 --version` e `git --version`. |
| B | Windows de B | Sessão PowerShell abre. Execute `$PSVersionTable.PSVersion`, `dotnet --list-sdks` e `git --version`. |
| A | Windows de B | `AccessDeniedException` no AWS SSM. |
| B | Linux de A | `AccessDeniedException` no AWS SSM. |

Exemplo de sessão, sempre com o perfil da pessoa e o ID exato da VM do ensaio:

```bash
aws ssm start-session --profile piloto-a --region sa-east-1 \
  --target ID_DA_INSTANCIA --document-name SSM-SessionManagerRunShell
```

Registre o comando e seu resultado, removendo dados sensíveis. Nas sessões positivas, saia com `exit`. Para os testes cruzados, rede indisponível, instância offline ou falha do plugin não provam negação por IAM. Verifique também se cada pessoa acessa somente seu próprio pedido e entrega no Base44.

### 4. Confirmar a remoção

Encerre o pedido Linux pelo portal. Deixe a janela do pedido Windows vencer para testar a remoção automática. Aguarde o broker reconciliar. Use a mesma evidência registrada antes do encerramento:

```bash
python3 scripts/aws-homologacao.py --profile auditoria --region sa-east-1 --account 012345678901 \
  cleanup --snapshot evidencias-antes-aws.json --wait-seconds 600
```

O resultado deve indicar `passed: true`, instâncias terminadas, stacks em `DELETE_COMPLETE` e todos os EBS capturados excluídos ou inexistentes. Um erro de autorização da auditoria interrompe a verificação. Se um disco permanecer, registre o ID e investigue antes de aprovar. Em caso de falha operacional que exija encerrar o ensaio, cancele as duas VMs pelo portal e registre a expiração como pendente de confirmação.

## Evidência de aceite

Registre data UTC, commit, ID dos pedidos, IDs dos recursos, resultado das duas sessões positivas e das duas negações, tempo de provisionamento, forma de encerramento e resultado do verificador. O aceite completo depende da confirmação de **todos** os casos em sandbox.

Referências: [Session Manager no AWS CLI](https://docs.aws.amazon.com/cli/latest/reference/ssm/start-session.html), [restrições de sessão](https://docs.aws.amazon.com/systems-manager/latest/userguide/getting-started-restrict-access-quickstart.html), [atributos de acesso do IAM Identity Center](https://docs.aws.amazon.com/singlesignon/latest/userguide/attributesforaccesscontrol.html) e [comportamento dos discos EBS ao terminar uma instância](https://docs.aws.amazon.com/AWSEC2/latest/UserGuide/preserving-volumes-on-termination.html).
