import { createCanvas } from "@napi-rs/canvas";
import { writeFileSync, readFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { HeadlessCircuit } from "../src/engine";
import { Graphics } from "../../ts/Graphics";
import { SubcircuitModel } from "../../ts/SubcircuitModel";
import { CircuitXMLDeserializer } from "../../ts/CircuitXMLDeserializer";
import { makeHeadlessApp } from "../../ts/scripts/headlessApp";
import { CirSim } from "../../ts/CirSim";
import { CircuitElm } from "../../ts/CircuitElm";
import { Color } from "../../ts/Color";

const OUT_DIR = process.env.TTT_RENDER_DIR ?? "/tmp";
mkdirSync(OUT_DIR, { recursive: true });
let totalErrors = 0;

function renderElms(elms: any[], name: string, x0: number, y0: number, w: number, h: number, scale = 1, title?: string) {
    const file = join(OUT_DIR, name);
    const canvas = createCanvas(Math.round(w * scale), Math.round(h * scale));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.scale(scale, scale);
    ctx.translate(-x0, -y0);
    // grid dots like CircuitJS1
    ctx.fillStyle = "#404040";
    for (let gx = Math.floor(x0 / 16) * 16; gx < x0 + w; gx += 16)
        for (let gy = Math.floor(y0 / 16) * 16; gy < y0 + h; gy += 16)
            ctx.fillRect(gx, gy, 1, 1);
    for (const ce of elms) { ce.setSelected?.(false); ce.needsHighlight = () => false; }
    const g = new Graphics(ctx as unknown as CanvasRenderingContext2D);
    let drawn = 0, errors: string[] = [];
    for (const ce of elms) {
        try { ce.draw(g); drawn++; } catch (e: any) { errors.push(`${ce.getClassName?.()}: ${e?.stack?.split("\n").slice(0,3).join(" | ")}`); }
    }
    ctx.restore();
    if (title) {
        ctx.fillStyle = "#ffff00";
        ctx.font = "bold 16px sans-serif";
        ctx.fillText(title, 10, 22);
    }
    totalErrors += errors.length;
    writeFileSync(file, canvas.toBuffer("image/png"));
    console.log(`[render] ${file}: ${drawn}/${elms.length} drawn, errors=${errors.length}`, errors.slice(0, 4));
}

await HeadlessCircuit.load("<cir/>"); // ensure all element classes & built-in models registered
const xml = readFileSync("../docs/ttt/ttt-playable.cir.xml", "utf8");

// A) Browser-path check: CircuitXMLDeserializer single pass on our serialized XML
{
    const app = makeHeadlessApp();
    app.clearCircuit = () => { app.elmList.length = 0; };
    app.getIterCount = () => 1.03;
    app.setGrid = () => {};
    app.constructElement = (CirSim as any).constructElement.bind(CirSim);
    app.ui.speedBar = { getValue: () => 117, setValue: () => {} };
    app.ui.currentBar = { getValue: () => 50, setValue: () => {} };
    app.ui.powerBar = { getValue: () => 50, setValue: () => {} };
    app.loader = { readCircuitFlags: () => {}, finishReadCircuit: () => {} };
    const des = new CircuitXMLDeserializer(app);
    des.readCircuit(xml, 0);
    const subs = app.elmList.filter((e: any) => e.getClassName?.() === "SubcircuitElm");
    const nullModels = subs.filter((s: any) => s.model == null);
    console.log(`[browser-deserializer] elms=${app.elmList.length}, subcircuits=${subs.length}, nullModelsAfterRead=${nullModels.length}`,
        nullModels.slice(0, 3).map((s: any) => s.modelName));
    if (nullModels.length > 0) totalErrors += nullModels.length;
}

// B) HeadlessCircuit visual render
const hc = await HeadlessCircuit.load(xml);
hc.app.simIsRunning = () => true;
hc.app.getBackgroundColor = () => new Color(0, 0, 0);
(CircuitElm as any).initClass(hc.app, hc.sim);
const menuFlags: Record<string, boolean> = { voltsCheckItem: true, showValuesCheckItem: true };
(hc.app as any).menus = new Proxy({}, {
    get: (_t, key: string) => ({ getState: () => menuFlags[key] ?? false }),
});
(CircuitElm as any).voltageRange = 12;
(CircuitElm as any).whiteColor = Color.white;
(CircuitElm as any).lightGrayColor = Color.lightGray;
(CircuitElm as any).selectColor = Color.cyan;
(CircuitElm as any).positiveColor = Color.green;
(CircuitElm as any).negativeColor = Color.red;
(CircuitElm as any).neutralColor = Color.gray;
(CircuitElm as any).setColorScale();
(CircuitElm as any).mouseElmRef = null;
(hc.app.mouse as any).dragElm = null;
hc.analyze({ reset: true });
hc.simulate({ duration: 0.012, samples: 1, reset: false, probes: [] });
hc.setSwitch("BTN_0", true); hc.simulate({ duration: 0.008, samples: 1, reset: false, probes: [] });
hc.setSwitch("BTN_0", false); hc.simulate({ duration: 0.015, samples: 1, reset: false, probes: [] });
hc.setSwitch("AI_MOVE", true); hc.simulate({ duration: 0.008, samples: 1, reset: false, probes: [] });
hc.setSwitch("AI_MOVE", false); hc.simulate({ duration: 0.015, samples: 1, reset: false, probes: [] });
const subs = hc.app.elmList.filter((e: any) => e.getClassName?.() === "SubcircuitElm");
console.log(`[headless] elms=${hc.app.elmList.length}, subcircuits=${subs.length}, nullModels=${subs.filter((s: any) => s.model == null).length}, stop=${hc.app.stopMessage}`);

function boundsOf(elms: any[]) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const e of elms) {
        e.setPoints?.();
        const b = e.getBoundingBox?.();
        if (b) {
            minX = Math.min(minX, b.x); minY = Math.min(minY, b.y);
            maxX = Math.max(maxX, b.x + b.width); maxY = Math.max(maxY, b.y + b.height);
        } else {
            minX = Math.min(minX, e.x ?? 0, e.x2 ?? 0); minY = Math.min(minY, e.y ?? 0, e.y2 ?? 0);
            maxX = Math.max(maxX, e.x ?? 0, e.x2 ?? 0); maxY = Math.max(maxY, e.y ?? 0, e.y2 ?? 0);
        }
        if (e.textRect) {
            minX = Math.min(minX, e.textRect.x); minY = Math.min(minY, e.textRect.y);
            maxX = Math.max(maxX, e.textRect.x + e.textRect.width); maxY = Math.max(maxY, e.textRect.y + e.textRect.height);
        }
        if (e.getClassName?.() === "TextElm" && e.text) {
            const lines = String(e.text).split("\n");
            minY = Math.min(minY, e.y - (e.size ?? 24));
            maxX = Math.max(maxX, e.x + Math.max(...lines.map((l: string) => l.length)) * (e.size ?? 24) * 0.58);
            maxY = Math.max(maxY, e.y + lines.length * (e.size ?? 24) * 1.2);
        }
    }
    return { minX: minX - 40, minY: minY - 50, w: maxX - minX + 80, h: maxY - minY + 90 };
}

{
    const b = boundsOf(hc.app.elmList);
    console.log("[top-bounds]", JSON.stringify(b));
    const sc = Math.min(1.5, 2400 / b.w, 1800 / b.h);
    renderElms(hc.app.elmList, "ttt-top-full.png", b.minX, b.minY, b.w, b.h, sc, `TOP FULL (${hc.app.elmList.length} elms, scale=${sc.toFixed(3)})`);
}
renderElms(hc.app.elmList, "ttt-top.png", 40, 40, 2400, 1440, 0.66);
renderElms(hc.app.elmList, "ttt-btn0.png", 168, 280, 440, 240, 1.8);
renderElms(hc.app.elmList, "ttt-band-l1.png", 440, 1660, 1480, 340, 0.9);
renderElms(hc.app.elmList, "ttt-band-l2.png", 440, 6160, 2200, 380, 0.68);

const seen = new Set<string>();
const uniqueSubs = subs.filter((s: any) => !seen.has(s.modelName) && seen.add(s.modelName));
console.log(`[models] rendering ${uniqueSubs.length} unique <ccm> models`);
for (const inst of uniqueSubs) {
    const name = inst.modelName;
    const inner = inst.buildDisplayElmList();
    const wCount = inner.filter((e: any) => e.getClassName() === "WireElm").length;
    console.log(`[model ${name}] display elms=${inner.length}, wires=${wCount}`);
    const b = boundsOf(inner);
    const sc = Math.min(1.0, 1500 / b.w, 1500 / b.h);
    renderElms(inner, `ttt-ccm-${name}.png`, b.minX, b.minY, b.w, b.h, sc, `INSIDE ${name} (${inner.length} elms, ${wCount} wires)`);
}

if (totalErrors > 0) {
    console.error(`[render] FAILED: ${totalErrors} draw/model errors`);
    process.exitCode = 1;
} else {
    console.log("[render] OK: all views rendered with 0 errors");
}
