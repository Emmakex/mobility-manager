import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createSyntheticServer } from "./server.ts";
// Local development only: no HTTP listener, no credentials and no live writes.
const server = createSyntheticServer();
await server.connect(new StdioServerTransport());
