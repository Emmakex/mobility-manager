import {startDemoUi} from "../src/ui/demo-http.ts";
const server=await startDemoUi(4173);
console.log("Mobility Manager — demostración local: http://127.0.0.1:4173");
process.once("SIGINT",()=>server.close());
process.once("SIGTERM",()=>server.close());
