import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { tools } from './gateway.js';
import { IntegrationError } from './request.js';

export function buildMcp(invoke) {
  const server = new McpServer({ name: 'vimaka-integrations', version: '0.2.0' });
  for (const [name, tool] of Object.entries(tools)) {
    server.registerTool(name, {
      title: tool.title, description: tool.description, inputSchema: tool.schema.shape,
      annotations: { readOnlyHint: name !== 'generate_text', openWorldHint: name !== 'list_integrations' },
    }, async (input) => {
      try {
        const data = await invoke(name, input);
        return { content: [{ type: 'text', text: JSON.stringify(data) }], structuredContent: data };
      } catch (error) {
        const text = error instanceof IntegrationError ? error.message : 'Falha ao consultar a integração.';
        return { isError: true, content: [{ type: 'text', text }] };
      }
    });
  }
  return server;
}
