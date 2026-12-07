import test from "node:test";
import assert from "node:assert/strict";
import { synthesizeChip } from "../src/logic-synth";
import { getTttPriorityChip } from "../src/ttt";
import { HeadlessCircuit } from "../src/engine";

test("logic synth: 1-bit full adder verified 8/8 in <ccm> AND flat DIP schematic", async () => {
    const fa = await synthesizeChip({
        name: "FA74_1BIT",
        inputs: ["A", "B", "CIN"],
        expressions: {
            SUM: "A ^ B ^ CIN",
            COUT: "(A & B) | (CIN & (A ^ B))",
        },
        verify: true,
        includeFlatSchematic: true,
    });
    assert.equal(fa.verification.verified, true);
    assert.equal(fa.verification.passedVectors, 8);
    assert.ok(fa.stats.chips74HC00 >= 2);

    assert.ok(fa.flatSchematicXml);
    const fc = await HeadlessCircuit.load(fa.flatSchematicXml!);
    fc.analyze({ reset: true });
    for (let r = 0; r < 8; r++) {
        const a = (r >> 2) & 1, b = (r >> 1) & 1, cin = r & 1;
        fc.setInput("A", a); fc.setInput("B", b); fc.setInput("CIN", cin);
        fc.analyze({ reset: false });
        const sim = fc.simulate({ reset: false, duration: 2e-4, samples: 1, probes: ["SUM", "COUT"] });
        const v = sim.samples.at(-1)!.values;
        assert.equal(v.SUM > 2.5 ? 1 : 0, a ^ b ^ cin, `SUM ${a}${b}${cin}`);
        assert.equal(v.COUT > 2.5 ? 1 : 0, (a + b + cin) >= 2 ? 1 : 0, `COUT ${a}${b}${cin}`);
    }
});

test("logic synth: truth table with don't-cares minimizes via Petrick exact cover", async () => {
    const r = await synthesizeChip({
        name: "DC_TEST",
        inputs: ["A", "B", "C"],
        truthTable: [
            { in: "000", out: { Y: 0 } },
            { in: "001", out: { Y: 1 } },
            { in: "010", out: { Y: 0 } },
            { in: "011", out: { Y: 1 } },
            { in: "100", out: { Y: 0 } },
            { in: "101", out: { Y: 1 } },
            { in: "110", out: { Y: "-" } },
            { in: "111", out: { Y: "-" } },
        ],
        verify: true,
        includeFlatSchematic: false,
    });
    assert.equal(r.verification.verified, true);
    assert.equal(r.verification.passedVectors, 8);
    assert.match(r.minimizedSOP.Y, /^C$/);
});

test("logic synth: TTT_Priority9 one-hot fixed priority verified on all 512 vectors", async () => {
    const prio = await getTttPriorityChip();
    assert.equal(prio.verification?.verified, true);
    assert.equal(prio.verification?.totalVectors, 512);
    assert.equal(prio.verification?.passedVectors, 512);
});
