import { copyFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { exportTttDocs } from "../src/ttt-docs";

const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "../..");
const defaultDir = join(repoRoot, "docs/ttt");
const outDir = process.argv[2] ? resolve(process.argv[2]) : defaultDir;
const r = await exportTttDocs(outDir);
console.error(`[export-ttt-docs] Wrote ${r.files.length} files to ${r.outDir}`);

if (outDir === defaultDir) {
    const webCircuits = join(repoRoot, "ts/public/circuits");
    mkdirSync(webCircuits, { recursive: true });
    for (const [src, dst] of [
        ["ttt-playable.cir.xml", "ttt-playable.xml"],
        ["ttt-analog-core.cir.xml", "ttt-analog-core.xml"],
    ]) {
        copyFileSync(join(outDir, src), join(webCircuits, dst));
    }
    console.error(`[export-ttt-docs] Synced web Circuits menu files to ${webCircuits}`);
}

console.error(JSON.stringify({ totals: r.totals, weightsAuditPassed: r.weightsAuditPassed, playableRoutingVerified: r.playableRoutingVerified, coreRoutingVerified: r.coreRoutingVerified }, null, 2));
