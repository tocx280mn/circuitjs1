import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { HeadlessCircuit, validateCompositeModelsXml } from "../src/engine";

test("RC charging transient matches analytical 1 - exp(-t/RC)", async () => {
    const rc = `$ 1 5e-6 10 50 5 43
v 80 240 80 160 0 0 40 5 0 0 0.5
r 80 160 208 160 0 1000
c 208 160 208 240 0 0.000001 0
w 80 240 208 240 0
g 208 240 208 272 0
207 208 160 240 160 0 Vout
`;
    const hc = await HeadlessCircuit.load(rc);
    const r = hc.simulate({ duration: 0.003, samples: 4, probes: ["Vout"] });
    assert.equal(r.diagnostics.stopMessage, null);
    for (const s of r.samples) {
        const expected = 5 * (1 - Math.exp(-s.t / 0.001));
        assert.ok(Math.abs(s.values.Vout - expected) < 0.06, `t=${s.t}: got ${s.values.Vout}, expected ${expected}`);
    }
});

test("3-level nested subcircuit text dump simulates without stop message", async () => {
    const txt = readFileSync(resolve(process.cwd(), "../tests/subc-lrc-3level.txt"), "utf8");
    const hc = await HeadlessCircuit.load(txt);
    const r = hc.simulate({ duration: 0.002, samples: 3 });
    assert.equal(r.diagnostics.stopMessage, null);
    assert.equal(r.diagnostics.ok, true);
});

test("controls: setInput, setSwitch (boolean), setPot and label-based probe lookup", async () => {
    const { buildFromNetlist } = await import("../src/circuit-builder");
    const built = await buildFromNetlist({
        title: "Controls API",
        components: [
            { id: "IN1", type: "logicInput", pins: ["SW_IN"] },
            { id: "R1", type: "resistor", value: "1k", pins: ["SW_IN", "OUT_A"] },
            { id: "R2", type: "resistor", value: "1k", pins: ["OUT_A", "GND"] },
            { id: "P1", type: "rheostat", value: "10k", pins: ["+5V", "POT_NODE"], options: { position: 0.25, label: "P1" } },
            { id: "RP", type: "resistor", value: "10k", pins: ["POT_NODE", "GND"] },
            { id: "BTN", type: "pushswitch", pins: ["+5V", "PRESSED"], options: { closed: false } },
            { id: "RPD", type: "resistor", value: "10k", pins: ["PRESSED", "GND"] },
        ],
    });
    assert.equal(built.routingVerified, true);
    const hc = await HeadlessCircuit.load(built.xml);
    // Call listControls BEFORE any explicit analyze() — must auto-analyze and resolve electrical labels
    const controls = hc.listControls();
    assert.ok(controls.some(c => c.kind === "logicInput" && c.name === "SW_IN"), JSON.stringify(controls));
    assert.ok(controls.some(c => c.kind === "pot" && c.name === "P1"), JSON.stringify(controls));
    assert.ok(controls.some(c => c.kind === "pushSwitch" && c.name === "BTN"), JSON.stringify(controls));

    hc.setInput("SW_IN", 1);
    hc.setPot("P1", 0.5);
    hc.analyze({ reset: false });
    hc.simulate({ duration: 1e-4, samples: 1, reset: false, probes: ["OUT_A", "PRESSED"] });
    assert.ok(Math.abs(hc.readProbe("OUT_A") - 2.5) < 0.02, `divider OUT_A=${hc.readProbe("OUT_A")}`);
    assert.ok(Math.abs(hc.readProbe("pot:P1") - 5000) < 1e-6);
    assert.ok(hc.readProbe("PRESSED") < 0.01); // momentary starts open -> pulled to GND

    hc.setSwitch("BTN", true); // closed = pressed
    hc.analyze({ reset: false });
    hc.simulate({ duration: 1e-4, samples: 1, reset: false, probes: ["PRESSED"] });
    assert.ok(Math.abs(hc.readProbe("PRESSED") - 5) < 0.05);
    assert.throws(() => (hc as any).setSwitch("", true), /non-empty string/);
});

test("validateCompositeModelsXml accepts valid <ccm> and rejects silent-drop pitfalls", async () => {
    await validateCompositeModelsXml(`<ccm nm="OK_BUF" f="1" sx="2" sy="2">
  <ext nm="A" nd="1" ps="0" sd="2"/>
  <ext nm="Y" nd="2" ps="0" sd="3"/>
  <I x="0 0 64 0" nn="1 2" sl="0.5" hi="5"/>
</ccm>`);

    await assert.rejects(
        validateCompositeModelsXml(`<ccm nm="BAD_TAG" f="1" sx="2" sy="2"><ext nm="A" nd="1" ps="0" sd="2"/><ext nm="B" nd="2" ps="0" sd="3"/><AnalogSwitch nn="1 2 3"/></ccm>`),
        /unknown element tag <AnalogSwitch>/,
    );
    await assert.rejects(
        validateCompositeModelsXml(`<ccm nm="BAD_LN" f="1" sx="2" sy="2"><ext nm="A" nd="1" ps="0" sd="2"/><ln nn="1" te="A"/></ccm>`),
        /LabeledNodeElm.*skipped inside <ccm>/,
    );
    await assert.rejects(
        validateCompositeModelsXml(`<ccm nm="BAD_ARITY" f="1" sx="2" sy="2"><ext nm="A" nd="1" ps="0" sd="2"/><r nn="1" r="1000"/></ccm>`),
        /expects 2 nodes in nn, got 1/,
    );
    await assert.rejects(
        validateCompositeModelsXml(`<ccm nm="DUP_EXT" f="1" sx="2" sy="2"><ext nm="A" nd="1" ps="0" sd="2"/><ext nm="B" nd="1" ps="0" sd="3"/><r nn="1 0" r="1000"/></ccm>`),
        /duplicate external node nd=1/,
    );
    await assert.rejects(
        validateCompositeModelsXml(`<ccm nm="SMALL_BOX" f="1" sx="1" sy="1"><ext nm="A" nd="1" ps="3" sd="2"/><r nn="1 0" r="1000"/></ccm>`),
        /too small for pin positions/,
    );
});

test("exported XML is browser-safe: default speed bar (not headless 1e4), positive minTimeStep, and optional vw viewport", async () => {
    const { buildFromNetlist } = await import("../src/circuit-builder");
    const built = await buildFromNetlist({
        view: { scale: 0.5, x: 24, y: 16 },
        components: [
            { id: "R1", type: "resistor", value: "1k", pins: ["+5V", "MID"] },
            { id: "R2", type: "resistor", value: "1k", pins: ["MID", "GND"] },
        ],
    });
    const header = built.xml.split("\n")[0];
    const ic = Number(header.match(/\bic="([^"]+)"/)?.[1]);
    const mts = Number(header.match(/\bmts="([^"]+)"/)?.[1]);
    assert.ok(ic > 0.9 && ic < 1.2, `ic must correspond to speedBar=117, got ${ic}`);
    assert.ok(mts > 0, `minTimeStep must be > 0, got ${mts}`);
    assert.match(header, /\bvw="0\.5 24 16"/);

    const hc = await HeadlessCircuit.load(built.xml);
    // vw -> app.transform + RC_NO_CENTER is covered in ts/CircuitXMLView.test.ts (Vitest)
    hc.simulate({ duration: 1e-4, samples: 1, probes: ["MID"] });
    assert.ok(Math.abs(hc.readProbe("MID") - 2.5) < 0.02);
});
