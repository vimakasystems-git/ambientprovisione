import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { buildMcp } from './mcp-server.js';
import { createGateway } from './gateway.js';

await buildMcp(createGateway()).connect(new StdioServerTransport());
