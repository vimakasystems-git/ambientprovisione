# AmbientProvisione · Vimaka Ambientes de Desenvolvimento

[Aplicativo Base44](https://ambientprovisione.base44.app) · [Repositório](https://github.com/vimakasystems-git/ambientprovisione)

Versão 0.2.1 · Segurança e operação do piloto

MVP de autoprovisionamento para desenvolvedores e arquitetos. O solicitante descreve uma POC, pode autorizar a execução diretamente no pedido ou revisar os campos sugeridos antes de confirmar. A esteira cria uma VM privada, valida as ferramentas, entrega acesso com a identidade corporativa do solicitante e remove o ambiente ao fim do prazo.

## Testar agora, sem conta

Extraia o ZIP. Abra um terminal na pasta extraída e execute:

```bash
python3 -m http.server 8080 --bind 127.0.0.1
```

No Windows, também pode usar `py -m http.server 8080 --bind 127.0.0.1`. Abra [http://127.0.0.1:8080](http://127.0.0.1:8080). Escolha um exemplo, interprete o pedido, confirme e acompanhe o painel. Em aproximadamente seis segundos de demonstração, o ambiente ficará disponível para baixar a entrega e o manifesto. Use **Encerrar** para testar o encerramento. O navegador armazena o histórico de demonstração localmente. Nenhuma chamada é enviada ao Base44, ao modelo ou à AWS.

## Catálogo do MVP

| Perfil | Ferramentas verificadas | LLM no laboratório |
|---|---|---|
| Ubuntu · Python | Git, Python 3 | Ollama e Qwen2.5 1.5B opcionais |
| Ubuntu · Node.js | Git, Node.js, npm | Ollama e Qwen2.5 1.5B opcionais |
| Windows Server · .NET | Git, .NET SDK | — |
| Windows Server · Python | Git, Python 3 | — |

Validade de 2, 4, 8 ou 24 horas a partir do pedido. O acesso é por terminal pelo AWS Systems Manager Session Manager. O solicitante administra sua VM de POC mediante o permissionamento local da imagem e a identidade federada AWS. Cada entrega inclui responsável, validade, região, instância, instruções de acesso e manifesto dos agentes, skills, esteira e modelo selecionado. O painel de administradores do Base44 mostra a solicitação mais recente de cada proprietário.

## Código e operação

| Caminho | Conteúdo |
|---|---|
| `index.html` e `src/` | Portal, formulários e demonstração |
| `base44/functions/environment/` | Autenticação, validação, interpretação estruturada e integração com o provisionador |
| `base44/agents/` e `base44/agent-skills/` | Agentes consultivos implantáveis e suas instruções |
| `aws/template.json` | Infraestrutura AWS SAM para API, permissões, registro de pedidos e esteira |
| `aws/broker/` | Orquestração, VM por solicitação, validação por SSM e encerramento |
| `aws/session-access.example.json` | Política de acesso federado às VMs do próprio usuário |
| `docs/IMPLANTACAO.md` | Configuração da AWS e do Base44, publicação e roteiro de aceite |
| `docs/ARQUITETURA-E-CREDITOS.md` | Decisões do MVP, fases e orçamento de desenvolvimento |
| `integrations/` | Gateway REST e MCP, especificação OpenAPI, conectores, Terraform e métricas |
| `docs/INTEGRACOES-MCP-API.md` | Configuração do gateway, provedores, MCP e CerebroBrasil |
| `tests/` | Testes locais de catálogo, demonstração e orquestração |
| `docs/AUDITORIA-E-OPERACAO.md` | Controles revisados, operação e evidências para o piloto |
| `PROMPT-BASE44.md` | Prompt mestre para colar no Builder com requisitos de compliance |
| `docs/compliance/CONTROLES-E-ACEITE.md` | Matriz de controles, evidências e critérios de liberação do piloto |

```bash
npm ci
npm run build
npm test
python3 -m unittest discover -s tests -p 'test_*.py'
```

Node.js 20.19+ e Python 3.12 são as referências para desenvolvimento. O deploy exige uma conta Base44 com funções de backend e uma conta AWS preparada. Veja `docs/IMPLANTACAO.md` para o passo a passo. A criação real de VMs, o SSO e a ativação do InvokeLLM precisam do aceite nas contas de destino.

O gateway da versão 0.2 integra 27 serviços e provedores. Para instalar suas dependências e rodar os testes REST e MCP, use `npm --prefix integrations ci` e `npm --prefix integrations test`. Consulte `docs/INTEGRACOES-MCP-API.md` para configurar os conectores e validar os exemplos Terraform de Azure e Google Cloud.
