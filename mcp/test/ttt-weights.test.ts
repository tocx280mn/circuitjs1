import test from "node:test";
import assert from "node:assert/strict";
import { loadTttWeights, verifyTttWeights, predictTtt, optimalMoves, type Board } from "../src/ttt";

test("TTT weights: exhaustive 4,520 states x 5 Vf + invincible X/O minimax DFS", () => {
    const r = verifyTttWeights();
    assert.equal(r.weightsAuditFlag, true);
    assert.equal(r.reachableDecisionStates, 4520);
    assert.equal(r.passed, true, JSON.stringify(r.byDiodeDropV));
    for (const [vf, row] of Object.entries(r.byDiodeDropV) as Array<[string, { suboptimalMoves: number }]>) {
        assert.equal(row.suboptimalMoves, 0, `Vf=${vf}`);
    }
    const dfsEntries = Object.entries(r.exhaustiveGameTree) as Array<[string, { losable: boolean; gameStatesEvaluated: number }]>;
    assert.equal(dfsEntries.length, 6);
    for (const [key, row] of dfsEntries) {
        assert.equal(row.losable, false, `${key} is losable!`);
        assert.ok(row.gameStatesEvaluated > 100);
    }
});

test("TTT KCL: layer-2 Rbal includes the 1 mS occupied-clamp conductance", () => {
    const w = loadTttWeights();
    for (const s of w.summers) {
        const isL2 = s.name.startsWith("L2_");
        if (isL2) assert.equal((s as any).occupiedClampOhms, 1000, `${s.name} missing occupiedClampOhms`);
        assert.ok(s.rbalE96Ohms === null || s.rbalE96Ohms === undefined || s.rbalE96Ohms >= 100, `${s.name} Rbal out of range`);
        assert.ok(Math.abs(s.gainErrorPct) < 1.0, `${s.name} gainErrorPct=${s.gainErrorPct}`);
    }
});

test("TTT predict: curated tactical positions match minimax across Vf=0.50..0.68", () => {
    const cases: Array<{ board: Board; ai: 1 | -1; expect?: number[] }> = [
        { board: [0, 0, 0, 0, 0, 0, 0, 0, 0], ai: 1 },
        { board: [0, 0, 0, 0, 1, 0, 0, 0, 0], ai: -1 },
        { board: [1, 0, 0, 0, 0, 0, 0, 0, 0], ai: -1, expect: [4] },
        { board: [0, 1, 0, 0, 0, 0, 0, 0, 0], ai: -1 },
        { board: [1, 1, 0, 0, -1, 0, -1, 0, 0], ai: 1, expect: [2] },
        { board: [1, 1, 0, 0, -1, 0, 0, 0, -1], ai: -1, expect: [2] },
        { board: [1, 0, 0, 0, -1, 0, 0, 0, 1], ai: -1 },
        { board: [0, 1, 0, 0, 1, 0, 0, -1, -1], ai: 1, expect: [6] }, // former random_9 back-feed failure
    ];
    for (const vf of [0.50, 0.58, 0.68]) {
        for (const c of cases) {
            const p = predictTtt(c.board, c.ai, { vf });
            const opt = optimalMoves([...c.board], c.ai);
            assert.equal(p.isOptimal, true, `vf=${vf} board=${c.board}: picked ${p.selected}, optimal=${opt}`);
            assert.ok(opt.includes(p.selected));
            if (c.expect) assert.deepEqual(opt, c.expect);
        }
    }
});
