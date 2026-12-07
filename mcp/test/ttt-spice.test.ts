import test from "node:test";
import assert from "node:assert/strict";
import { generateTttPlayable, optimalMoves, verifyTttCoreInEngine } from "../src/ttt";
import { HeadlessCircuit } from "../src/engine";

const BOARD_COUNT = process.env.TTT_FULL === "1" ? 64 : 24;

test(`TTT analog core in real SPICE: ${BOARD_COUNT}/${BOARD_COUNT} boards optimal`, { timeout: 240_000 }, async () => {
    const r = await verifyTttCoreInEngine(undefined, BOARD_COUNT);
    assert.equal(r.routingVerified, true);
    assert.equal(r.actualNodeCount, r.expectedNetCount);
    assert.equal(r.casesPassed, r.casesTotal, JSON.stringify(r.results.filter(x => !x.optimal), null, 2));
    assert.equal(r.passed, true);
    assert.ok(r.maxAbsV1V < 9.5);
    for (const row of r.results) {
        assert.equal(row.stopMessage, null);
        assert.equal(row.engineSelected.length, 1);
        assert.ok(row.measuredVfV >= 0.5 && row.measuredVfV <= 0.68);
    }
});

test("TTT full playable board: POR + double-corner trap game + AI win + LOCK + manual RESET", { timeout: 240_000 }, async () => {
    const playable = await generateTttPlayable();
    assert.equal(playable.routingVerified, true);
    assert.equal(playable.actualNodeCount, playable.expectedNetCount);
    assert.equal(playable.issues.filter((i: any) => i.severity === "error").length, 0);

    const hc = await HeadlessCircuit.load(playable.xml);
    hc.analyze({ reset: true, timeStep: 1e-5 });
    hc.listControls();

    const step = (ms: number) => {
        hc.analyze({ reset: false });
        return hc.simulate({
            duration: ms * 1e-3, samples: 1, reset: false,
            probes: [
                ...Array.from({ length: 9 }, (_, j) => `X_${j}`),
                ...Array.from({ length: 9 }, (_, j) => `O_${j}`),
                "WIN_X", "WIN_O", "FULL", "LOCK", "RESET_BAR",
                ...Array.from({ length: 9 }, (_, j) => `SEL_${j}`),
            ],
        }).samples.at(-1)!.values;
    };
    const boardOf = (v: Record<string, number>) =>
        Array.from({ length: 9 }, (_, j) => (v[`X_${j}`] > 2.5 ? 1 : v[`O_${j}`] > 2.5 ? -1 : 0));

    let v = step(8);
    assert.deepEqual(boardOf(v), Array(9).fill(0), "power-on reset must clear all cells");
    assert.ok(v.RESET_BAR > 4.5);

    hc.setInput("AI_IS_X", 0); // AI = O
    hc.setInput("AI_PULSE", 0);
    const humanPlan = [0, 8, 2, 6];
    let aiMoves = 0;
    for (const cell of humanPlan) {
        if (v.LOCK > 2.5) break;
        hc.setSwitch(`BTN_${cell}`, true); step(5);
        hc.setSwitch(`BTN_${cell}`, false); v = step(15);
        const afterHuman = boardOf(v);
        assert.equal(afterHuman[cell], 1, `human X at ${cell} did not latch`);
        const expected = optimalMoves([...afterHuman] as any, -1);
        const selBefore = Array.from({ length: 9 }, (_, j) => (v[`SEL_${j}`] > 2.5 ? j : -1)).filter(j => j >= 0);
        assert.equal(selBefore.length, 1, "SEL must be strictly one-hot");

        hc.setInput("AI_PULSE", 1); step(5);
        hc.setInput("AI_PULSE", 0); v = step(10);
        const afterAI = boardOf(v);
        const newOs = afterAI.map((c, j) => (c === -1 && afterHuman[j] === 0 ? j : -1)).filter(j => j >= 0);
        assert.equal(newOs.length, 1, "synchronous MCLK must latch exactly ONE O per AI_PULSE");
        assert.equal(newOs[0], selBefore[0]);
        assert.ok(expected.includes(newOs[0]), `AI played ${newOs[0]}, expected ${expected}`);
        aiMoves++;
    }
    assert.equal(aiMoves, 4);
    assert.equal(v.WIN_X > 2.5, false, "invincible AI must never lose");
    assert.equal(v.WIN_O > 2.5, true, "AI should win column 1-4-7 in this line");
    assert.equal(v.LOCK > 2.5, true);

    // LOCK must block further button presses
    const free = boardOf(v).indexOf(0);
    assert.ok(free >= 0);
    hc.setSwitch(`BTN_${free}`, true); step(5);
    hc.setSwitch(`BTN_${free}`, false); v = step(15);
    assert.equal(boardOf(v)[free], 0, "LOCK failed to freeze board");

    // Manual RESET clears board and LOCK
    hc.setSwitch("RST_SW", true); step(3);
    hc.setSwitch("RST_SW", false); v = step(10);
    assert.deepEqual(boardOf(v), Array(9).fill(0));
    assert.ok(v.LOCK < 2.5);
});
