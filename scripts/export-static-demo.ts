import {exportStaticDemo} from "../src/ui/static-demo.ts";
if(process.argv.length!==3||!process.argv[2])throw new Error("usage: export-static-demo.ts NEW_DIRECTORY");
const names=exportStaticDemo(process.argv[2]);
console.log("MOBILITY_STATIC_DEMO_EXPORTED",names.length);
