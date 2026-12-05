import {StdioServerTransport} from "@modelcontextprotocol/sdk/server/stdio.js";
import {createReaderServer} from "./server.ts";
import {privateSheetsReader} from "../crm/private-config.ts";
// No HTTP exposure. Use a dedicated viewer identity and readonly token; see docs.
try {await createReaderServer(privateSheetsReader()).connect(new StdioServerTransport());}
catch {console.error("Private CRM configuration or startup failed");process.exitCode=1;}
