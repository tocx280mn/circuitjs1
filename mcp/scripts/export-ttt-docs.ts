import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exportTttDocs } from "../src/ttt-docs";

const defaultDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../docs/ttt");
const outDir = process.argv[2] ? resolve(process.argv[2]) : defaultDir;
const r = await exportTttDocs(outDir);
console.error(`[export-ttt-docs] Wrote ${r.files.length} files to ${r.outDir}`);
console.error(JSON.stringify({ totals: r.totals, weightsAuditPassed: r.weightsAuditPassed, playableRoutingVerified: r.playableRoutingVerified, coreRoutingVerified: r.coreRoutingVerified }, null, 2));
