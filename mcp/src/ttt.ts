/**
 * Physically buildable, provably unbeatable analog neural-network Tic-Tac-Toe (3 en raya).
 *
 * Weights live in ../data/ttt-weights.json and were trained/quantized/audited by
 * tools/ttt/train_physical.py + tools/ttt/export_weights.py under REAL hardware constraints:
 *   - TL074 differential summers saturating at +/-10.5 V on a +/-12 V supply.
 *   - Exact single-op-amp KCL balance resistors (E96 1%) so Vout = Rf * sum(Gp - Gm) * Vin.
 *   - Discrete Bourns 3296W trimpots as fail-safe rheostats (10k: 50+99k ohm; 100k: 500+990k ohm).
 *   - 1N4148 ReLU diodes (Vf verified over 0.50..0.68 V, incl. SPICE Shockley model in CircuitJS).
 *   - Analog 2-diode WTA window VTH = max_empty(V2) - 2*Vf + fixed cell priority 0 > 1 > ... > 8.
 *
 * This module provides:
 *   1. Exact minimax + physical analog forward policy + full 4,520-state / game-tree audit.
 *   2. Hierarchical <ccm> CircuitJS1 schematics (analog core testbench AND playable board).
 *   3. Complete BOM, DIP-14 IC packing (TL074 / LM339 / 74HCxx), every trimpot setting, Rbal table.
 *   4. Real-engine SPICE verification of the generated schematic against minimax.
 */
import { layoutCcmChildren, type CcmLayoutItem } from "./ccm-layout";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { HeadlessCircuit } from "./engine";
import { synthesizeChip } from "./logic-synth";
import { formatOhms } from "./parts-db";

export type Cell = 0 | 1 | -1;
export type Board = number[]; // length 9: 0 empty, +1 X, -1 O

export interface TttPot {
    id: string; layer: 1 | 2; neuron: number; summer: string; pin: "IN+" | "IN-";
    inputIndex: number; input: string; polarity: "+" | "-";
    series: "10k" | "100k"; maxOhms: number; k: number; positionPct: number; ohms: number;
}
export interface TttSummer {
    name: string; layer: 1 | 2; neuron: number; rfOhms: number;
    rbalSide: "IN+" | "IN-"; rbalExactOhms: number | null; rbalE96Ohms: number;
    gainPlus: number; gainErrorPct: number;
}
export interface TttWeights {
    format: string;
    description: string;
    hardware: Record<string, any>;
    H: number;
    rf1Ohms: number;
    rf2Ohms: number;
    l1Inputs: string[];
    l2Inputs: string[];
    stats: Record<string, any>;
    allPhysicalAuditsPassed: boolean;
    auditByDiodeDropV: Record<string, any>;
    summers: TttSummer[];
    pots: TttPot[];
}

let cachedWeights: TttWeights | null = null;

export function loadTttWeights(): TttWeights {
    if (cachedWeights) return cachedWeights;
    const p = fileURLToPath(new URL("../data/ttt-weights.json", import.meta.url));
    const w = JSON.parse(readFileSync(p, "utf8")) as TttWeights;
    if (w.format !== "circuitjs1-physical-ttt-v2")
        throw new Error(`Unsupported/obsolete TTT weights format "${w.format}". Regenerate with tools/ttt/export_weights.py.`);
    cachedWeights = w;
    return w;
}

export const WIN_LINES: Array<[number, number, number]> = [
    [0, 1, 2], [3, 4, 5], [6, 7, 8],
    [0, 3, 6], [1, 4, 7], [2, 5, 8],
    [0, 4, 8], [2, 4, 6],
];

export function boardWinner(b: ArrayLike<number>): number {
    for (const [a, c, d] of WIN_LINES) {
        if (b[a] !== 0 && b[a] === b[c] && b[a] === b[d]) return b[a];
    }
    for (let i = 0; i < 9; i++) if (b[i] === 0) return 0;
    return 2; // draw
}

export function isLegalBoard(b: ArrayLike<number>): boolean {
    if (b.length !== 9) return false;
    let x = 0, o = 0;
    for (let i = 0; i < 9; i++) {
        const v = b[i];
        if (v === 1) x++;
        else if (v === -1) o++;
        else if (v !== 0) return false;
    }
    if (!(x === o || x === o + 1)) return false;
    if (boardWinner(b) !== 0) return false; // terminal boards have no next decision
    let xWins = 0, oWins = 0;
    for (const [a, c, d] of WIN_LINES) {
        if (b[a] !== 0 && b[a] === b[c] && b[a] === b[d]) {
            if (b[a] === 1) xWins++; else oWins++;
        }
    }
    if (xWins > 0 && x !== o + 1) return false;
    if (oWins > 0 && x !== o) return false;
    return true;
}

/** Minimax from `turn`'s perspective: +1 if X forces win, -1 if O forces win, 0 draw. Memoized. */
const minimaxCache = new Map<string, number>();
export function minimaxScore(b: Board, turn: 1 | -1): number {
    const key = b.join("") + (turn === 1 ? "X" : "O");
    const hit = minimaxCache.get(key);
    if (hit !== undefined) return hit;
    const w = boardWinner(b);
    let res: number;
    if (w === 1) res = 1;
    else if (w === -1) res = -1;
    else if (w === 2) res = 0;
    else {
        let best = turn === 1 ? -2 : 2;
        for (let i = 0; i < 9; i++) {
            if (b[i] !== 0) continue;
            b[i] = turn;
            const s = minimaxScore(b, turn === 1 ? -1 : 1);
            b[i] = 0;
            if (turn === 1) best = Math.max(best, s);
            else best = Math.min(best, s);
            if ((turn === 1 && best === 1) || (turn === -1 && best === -1)) break;
        }
        res = best;
    }
    minimaxCache.set(key, res);
    return res;
}

export function optimalMoves(b: Board, turn: 1 | -1): number[] {
    if (boardWinner(b) !== 0) return [];
    const scores: Array<{ i: number; s: number }> = [];
    for (let i = 0; i < 9; i++) {
        if (b[i] !== 0) continue;
        b[i] = turn;
        scores.push({ i, s: minimaxScore(b, turn === 1 ? -1 : 1) });
        b[i] = 0;
    }
    const best = turn === 1 ? Math.max(...scores.map(x => x.s)) : Math.min(...scores.map(x => x.s));
    return scores.filter(x => x.s === best).map(x => x.i);
}

/** Enumerate all reachable legal boards where it is `ai`'s turn (2,106 for X, 2,414 for O = 4,520 total). */
export function enumerateDecisionStates(): Array<{ board: Board; ai: 1 | -1 }> {
    const out: Array<{ board: Board; ai: 1 | -1 }> = [];
    const seen = new Set<string>();
    const walk = (b: Board, turn: 1 | -1) => {
        const key = b.join(",") + "|" + turn;
        if (seen.has(key)) return;
        seen.add(key);
        if (boardWinner(b) !== 0) return;
        out.push({ board: [...b], ai: turn });
        for (let i = 0; i < 9; i++) {
            if (b[i] !== 0) continue;
            b[i] = turn;
            walk(b, turn === 1 ? -1 : 1);
            b[i] = 0;
        }
    };
    walk(new Array(9).fill(0), 1);
    return out;
}

export interface AnalogPrediction {
    board: Board;
    ai: 1 | -1;
    vf: number;
    wtaWindowV: number;
    v1: number[];
    hidden: number[];
    v2: number[];
    v2ClampedOccupied: number[];
    vmaxEmptyV: number;
    vthV: number;
    inWindow: boolean[];
    selected: number;
    optimalMoves: number[];
    isOptimal: boolean;
    forcedOutcomeForAi: "win" | "draw" | "loss";
    marginToBestBadV: number | null;
}

/** Exact hardware policy using E96 Rbal summer gains, +/-10.5V op-amp saturation, ReLU Vf and 2-diode WTA window. */
export function predictTtt(board: Board, ai: 1 | -1, opts: { vf?: number; weights?: TttWeights } = {}): AnalogPrediction {
    const w = opts.weights ?? loadTttWeights();
    const vf = opts.vf ?? w.hardware.diodeDropNominalV ?? 0.58;
    if (board.length !== 9) throw new Error("Board must have 9 cells.");
    const H = w.H;
    const xb5 = [...board.map(v => (v === 1 ? 5 : 0)), ...board.map(v => (v === -1 ? 5 : 0)), 5];
    const g1p = Array.from({ length: 19 }, () => new Array(H).fill(0));
    const g1m = Array.from({ length: 19 }, () => new Array(H).fill(0));
    const g2p = Array.from({ length: H + 1 }, () => new Array(9).fill(0));
    const g2m = Array.from({ length: H + 1 }, () => new Array(9).fill(0));
    for (const p of w.pots) {
        const g = 1 / p.ohms;
        if (p.layer === 1) (p.polarity === "+" ? g1p : g1m)[p.inputIndex][p.neuron] = g;
        else (p.polarity === "+" ? g2p : g2m)[p.inputIndex][p.neuron] = g;
    }
    const clip = (v: number) => Math.max(-10.5, Math.min(10.5, v));
    const v1 = new Array(H).fill(0);
    const hidden = new Array(H).fill(0);
    for (let h = 0; h < H; h++) {
        let acc = 0;
        const kp = w.summers[h].gainPlus;
        for (let i = 0; i < 19; i++) acc += (g1p[i][h] * kp - w.rf1Ohms * g1m[i][h]) * xb5[i];
        v1[h] = clip(acc);
        hidden[h] = Math.max(v1[h] - vf, 0);
    }
    const hb = [...hidden, 5];
    const v2 = new Array(9).fill(0);
    const v2c = new Array(9).fill(0);
    for (let j = 0; j < 9; j++) {
        let acc = 0;
        const kp = w.summers[H + j].gainPlus;
        for (let i = 0; i <= H; i++) acc += (g2p[i][j] * kp - w.rf2Ohms * g2m[i][j]) * hb[i];
        v2[j] = clip(acc);
        v2c[j] = board[j] !== 0 ? -10.5 : v2[j];
    }
    let vmax = -Infinity;
    for (let j = 0; j < 9; j++) if (board[j] === 0 && v2[j] > vmax) vmax = v2[j];
    const win = 2 * vf;
    const vth = vmax - win;
    const inWindow = board.map((c, j) => c === 0 && v2[j] >= vth);
    const selected = inWindow.findIndex(Boolean);
    const opt = optimalMoves([...board], ai);
    const vs = v2[selected];
    let marginToBestBad: number | null = null;
    for (let j = 0; j < 9; j++) {
        if (board[j] !== 0 || opt.includes(j)) continue;
        // For selected to remain hardware winner: bad ahead must lose by > 2*vf; bad behind must not exceed vs + 2*vf
        const m = j < selected ? vs - v2[j] - win : win - (v2[j] - vs);
        marginToBestBad = marginToBestBad === null ? m : Math.min(marginToBestBad, m);
    }
    const aiScore = minimaxScore([...board], ai) * ai;
    return {
        board: [...board], ai, vf, wtaWindowV: win, v1, hidden, v2, v2ClampedOccupied: v2c,
        vmaxEmptyV: vmax, vthV: vth, inWindow, selected, optimalMoves: opt,
        isOptimal: opt.includes(selected),
        forcedOutcomeForAi: aiScore > 0 ? "win" : aiScore < 0 ? "loss" : "draw",
        marginToBestBadV: marginToBestBad,
    };
}

/** Full proof: all 4,520 legal decision states across Vf in {0.50,0.54,0.58,0.62,0.68} + exhaustive game-tree DFS as X and O. */
export function verifyTttWeights(): Record<string, any> {
    const w = loadTttWeights();
    const states = enumerateDecisionStates();
    const vfs = [0.50, 0.54, 0.58, 0.62, 0.68];
    const byVf: Record<string, any> = {};
    let maxAbsV1 = 0, minWinV2 = Infinity, maxWinV2 = -Infinity;
    for (const vf of vfs) {
        let errors = 0;
        let minGuard = Infinity;
        const failures: any[] = [];
        for (const st of states) {
            const p = predictTtt(st.board, st.ai, { vf, weights: w });
            for (const v of p.v1) maxAbsV1 = Math.max(maxAbsV1, Math.abs(v));
            const vs = p.v2[p.selected];
            if (vf === 0.58) { minWinV2 = Math.min(minWinV2, vs); maxWinV2 = Math.max(maxWinV2, vs); }
            if (p.marginToBestBadV !== null) minGuard = Math.min(minGuard, p.marginToBestBadV);
            if (!p.isOptimal) {
                errors++;
                if (failures.length < 5) failures.push({ board: st.board, ai: st.ai, selected: p.selected, optimal: p.optimalMoves });
            }
        }
        byVf[vf.toFixed(2)] = { statesChecked: states.length, suboptimalMoves: errors, minMarginVsBadV: +minGuard.toFixed(4), sampleFailures: failures };
    }
    const dfs: Record<string, any> = {};
    for (const vf of [0.50, 0.58, 0.68]) {
        for (const ai of [1, -1] as const) {
            const memo = new Map<string, boolean>();
            const aiLoses = (b: Board, turn: 1 | -1): boolean => {
                const wRes = boardWinner(b);
                if (wRes === ai || wRes === 2) return false;
                if (wRes === -ai) return true;
                const key = b.join("") + turn;
                const hit = memo.get(key);
                if (hit !== undefined) return hit;
                let loses = false;
                if (turn === ai) {
                    const mv = predictTtt(b, ai, { vf, weights: w }).selected;
                    b[mv] = turn;
                    loses = aiLoses(b, turn === 1 ? -1 : 1);
                    b[mv] = 0;
                } else {
                    for (let i = 0; i < 9; i++) {
                        if (b[i] !== 0) continue;
                        b[i] = turn;
                        if (aiLoses(b, turn === 1 ? -1 : 1)) { loses = true; b[i] = 0; break; }
                        b[i] = 0;
                    }
                }
                memo.set(key, loses);
                return loses;
            };
            const loses = aiLoses(new Array(9).fill(0), 1);
            dfs[`${ai === 1 ? "X" : "O"}@Vf=${vf.toFixed(2)}`] = { losable: loses, gameStatesEvaluated: memo.size };
        }
    }
    const allPassed = Object.values(byVf).every(v => v.suboptimalMoves === 0) && Object.values(dfs).every(v => !v.losable);
    return {
        passed: allPassed,
        weightsAuditFlag: w.allPhysicalAuditsPassed,
        reachableDecisionStates: states.length,
        maxAbsV1V: +maxAbsV1.toFixed(4),
        winningV2RangeV: [+minWinV2.toFixed(4), +maxWinV2.toFixed(4)],
        railLimits: { opAmpSaturationV: 10.5, v1DesignLimitV: 9.0, winningV2RangeRequiredV: [-8.0, 8.5] },
        byDiodeDropV: byVf,
        exhaustiveGameTree: dfs,
        monteCarloFromTraining: w.stats.monteCarlo1Pct,
    };
}
const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

interface ExtPin { name: string; node: number; side: 0 | 1 | 2 | 3; pos: number }
export interface CcmItem { tag: string; sigs: string[]; attrs: Record<string, string | number> }
export interface SubcktSpec {
    name: string; sx: number; sy: number; pins: string[];
    pinSigs: Record<string, string>; // internal signal name -> external pin name
    items: CcmItem[];
}

class CcmBuilder {
    private next = 1;
    private nodes = new Map<string, number>();
    ext: ExtPin[] = [];
    lines: string[] = [];
    pinSigs: Record<string, string> = {};
    items: CcmItem[] = [];
    constructor(public name: string, public sx: number, public sy: number) {}
    nd(sig: string): number {
        let n = this.nodes.get(sig);
        if (!n) { n = this.next++; this.nodes.set(sig, n); }
        return n;
    }
    pin(name: string, side: 0 | 1 | 2 | 3, pos: number, sig = name): number {
        if (!(side >= 0 && side <= 3) || !Number.isInteger(pos) || pos < 0)
            throw new Error(`Subcircuit ${this.name}: invalid pin "${name}" side=${side} pos=${pos}`);
        if (this.ext.some(e => e.side === side && e.pos === pos))
            throw new Error(`Subcircuit ${this.name}: pin "${name}" overlaps another pin at side=${side} pos=${pos}`);
        if (this.ext.some(e => e.name === name))
            throw new Error(`Subcircuit ${this.name}: duplicate external pin name "${name}"`);
        const n = this.nd(sig);
        this.pinSigs[sig] = name;
        this.ext.push({ name, node: n, side, pos });
        return n;
    }
    layoutItems: CcmLayoutItem[] = [];
    add(tag: string, sigs: Array<string | number>, attrs: Record<string, string | number> = {}): void {
        this.items.push({ tag, sigs: sigs.map(x => String(x)), attrs: { ...attrs } });
        const nn = sigs.map(s => (typeof s === "number" ? s : this.nd(s)));
        const cleanAttrs = { ...attrs };
        delete (cleanAttrs as any).x;
        this.layoutItems.push({ tag, attrs: cleanAttrs, nn });
        this.lines.push(`    <${tag} nn="${nn.join(" ")}"/>`);
    }
    async finish(): Promise<{ xml: string; spec: SubcktSpec }> {
        // Verify every external pin node is actually referenced by at least one internal component
        const used = new Set<number>();
        for (const it of this.layoutItems) for (const n of it.nn) used.add(n);
        const extNodes = new Set<number>();
        for (const e of this.ext) {
            if (extNodes.has(e.node)) throw new Error(`Subcircuit ${this.name}: duplicate external node nd=${e.node} on pin ${e.name} (CompositeElm forbids shared <ext nd>).`);
            extNodes.add(e.node);
            if (!used.has(e.node)) throw new Error(`Subcircuit ${this.name}: external pin ${e.name} (nd=${e.node}) is not connected internally (would cause null matrix).`);
        }
        // Auto-size chip body so all N/S pins fit in [0, sx-1] and W/E pins in [0, sy-1] (pin coordinates unchanged).
        for (const e of this.ext) {
            if (e.side === 0 || e.side === 1) this.sx = Math.max(this.sx, e.pos + 1);
            else this.sy = Math.max(this.sy, e.pos + 1);
        }
        // Widen chip body when W/E pin names are long so ChipElm.draw keeps pin text legible
        const hasW = this.ext.some(e => e.side === 2), hasE = this.ext.some(e => e.side === 3);
        const maxWeLen = Math.max(0, ...this.ext.filter(e => e.side === 2 || e.side === 3).map(e => e.name.length));
        if (hasW && hasE && maxWeLen > 4) this.sx = Math.max(this.sx, maxWeLen <= 7 ? 4 : 5);
        else if (maxWeLen > 5) this.sx = Math.max(this.sx, 3);
        const nodeNames = new Map<number, string>();
        for (const [sig, nd] of this.nodes) nodeNames.set(nd, sig);
        const children = await layoutCcmChildren({ name: this.name, ext: this.ext, items: this.layoutItems, nodeNames });
        const ex = this.ext.map(e => `    <ext nm="${xmlEsc(e.name)}" nd="${e.node}" ps="${e.pos}" sd="${e.side}"/>`).join("\n");
        return {
            xml: `  <ccm nm="${xmlEsc(this.name)}" f="1" sx="${this.sx}" sy="${this.sy}">\n${ex}\n${children.join("\n")}\n  </ccm>`,
            spec: { name: this.name, sx: this.sx, sy: this.sy, pins: this.ext.map(e => e.name), pinSigs: { ...this.pinSigs }, items: [...this.items] },
        };
    }
}

const potPos = (k: number) => +(0.005 + 0.0099 * k).toFixed(5);

export async function buildTttModels(w: TttWeights = loadTttWeights()): Promise<{ modelsXml: string; specs: Record<string, SubcktSpec> }> {
    const models: string[] = [];
    const specs: Record<string, SubcktSpec> = {};
    const emit = async (cb: CcmBuilder) => {
        const { xml, spec } = await cb.finish();
        models.push(xml);
        specs[spec.name] = spec;
    };

    // 1. Hidden neurons: differential TL074 summer + Rf1 + E96 Rbal + trimpots + 1N4148 ReLU + 4.7k pull-down
    for (let h = 0; h < w.H; h++) {
        const sum = w.summers[h];
        const hpots = w.pots.filter(p => p.layer === 1 && p.neuron === h);
        const usedInputs = w.l1Inputs.filter(inp => inp !== "+5V" && hpots.some(p => p.input === inp));
        const hasBias = hpots.some(p => p.input === "+5V");
        const nW = usedInputs.length + (hasBias ? 1 : 0);
        const cb = new CcmBuilder(`TTT_HN_${h}`, 2, Math.max(6, nW + 1));
        usedInputs.forEach((inp, idx) => cb.pin(inp, 2, idx, inp));
        if (hasBias) cb.pin("+5V", 2, usedInputs.length, "+5V");
        cb.pin("+12V", 0, 0, "+12V");
        cb.pin("-12V", 1, 0, "-12V");
        cb.pin("GND", 1, 1, "GND");
        const v1 = cb.pin("V1", 3, 0, "V1");
        const hOut = cb.pin("H", 3, 1, "H");
        cb.add("r", ["+12V", "-12V"], { f: 0, r: 1000000 });
        cb.add("a", ["INM", "INP", "V1"], { f: 9, ma: 10.5, mi: -10.5, ga: 100000 });
        cb.add("r", ["V1", "INM"], { f: 0, r: sum.rfOhms });
        cb.add("r", [sum.rbalSide === "IN+" ? "INP" : "INM", "GND"], { f: 0, r: sum.rbalE96Ohms || 10000000 });
        for (const p of hpots) {
            const dst = p.polarity === "+" ? "INP" : "INM";
            cb.add("pt", [p.input, dst, dst], { f: 1, ma: p.maxOhms, po: potPos(p.k), sl: p.id });
        }
        // Unloaded 1N4148 ReLU (only 4.7k to GND, zero layer-2 load thanks to JFET follower) ->
        // exact H = max(V1 - Vf, 0) and 0-ohm buffered output immune to back-feed from saturated layer-2 summers.
        cb.add("d", [v1, "HRAW"], { f: 0, mo: "1N4148" });
        cb.add("r", ["HRAW", "GND"], { f: 0, r: 4700 });
        cb.add("a", [hOut, "HRAW", hOut], { f: 9, ma: 10.5, mi: -10.5, ga: 100000 });
        await emit(cb);
    }

    // 2. Output summers: Rf2 = 10k, E96 Rbal, trimpots, 1k occupied clamp into IN-
    for (let j = 0; j < 9; j++) {
        const sum = w.summers[w.H + j];
        const jpots = w.pots.filter(p => p.layer === 2 && p.neuron === j);
        const usedInputs = w.l2Inputs.filter(inp => jpots.some(p => p.input === inp));
        const cb = new CcmBuilder(`TTT_OUT_${j}`, 2, Math.max(6, usedInputs.length + 3));
        usedInputs.forEach((inp, idx) => cb.pin(inp, 2, idx, inp));
        cb.pin("OCC", 2, usedInputs.length, `OCC_${j}`);
        cb.pin("+12V", 0, 0, "+12V");
        cb.pin("-12V", 1, 0, "-12V");
        cb.pin("GND", 1, 1, "GND");
        cb.pin("V2", 3, 0, "V2");
        cb.add("r", ["+12V", "-12V"], { f: 0, r: 1000000 });
        cb.add("a", ["INM", "INP", "V2"], { f: 9, ma: 10.5, mi: -10.5, ga: 100000 });
        cb.add("r", ["V2", "INM"], { f: 0, r: sum.rfOhms });
        cb.add("r", [sum.rbalSide === "IN+" ? "INP" : "INM", "GND"], { f: 0, r: sum.rbalE96Ohms || 10000000 });
        for (const p of jpots) {
            const dst = p.polarity === "+" ? "INP" : "INM";
            cb.add("pt", [p.input, dst, dst], { f: 1, ma: p.maxOhms, po: potPos(p.k), sl: p.id });
        }
        cb.add("r", [`OCC_${j}`, "INM"], { f: 0, r: w.hardware.occupiedClampResistorOhms ?? 1000 });
        // Input Schottky clamps handle hard-saturated OCCUPIED cells (OCC=+5V via 1k demands -50V ideal):
        cb.add("d", ["INP", "GND"], { f: 0, mo: "BAT85" });
        cb.add("d", ["GND", "INP"], { f: 0, mo: "BAT85" });
        cb.add("d", ["INM", "GND"], { f: 0, mo: "BAT85" });
        cb.add("d", ["GND", "INM"], { f: 0, mo: "BAT85" });
        await emit(cb);
    }

    // 3. Analog WTA: 9x 1N4148 max -> TL074 follower -> 1N4148 shift -> TL074 follower -> 9x LM339 + BAT85 level shift
    {
        const cb = new CcmBuilder("TTT_WTA", 3, 14);
        for (let j = 0; j < 9; j++) cb.pin(`V2_${j}`, 2, j, `V2_${j}`);
        cb.pin("+12V", 0, 0, "+12V");
        cb.pin("+5V", 0, 1, "+5V");
        cb.pin("-12V", 1, 0, "-12V");
        cb.pin("GND", 1, 1, "GND");
        for (let j = 0; j < 9; j++) cb.pin(`WIN_${j}`, 3, j, `WIN_${j}`);
        cb.pin("VMAX", 3, 10, "VMAX");
        cb.pin("VTH", 3, 11, "VTH");
        cb.pin("VMAX_RAW", 3, 12, "VMAX_RAW");
        cb.add("r", ["+12V", "-12V"], { f: 0, r: 1000000 });
        for (let j = 0; j < 9; j++) cb.add("d", [`V2_${j}`, "VMAX_RAW"], { f: 0, mo: "1N4148" });
        cb.add("r", ["VMAX_RAW", "-12V"], { f: 0, r: 22000 });
        cb.add("a", ["VMAX", "VMAX_RAW", "VMAX"], { f: 9, ma: 10.5, mi: -10.5, ga: 100000 });
        cb.add("d", ["VMAX", "VTH_RAW"], { f: 0, mo: "1N4148" });
        cb.add("r", ["VTH_RAW", "-12V"], { f: 0, r: 22000 });
        cb.add("a", ["VTH", "VTH_RAW", "VTH"], { f: 9, ma: 10.5, mi: -10.5, ga: 100000 });
        for (let j = 0; j < 9; j++) {
            // Physical LM339 channel on +12V / -12V: comparator + NPN open-collector stage to -12V.
            // (CircuitJS's built-in ComparatorElm switches to GND, which would mis-model a ±12V LM339.)
            // IN- = V2_j, IN+ = VTH -> DRV=-10.5V when V2_j >= VTH (NPN off -> WIN_j pulled to +5V).
            cb.add("a", [`V2_${j}`, "VTH", `DRV_${j}`], { f: 9, ma: 10.5, mi: -10.5, ga: 100000 });
            cb.add("as", [`OC_${j}`, "-12V", `DRV_${j}`], { f: 0, ron: 150 });
            cb.add("r", [`OC_${j}`, `WIN_${j}`], { f: 0, r: 10000 });
            cb.add("r", ["+5V", `WIN_${j}`], { f: 0, r: 10000 });
            cb.add("d", ["GND", `WIN_${j}`], { f: 0, mo: "BAT85" });
        }
        await emit(cb);
    }

    // 4. Occupied + candidate gating (74HC32 OR2 + 74HC04 NOT + 74HC08 AND2)
    {
        const cb = new CcmBuilder("TTT_CandGate", 2, 18);
        for (let j = 0; j < 9; j++) cb.pin(`X_${j}`, 2, j, `X_${j}`);
        for (let j = 0; j < 9; j++) cb.pin(`O_${j}`, 2, 9 + j, `O_${j}`);
        // Side assignment avoids routing curtains: OCC exits N (up & left to OUT), CAND exits E (to PRIO), WIN exits S (down to WTA)
        for (let j = 0; j < 9; j++) cb.pin(`WIN_${j}`, 1, j, `WIN_${j}`);
        for (let j = 0; j < 9; j++) cb.pin(`OCC_${j}`, 0, j, `OCC_${j}`);
        for (let j = 0; j < 9; j++) cb.pin(`CAND_${j}`, 3, j, `CAND_${j}`);
        cb.pin("+5V", 1, 9, "+5V");
        cb.pin("GND", 1, 10, "GND");
        cb.add("r", ["+5V", "GND"], { f: 0, r: 100000 });
        for (let j = 0; j < 9; j++) {
            cb.add("Or", [`X_${j}`, `O_${j}`, `OCC_${j}`], { f: 0, in: 2, hi: 5 });
            cb.add("I", [`OCC_${j}`, `NOCC_${j}`], { f: 0, sl: 0.5, hi: 5 });
            cb.add("And", [`WIN_${j}`, `NOCC_${j}`, `CAND_${j}`], { f: 0, in: 2, hi: 5 });
        }
        await emit(cb);
    }

    // 5. Playable board cell: 74HC74 dual DFF with synchronous global MCLK + D-input hold feedback.
    // D_X = X | (SET_X & NQ_O & NLOCK): single rising edge of MCLK latches ONLY the selected cell;
    // subsequent changes in SEL while MCLK stays high cannot clock any other cell (no gated-clock race).
    {
        const cb = new CcmBuilder("TTT_Cell", 2, 6);
        cb.pin("SET_X", 2, 0, "SET_X");
        cb.pin("SET_O", 2, 1, "SET_O");
        cb.pin("RESET_BAR", 2, 2, "RESET_BAR");
        cb.pin("LOCK", 2, 3, "LOCK");
        cb.pin("MCLK", 2, 4, "MCLK");
        cb.pin("+5V", 0, 0, "+5V");
        cb.pin("GND", 1, 0, "GND");
        cb.pin("X", 3, 0, "X");
        cb.pin("O", 3, 1, "O");
        cb.add("r", ["+5V", "GND"], { f: 0, r: 100000 });
        cb.add("I", ["LOCK", "NLOCK"], { f: 0, sl: 0.5, hi: 5 });
        cb.add("And", ["SET_X", "NQ_O", "NLOCK", "EN_X"], { f: 0, in: 3, hi: 5 });
        cb.add("And", ["SET_O", "NQ_X", "NLOCK", "EN_O"], { f: 0, in: 3, hi: 5 });
        cb.add("Or", ["X", "EN_X", "D_X"], { f: 0, in: 2, hi: 5 });
        cb.add("Or", ["O", "EN_O", "D_O"], { f: 0, in: 2, hi: 5 });
        // DFlipFlop f=14: 0=D, 1=Q, 2=/Q, 3=CLK, 4=/R, 5=/S (active-low /R, /S)
        cb.add("DFlipFlop", ["D_X", "X", "NQ_X", "MCLK", "RESET_BAR", "+5V"], { f: 14 });
        cb.add("DFlipFlop", ["D_O", "O", "NQ_O", "MCLK", "RESET_BAR", "+5V"], { f: 14 });
        cb.add("r", ["X", "LX"], { f: 0, r: 330 });
        cb.add("LED", ["LX", "GND"], { f: 0, mo: "default-led", cr: 0, cg: 1, cb: 0 });
        cb.add("r", ["O", "LO"], { f: 0, r: 330 });
        cb.add("LED", ["LO", "GND"], { f: 0, mo: "default-led", cr: 1, cg: 0, cb: 0 });
        await emit(cb);
    }

    // 6. Win / draw lock detector across all 8 winning lines
    {
        const cb = new CcmBuilder("TTT_WinDetect", 2, 18);
        for (let j = 0; j < 9; j++) cb.pin(`X_${j}`, 2, j, `X_${j}`);
        for (let j = 0; j < 9; j++) cb.pin(`O_${j}`, 2, 9 + j, `O_${j}`);
        for (let j = 0; j < 9; j++) cb.pin(`OCC_${j}`, 0, j, `OCC_${j}`);
        cb.pin("+5V", 0, 9, "+5V");
        cb.pin("GND", 1, 0, "GND");
        cb.pin("WIN_X", 3, 0, "WIN_X");
        cb.pin("WIN_O", 3, 1, "WIN_O");
        cb.pin("FULL", 3, 2, "FULL");
        cb.pin("LOCK", 3, 3, "LOCK");
        cb.add("r", ["+5V", "GND"], { f: 0, r: 100000 });
        const wx: string[] = [], wo: string[] = [];
        WIN_LINES.forEach(([a, b, c], li) => {
            const sx = `WX${li}`, so = `WO${li}`;
            cb.add("And", [`X_${a}`, `X_${b}`, `X_${c}`, sx], { f: 0, in: 3, hi: 5 });
            cb.add("And", [`O_${a}`, `O_${b}`, `O_${c}`, so], { f: 0, in: 3, hi: 5 });
            wx.push(sx); wo.push(so);
        });
        cb.add("Or", [...wx, "WIN_X"], { f: 0, in: 8, hi: 5 });
        cb.add("Or", [...wo, "WIN_O"], { f: 0, in: 8, hi: 5 });
        cb.add("And", [Array.from({ length: 9 }, (_, j) => `OCC_${j}`), "FULL"].flat(), { f: 0, in: 9, hi: 5 });
        cb.add("Or", ["WIN_X", "WIN_O", "FULL", "LOCK"], { f: 0, in: 3, hi: 5 });
        await emit(cb);
    }

    // 7. Move router: human buttons (on human's side) + AI one-hot SEL gated by AI_PULSE & !LOCK
    {
        const cb = new CcmBuilder("TTT_GameCtrl", 2, 12);
        for (let j = 0; j < 9; j++) cb.pin(`BTN_${j}`, 2, j, `BTN_${j}`);
        for (let j = 0; j < 9; j++) cb.pin(`SEL_${j}`, 0, j, `SEL_${j}`);
        cb.pin("AI_IS_X", 2, 9, "AI_IS_X");
        cb.pin("AI_PULSE", 2, 10, "AI_PULSE");
        cb.pin("+5V", 0, 9, "+5V");
        cb.pin("GND", 1, 9, "GND");
        for (let j = 0; j < 9; j++) cb.pin(`SET_X_${j}`, 3, j, `SET_X_${j}`);
        cb.pin("MCLK", 3, 9, "MCLK");
        for (let j = 0; j < 9; j++) cb.pin(`SET_O_${j}`, 1, j, `SET_O_${j}`);
        cb.add("r", ["+5V", "GND"], { f: 0, r: 100000 });
        // Synchronous master move clock: balanced 4-level OR tree of all 10 trigger sources,
        // then 4 inverter delays so MCLK rising edge arrives >=3 gate levels AFTER all D inputs settle.
        let clkLevel = ["AI_PULSE", ...Array.from({ length: 9 }, (_, j) => `BTN_${j}`)];
        for (let lv = 0; clkLevel.length > 1; lv++) {
            const nxt: string[] = [];
            for (let i = 0; i < clkLevel.length; i += 2) {
                if (i + 1 < clkLevel.length) {
                    const o = `CK_L${lv}_${i >> 1}`;
                    cb.add("Or", [clkLevel[i], clkLevel[i + 1], o], { f: 0, in: 2, hi: 5 });
                    nxt.push(o);
                } else nxt.push(clkLevel[i]);
            }
            clkLevel = nxt;
        }
        let ck = clkLevel[0];
        for (let d = 0; d < 4; d++) {
            const o = d === 3 ? "MCLK" : `CK_D${d}`;
            cb.add("I", [ck, o], { f: 0, sl: 0.5, hi: 5 });
            ck = o;
        }
        cb.add("I", ["AI_IS_X", "AI_IS_O"], { f: 0, sl: 0.5, hi: 5 });
        cb.add("And", ["AI_IS_X", "AI_PULSE", "GO_X"], { f: 0, in: 2, hi: 5 });
        cb.add("And", ["AI_IS_O", "AI_PULSE", "GO_O"], { f: 0, in: 2, hi: 5 });
        for (let j = 0; j < 9; j++) {
            cb.add("And", [`BTN_${j}`, "AI_IS_O", `HX_${j}`], { f: 0, in: 2, hi: 5 });
            cb.add("And", [`SEL_${j}`, "GO_X", `AX_${j}`], { f: 0, in: 2, hi: 5 });
            cb.add("Or", [`HX_${j}`, `AX_${j}`, `SET_X_${j}`], { f: 0, in: 2, hi: 5 });
            cb.add("And", [`BTN_${j}`, "AI_IS_X", `HO_${j}`], { f: 0, in: 2, hi: 5 });
            cb.add("And", [`SEL_${j}`, "GO_O", `AO_${j}`], { f: 0, in: 2, hi: 5 });
            cb.add("Or", [`HO_${j}`, `AO_${j}`, `SET_O_${j}`], { f: 0, in: 2, hi: 5 });
        }
        await emit(cb);
    }

    return { modelsXml: models.join("\n"), specs };
}

let cachedPrio: Awaited<ReturnType<typeof synthesizeChip>> | null = null;
/** Synthesize & engine-verify 9-cell fixed-priority one-hot encoder (74HC00 + 74HC04 <ccm> + <clm>). */
export async function getTttPriorityChip() {
    if (cachedPrio) return cachedPrio;
    const exprs: Record<string, string> = {};
    for (let j = 0; j < 9; j++) {
        const higher = Array.from({ length: j }, (_, k) => `!C${k}`).join(" & ");
        exprs[`SEL${j}`] = higher ? `C${j} & (${higher})` : "C0";
    }
    const r = await synthesizeChip({
        name: "TTT_Priority9",
        inputs: Array.from({ length: 9 }, (_, j) => `C${j}`),
        expressions: exprs,
        verify: true,
        includeFlatSchematic: true,
    });
    if (!r.verification?.verified)
        throw new Error("TTT_Priority9 synthesis failed engine verification: " + JSON.stringify(r.verification));
    cachedPrio = r;
    return r;
}

const subcktPins = (spec: SubcktSpec, map: (pin: string) => string) => spec.pins.map(map);

/** Complete analog-core testbench schematic (X0..8 / O0..8 logic inputs -> analog net -> WTA -> SEL0..8). */
export async function generateTttAnalogCore() {
    const { buildFromNetlist } = await import("./circuit-builder");
    const w = loadTttWeights();
    const { modelsXml, specs } = await buildTttModels(w);
    const prio = await getTttPriorityChip();
    const prioCcm = prio.modelsXml.split("\n").filter(l => !l.trimStart().startsWith("<clm")).join("\n");
    const allModels = `${modelsXml}\n${prioCcm}`;

    const comps: any[] = [];
    for (let j = 0; j < 9; j++) {
        comps.push({ id: `IN_X${j}`, type: "logicInput", pins: [`X_${j}`], options: { x: 96, y: 96 + j * 64 } });
        comps.push({ id: `IN_O${j}`, type: "logicInput", pins: [`O_${j}`], options: { x: 224, y: 96 + j * 64 } });
    }
    for (let h = 0; h < w.H; h++) {
        const name = `TTT_HN_${h}`, sp = specs[name];
        comps.push({
            id: `HN${h}`, type: "subcircuit",
            pins: subcktPins(sp, p => p === "V1" ? `V1_${h}` : p === "H" ? `H_${h}` : /^([XO])(\d)$/.test(p) ? `${p[0]}_${p[1]}` : p),
            options: { model: name, sy: sp.sy, x: 640 + (h % 4) * 448, y: 96 + Math.floor(h / 4) * 896 },
        });
    }
    for (let j = 0; j < 9; j++) {
        const name = `TTT_OUT_${j}`, sp = specs[name];
        comps.push({
            id: `OUT${j}`, type: "subcircuit",
            pins: subcktPins(sp, p => p === "V2" ? `V2_${j}` : p === "OCC" ? `OCC_${j}` : /^H(\d+)$/.test(p) ? `H_${p.slice(1)}` : p),
            options: { model: name, sy: sp.sy, x: 640 + (j % 3) * 512, y: 4704 + Math.floor(j / 3) * 960 },
        });
    }
    comps.push({
        id: "CAND", type: "subcircuit",
        pins: subcktPins(specs.TTT_CandGate, p => p),
        options: { model: "TTT_CandGate", sy: specs.TTT_CandGate.sy, x: 2304, y: 4704 },
    });
    comps.push({
        id: "WTA", type: "subcircuit",
        pins: subcktPins(specs.TTT_WTA, p => p),
        options: { model: "TTT_WTA", sy: specs.TTT_WTA.sy, x: 2304, y: 5664 },
    });
    comps.push({
        id: "PRIO", type: "subcircuit",
        pins: (prio.externalPinOrder as string[]).map(p => /^C(\d)$/.test(p) ? `CAND_${p.slice(1)}` : /^SEL(\d)$/.test(p) ? `SEL_${p.slice(3)}` : p === "VCC" ? "+5V" : p),
        options: { model: "TTT_Priority9", sy: 9, x: 2816, y: 4704 },
    });
    for (let j = 0; j < 9; j++) {
        comps.push({ id: `OUT_SEL${j}`, type: "logicOutput", pins: [`SEL_${j}`], options: { x: 3200, y: 4716 + j * 48 } });
    }

    const built = await buildFromNetlist({
        title: "Analog Neural Tic-Tac-Toe — Core Testbench (TL074 + 1N4148 + LM339)",
        timeStep: 1e-5,
        supplies: { "+12V": 12, "-12V": -12, "+5V": 5 },
        decoupling: false,
        maxWireSpan: 640,
        allowSinglePinNets: ["VMAX", "VTH", "VMAX_RAW", ...Array.from({ length: w.H }, (_, h) => `V1_${h}`)],
        customChipModels: allModels,
        components: comps,
    });
    return { ...built, modelsXml: allModels, priorityChip: { stats: prio.stats, verification: prio.verification, dipPinout: prio.dipPinout } };
}

/** Full playable board schematic: 9 latched cells + debounced buttons + analog AI core + WTA + priority + status LEDs. */
export async function generateTttPlayable() {
    const { buildFromNetlist } = await import("./circuit-builder");
    const w = loadTttWeights();
    const { modelsXml, specs } = await buildTttModels(w);
    const prio = await getTttPriorityChip();
    const prioCcm = prio.modelsXml.split("\n").filter(l => !l.trimStart().startsWith("<clm")).join("\n");
    const allModels = `${modelsXml}\n${prioCcm}`;

    const comps: any[] = [];
    const text = (id: string, value: string, x: number, y: number, size = 18, color?: string) =>
        comps.push({ id, type: "text", value, pins: [], options: { x, y, size, ...(color ? { color } : {}) } });

    // ---- PLAYER DASHBOARD (top-left, visible immediately on load) ----
    text("TXT_TITLE", "TRES EN RAYA — IA NEURONAL 100% ANALÓGICA (invencible)", 96, 44, 26, "#ffffff");
    text("TXT_HOWTO1", "1) AI_IS_X: 0 = la IA juega O (tú eres X) · 1 = la IA juega X (clic para cambiar).", 96, 84, 16);
    text("TXT_HOWTO2", "2) Tu turno: MANTÉN pulsado ~0.5 s un botón del teclado 3x3 (izquierda).", 96, 108, 16);
    text("TXT_HOWTO3", "3) Turno IA: MANTÉN pulsado ~0.5 s AI_MOVE (abajo) · 4) RST_SW: nueva partida.", 96, 132, 16);
    text("TXT_HOWTO4", "Vista: desplázate libremente con la herramienta Mano, tecla H, o manteniendo Espacio mientras arrastras.", 96, 154, 14, "#80c0ff");
    text("TXT_KEYPAD", "TECLADO 3x3 (mantener pulsado)", 96, 192, 18, "#ffff80");
    text("TXT_BOARD", "TABLERO 3x3: Verde=X · Rojo=O · Azul=SEL (IA)", 1280, 192, 16, "#ffff80");

    const cellNames = ["sup. izq.", "sup. centro", "sup. der.", "centro izq.", "CENTRO", "centro der.", "inf. izq.", "inf. centro", "inf. der."];
    for (let j = 0; j < 9; j++) {
        const col = j % 3, row = Math.floor(j / 3);
        // 3x3 keypad of debounced human pushbuttons: 4.7k pull-down + 1k + 1uF + two 74HC14 -> BTN_j
        const bx = 96 + col * 384, by = 304 + row * 240;
        text(`TXT_BTN_${j}`, `[${j}] ${cellNames[j]}`, bx, by - 88, 15);
        comps.push({ id: `BTN_${j}`, type: "pushswitch", pins: ["+5V", `RAW_${j}`], options: { x: bx, y: by } });
        comps.push({ id: `RPD_${j}`, type: "resistor", value: "4.7k", pins: [`RAW_${j}`, "GND"], options: { x: bx + 64, y: by, vertical: true } });
        comps.push({ id: `RS_${j}`, type: "resistor", value: "1k", pins: [`RAW_${j}`, `DB_${j}`], options: { x: bx + 64, y: by } });
        comps.push({ id: `CD_${j}`, type: "capacitor", value: "1u", pins: [`DB_${j}`, "GND"], options: { x: bx + 128, y: by, vertical: true } });
        comps.push({ id: `INV1_${j}`, type: "InvertingSchmittElm", pins: [`DB_${j}`, `NDB_${j}`], options: { x: bx + 128, y: by } });
        comps.push({ id: `INV2_${j}`, type: "InvertingSchmittElm", pins: [`NDB_${j}`, `BTN_${j}`], options: { x: bx + 192, y: by } });

        // 3x3 visual LED board (simulator-only HUD; ideal 5V logic outputs -> zero loading on analog core)
        const lx = 1280 + col * 320, ly = 304 + row * 240;
        text(`TXT_CELL_${j}`, `Celda ${j}`, lx, ly - 88, 15);
        text(`TXT_LEG_${j}`, "X        O       SEL", lx + 24, ly + 128, 13);
        const chans: Array<[string, { cr: number; cg: number; cb: number }]> = [
            [`X_${j}`, { cr: 0, cg: 1, cb: 0 }],
            [`O_${j}`, { cr: 1, cg: 0, cb: 0 }],
            [`SEL_${j}`, { cr: 0.1, cg: 0.4, cb: 1 }],
        ];
        chans.forEach(([sig, color], k) => {
            const cx = lx + k * 96;
            comps.push({ id: `HR_${sig}`, type: "resistor", value: "1k", pins: [sig, `HUD_${sig}`], options: { x: cx, y: ly + 16 } });
            comps.push({ id: `HL_${sig}`, type: "led", pins: [`HUD_${sig}`, "GND"], options: { ...color, x: cx + 64, y: ly + 16, vertical: true } });
        });

        // Cell state subcircuits (D=Q|EN on global MCLK) to the right of the dashboard
        comps.push({
            id: `CELL_${j}`, type: "subcircuit",
            pins: subcktPins(specs.TTT_Cell, p => p === "SET_X" ? `SET_X_${j}` : p === "SET_O" ? `SET_O_${j}` : p === "X" ? `X_${j}` : p === "O" ? `O_${j}` : p),
            options: { model: "TTT_Cell", sy: specs.TTT_Cell.sy, x: 2368 + col * 352, y: 304 + row * 288 },
        });
    }

    // Global controls: POR + manual RESET, AI side select, debounced AI_MOVE pushbutton (same as physical hardware)
    const cy = 1088;
    text("TXT_RST", "RST_SW = NUEVA PARTIDA", 96, cy - 88, 16, "#ffff80");
    comps.push({ id: "RST_PU", type: "resistor", value: "10k", pins: ["+5V", "RESET_BAR"], options: { x: 96, y: cy } });
    comps.push({ id: "CRST", type: "capacitor", value: "100n", pins: ["RESET_BAR", "GND"], options: { x: 160, y: cy, vertical: true } }); // power-on /CLR pulse (~1ms)
    comps.push({ id: "RST_RS", type: "resistor", value: "1k", pins: ["RESET_BAR", "RST_NODE"], options: { x: 160, y: cy } }); // limits CRST discharge peak
    comps.push({ id: "RST_SW", type: "pushswitch", pins: ["RST_NODE", "GND"], options: { closed: false, x: 256, y: cy, vertical: true } });

    const ay = 1312;
    text("TXT_SIDE", "AI_IS_X (clic: 0=IA es O, 1=IA es X)", 96, ay - 88, 16, "#80ff80");
    comps.push({ id: "AI_SIDE", type: "logicInput", pins: ["AI_IS_X"], options: { x: 96, y: ay } });
    text("TXT_AIMOVE", "AI_MOVE = TURNO DE LA IA (mantener pulsado)", 480, ay - 88, 16, "#80c0ff");
    comps.push({ id: "AI_MOVE", type: "pushswitch", pins: ["+5V", "AI_RAW"], options: { x: 480, y: ay } });
    comps.push({ id: "AI_RPD", type: "resistor", value: "4.7k", pins: ["AI_RAW", "GND"], options: { x: 544, y: ay, vertical: true } });
    comps.push({ id: "AI_RS", type: "resistor", value: "1k", pins: ["AI_RAW", "AI_DB"], options: { x: 544, y: ay } });
    comps.push({ id: "AI_CD", type: "capacitor", value: "1u", pins: ["AI_DB", "GND"], options: { x: 608, y: ay, vertical: true } });
    comps.push({ id: "AI_INV1", type: "InvertingSchmittElm", pins: ["AI_DB", "AI_NDB"], options: { x: 608, y: ay } });
    comps.push({ id: "AI_INV2", type: "InvertingSchmittElm", pins: ["AI_NDB", "AI_PULSE"], options: { x: 672, y: ay } });

    // Match / end-of-game status LEDs
    text("TXT_STATUS", "RESULTADO", 1280, cy - 88, 16, "#ffff80");
    text("TXT_WINX", "Gana X", 1280, cy + 104, 15, "#80ff80");
    text("TXT_WINO", "Gana O", 1472, cy + 104, 15, "#ff8080");
    text("TXT_FULL", "Empate", 1664, cy + 104, 15, "#ffff80");
    for (const [sig, x, color] of [
        ["WIN_X", 1280, { cr: 0, cg: 1, cb: 0 }],
        ["WIN_O", 1472, { cr: 1, cg: 0, cb: 0 }],
        ["FULL", 1664, { cr: 1, cg: 1, cb: 0 }],
    ] as const) {
        comps.push({ id: `RL_${sig}`, type: "resistor", value: "330", pins: [sig, `L_${sig}`], options: { x, y: cy } });
        comps.push({ id: `LED_${sig}`, type: "led", pins: [`L_${sig}`, "GND"], options: { ...color, x: x + 64, y: cy, vertical: true } });
    }

    text("TXT_MEM", "MEMORIA DE CELDAS (74HC74 síncronos)", 2368, 192, 18, "#ffff80");
    text("TXT_CTRL", "CONTROL DE TURNO / MCLK", 3400, 192, 18, "#ffff80");
    text("TXT_WINDET", "DETECCIÓN DE 3 EN RAYA / EMPATE", 3400, 768, 18, "#ffff80");
    comps.push({
        id: "CTRL", type: "subcircuit",
        pins: subcktPins(specs.TTT_GameCtrl, p => /^SEL_(\d)$/.test(p) ? `SEL_${p.slice(4)}` : p),
        options: { model: "TTT_GameCtrl", sy: specs.TTT_GameCtrl.sy, x: 3400, y: 288 },
    });
    comps.push({
        id: "WINDET", type: "subcircuit",
        pins: subcktPins(specs.TTT_WinDetect, p => p),
        options: { model: "TTT_WinDetect", sy: specs.TTT_WinDetect.sy, x: 3400, y: 832 },
    });

    text("TXT_L1", "CAPA 1 ANALÓGICA — 20 neuronas ocultas TL074 (367 trimpots + 1N4148 ReLU)", 384, 1712, 20, "#ffff80");
    text("TXT_L2", "CAPA 2 ANALÓGICA — 9 salidas TL074 (178 trimpots) + clamp BAT85 de ocupadas", 384, 6224, 20, "#ffff80");
    text("TXT_WTA", "LM339 Winner-Take-All + Prioridad 74HC", 1920, 6380, 18, "#ffff80");

    // Analog core below the board
    const yBase = 1920;
    for (let h = 0; h < w.H; h++) {
        const name = `TTT_HN_${h}`, sp = specs[name];
        comps.push({
            id: `HN${h}`, type: "subcircuit",
            pins: subcktPins(sp, p => p === "V1" ? `V1_${h}` : p === "H" ? `H_${h}` : /^([XO])(\d)$/.test(p) ? `${p[0]}_${p[1]}` : p),
            options: { model: name, sy: sp.sy, x: 384 + (h % 4) * 384, y: yBase + Math.floor(h / 4) * 864 },
        });
    }
    for (let j = 0; j < 9; j++) {
        const name = `TTT_OUT_${j}`, sp = specs[name];
        comps.push({
            id: `OUT${j}`, type: "subcircuit",
            pins: subcktPins(sp, p => p === "V2" ? `V2_${j}` : p === "OCC" ? `OCC_${j}` : /^H(\d+)$/.test(p) ? `H_${p.slice(1)}` : p),
            options: { model: name, sy: sp.sy, x: 384 + (j % 3) * 448, y: yBase + 4528 + Math.floor(j / 3) * 960 },
        });
    }
    comps.push({ id: "CAND", type: "subcircuit", pins: subcktPins(specs.TTT_CandGate, p => p), options: { model: "TTT_CandGate", sy: specs.TTT_CandGate.sy, x: 1888, y: yBase + 4528 } });
    comps.push({ id: "WTA", type: "subcircuit", pins: subcktPins(specs.TTT_WTA, p => p), options: { model: "TTT_WTA", sy: specs.TTT_WTA.sy, x: 1888, y: yBase + 5528 } });
    comps.push({
        id: "PRIO", type: "subcircuit",
        pins: (prio.externalPinOrder as string[]).map(p => /^C(\d)$/.test(p) ? `CAND_${p.slice(1)}` : /^SEL(\d)$/.test(p) ? `SEL_${p.slice(3)}` : p === "VCC" ? "+5V" : p),
        options: { model: "TTT_Priority9", sy: 9, x: 2432, y: yBase + 4528 },
    });
    for (let j = 0; j < 9; j++)
        comps.push({ id: `OUT_SEL${j}`, type: "logicOutput", pins: [`SEL_${j}`], options: { x: 2816, y: yBase + 4416 + j * 48 } });

    // Leave a clean left/top margin for the auto-routed global supply rails (+5V / +12V / -12V)
    // so their stubs never cross section titles or the first button column.
    for (const c of comps) {
        if (c.options && typeof c.options.x === "number") c.options.x += 96;
        if (c.options && typeof c.options.y === "number") c.options.y += 64;
    }

    const built = await buildFromNetlist({
        title: "Analog Neural Tic-Tac-Toe — Full Playable Board (invencible)",
        timeStep: 1e-5,
        view: { scale: 0.42, x: 64, y: 64 },
        supplies: { "+12V": 12, "-12V": -12, "+5V": 5 },
        decoupling: false,
        maxWireSpan: 640,
        allowSinglePinNets: ["VMAX", "VTH", "VMAX_RAW", ...Array.from({ length: w.H }, (_, h) => `V1_${h}`)],
        customChipModels: allModels,
        components: comps,
    });
    return { ...built, modelsXml: allModels, components: comps };
}

export interface PackedUnit {
    unit: string;
    block: string;
    use: string;
    pins: Record<string, { pin: number; net: string }>;
}
export interface PackedChip {
    ref: string;
    part: string;
    power: Record<number, string>;
    units: PackedUnit[];
    pinout: Record<number, string>;
}

const DIP_LAYOUTS: Record<string, { perChip: number; power: Record<number, string>; slots: Array<{ unit: string; roles: Record<string, number>; order: string[] }>; unusedTie?: string }> = {
    TL074CN: {
        perChip: 4, power: { 4: "+12V", 11: "-12V" },
        slots: [
            { unit: "A", roles: { OUT: 1, "IN-": 2, "IN+": 3 }, order: ["IN+", "IN-", "OUT"] },
            { unit: "B", roles: { OUT: 7, "IN-": 6, "IN+": 5 }, order: ["IN+", "IN-", "OUT"] },
            { unit: "C", roles: { OUT: 8, "IN-": 9, "IN+": 10 }, order: ["IN+", "IN-", "OUT"] },
            { unit: "D", roles: { OUT: 14, "IN-": 13, "IN+": 12 }, order: ["IN+", "IN-", "OUT"] },
        ],
    },
    LM339N: {
        perChip: 4, power: { 3: "+12V", 12: "-12V" },
        slots: [
            { unit: "A", roles: { OUT: 2, "IN-": 4, "IN+": 5 }, order: ["IN+", "IN-", "OUT"] },
            { unit: "B", roles: { OUT: 1, "IN-": 6, "IN+": 7 }, order: ["IN+", "IN-", "OUT"] },
            { unit: "C", roles: { OUT: 14, "IN-": 8, "IN+": 9 }, order: ["IN+", "IN-", "OUT"] },
            { unit: "D", roles: { OUT: 13, "IN-": 10, "IN+": 11 }, order: ["IN+", "IN-", "OUT"] },
        ],
    },
    "74HC00": quad2Layout(), "74HC08": quad2Layout(), "74HC32": quad2Layout(),
    "74HC11": {
        perChip: 3, power: { 7: "GND", 14: "+5V" }, unusedTie: "GND",
        slots: [
            { unit: "A", roles: { A: 1, B: 2, C: 13, Y: 12 }, order: ["A", "B", "C", "Y"] },
            { unit: "B", roles: { A: 3, B: 4, C: 5, Y: 6 }, order: ["A", "B", "C", "Y"] },
            { unit: "C", roles: { A: 9, B: 10, C: 11, Y: 8 }, order: ["A", "B", "C", "Y"] },
        ],
    },
    "74HC04": hexInvLayout(), "74HC14": hexInvLayout(),
    "74HC74": {
        perChip: 2, power: { 7: "GND", 14: "+5V" },
        slots: [
            { unit: "1", roles: { "/CLR": 1, D: 2, CLK: 3, "/PRE": 4, Q: 5, "/Q": 6 }, order: ["D", "CLK", "/CLR", "/PRE", "Q", "/Q"] },
            { unit: "2", roles: { D: 12, CLK: 11, "/CLR": 13, "/PRE": 10, Q: 9, "/Q": 8 }, order: ["D", "CLK", "/CLR", "/PRE", "Q", "/Q"] },
        ],
    },
};

function quad2Layout() {
    return {
        perChip: 4, power: { 7: "GND", 14: "+5V" }, unusedTie: "GND",
        slots: [
            { unit: "A", roles: { A: 1, B: 2, Y: 3 }, order: ["A", "B", "Y"] },
            { unit: "B", roles: { A: 4, B: 5, Y: 6 }, order: ["A", "B", "Y"] },
            { unit: "C", roles: { A: 9, B: 10, Y: 8 }, order: ["A", "B", "Y"] },
            { unit: "D", roles: { A: 12, B: 13, Y: 11 }, order: ["A", "B", "Y"] },
        ],
    };
}
function hexInvLayout() {
    return {
        perChip: 6, power: { 7: "GND", 14: "+5V" }, unusedTie: "GND",
        slots: [
            { unit: "A", roles: { A: 1, Y: 2 }, order: ["A", "Y"] },
            { unit: "B", roles: { A: 3, Y: 4 }, order: ["A", "Y"] },
            { unit: "C", roles: { A: 5, Y: 6 }, order: ["A", "Y"] },
            { unit: "D", roles: { A: 9, Y: 8 }, order: ["A", "Y"] },
            { unit: "E", roles: { A: 11, Y: 10 }, order: ["A", "Y"] },
            { unit: "F", roles: { A: 13, Y: 12 }, order: ["A", "Y"] },
        ],
    };
}

function packUnits(part: string, units: Array<Omit<PackedUnit, "unit">>, startIndex = 1, refPrefix = ""): PackedChip[] {
    const layout = DIP_LAYOUTS[part];
    if (!layout) throw new Error(`No DIP layout for ${part}`);
    const chips: PackedChip[] = [];
    for (let i = 0; i < units.length; i += layout.perChip) {
        const group = units.slice(i, i + layout.perChip);
        const pinout: Record<number, string> = { ...layout.power };
        const packedUnits: PackedUnit[] = group.map((u, k) => {
            const slot = layout.slots[k];
            const pins: PackedUnit["pins"] = {};
            for (const role of slot.order) {
                const pin = slot.roles[role];
                const net = u.pins[role]?.net ?? "GND";
                pins[role] = { pin, net };
                pinout[pin] = net;
            }
            return { ...u, unit: slot.unit, pins };
        });
        // Tie unused CMOS gate inputs so no input ever floats; leave unused outputs unconnected (NC)
        for (let k = group.length; k < layout.perChip; k++) {
            const slot = layout.slots[k];
            for (const [role, pin] of Object.entries(slot.roles)) {
                if (role === "Y" || role === "OUT" || role === "Q" || role === "/Q") { pinout[pin] = "NC"; continue; }
                if (part.startsWith("74HC")) pinout[pin] = layout.unusedTie ?? "GND";
                else if (part === "TL074CN") pinout[pin] = role === "IN+" ? "GND" : role === "IN-" ? `SPARE_FB_${chips.length + startIndex}` : `SPARE_FB_${chips.length + startIndex}`;
                else if (part === "LM339N") pinout[pin] = role === "IN+" ? "GND" : "+5V";
            }
        }
        chips.push({ ref: `${refPrefix}U${chips.length + startIndex}`, part, power: { ...layout.power }, units: packedUnits, pinout });
    }
    return chips;
}

/** Physical DIP-14 packing + exact BOM + complete trimpot, Rbal, passive & pin-by-pin wiring tables derived from the netlist. */
export async function buildTttHardwareTables() {
    const w = loadTttWeights();
    const { specs } = await buildTttModels(w);
    const prio = await getTttPriorityChip();
    const playable = await generateTttPlayable();
    const comps: any[] = (playable as any).components;

    const opUnits: Array<Omit<PackedUnit, "unit">> = [];
    const cmpUnits: Array<Omit<PackedUnit, "unit">> = [];
    const logicUnits: Record<string, Array<Omit<PackedUnit, "unit">>> = {
        "74HC74": [], "74HC11": [], "74HC08": [], "74HC32": [], "74HC04": [], "74HC14": [],
    };
    const resistors: Array<{ block: string; a: string; b: string; ohms: number; role: string }> = [];
    const capacitors: Array<{ block: string; a: string; b: string; farads: number; role: string }> = [];
    const diodes: Array<{ block: string; model: string; anode: string; cathode: string; role: string }> = [];
    const leds: Array<{ block: string; anode: string; cathode: string; color: string }> = [];
    const summerChipByName = new Map<string, { ic: string; unit: string; inPlusPin: number; inMinusPin: number; outPin: number }>();
    let seq = 0;

    const addLogic = (part: string, block: string, use: string, nets: Record<string, string>) => {
        const pins: PackedUnit["pins"] = {};
        for (const [role, net] of Object.entries(nets)) pins[role] = { pin: 0, net };
        logicUnits[part].push({ block, use, pins });
    };

    // Decompose wide AND/OR into real 2/3-input 74HC gates so every table entry is a physical gate
    const emitAnd = (block: string, ins: string[], out: string) => {
        if (ins.length === 2) { addLogic("74HC08", block, "AND2", { A: ins[0], B: ins[1], Y: out }); return; }
        if (ins.length === 3) { addLogic("74HC11", block, "AND3", { A: ins[0], B: ins[1], C: ins[2], Y: out }); return; }
        const id = ++seq;
        const groups: string[][] = [];
        for (let i = 0; i < ins.length; i += 3) groups.push(ins.slice(i, i + 3));
        const mids = groups.map((g, gi) => {
            const y = gi === groups.length - 1 && groups.length % 3 === 1 ? out : `${block}.AND${id}_${gi}`;
            while (g.length < 3) g.push("+5V");
            addLogic("74HC11", block, `AND3 (tree for ${out})`, { A: g[0], B: g[1], C: g[2], Y: y });
            return y;
        });
        if (mids.length === 1) return;
        emitAnd(block, mids, out);
    };
    const emitOr = (block: string, ins: string[], out: string) => {
        let level = [...ins];
        const id = ++seq;
        let lv = 0;
        while (level.length > 2) {
            const nxt: string[] = [];
            for (let i = 0; i < level.length; i += 2) {
                if (i + 1 < level.length) {
                    const last = level.length <= 3 && i + 2 >= level.length;
                    const y = last ? out : `${block}.OR${id}_L${lv}_${i >> 1}`;
                    addLogic("74HC32", block, `OR2 (tree for ${out})`, { A: level[i], B: level[i + 1], Y: y });
                    nxt.push(y);
                } else nxt.push(level[i]);
            }
            level = nxt; lv++;
        }
        addLogic("74HC32", block, ins.length === 2 ? "OR2" : `OR2 (tree for ${out})`, { A: level[0], B: level[1], Y: out });
    };

    const prioChips: PackedChip[] = prio.dipPinout.map((c: any) => ({
        ref: c.ref.replace(/^U_/, "U_PRIO_"),
        part: c.part,
        power: { 7: "GND", 14: "+5V" },
        units: [] as PackedUnit[],
        pinout: Object.fromEntries(Object.entries(c.pinout as Record<string, string>).map(([k, v]) => {
            const mapped = /^C(\d)$/.test(v) ? `CAND_${v.slice(1)}`
                : /^SEL(\d)$/.test(v) ? `SEL_${v.slice(1)}`
                : v === "VCC" || v === "+5V" ? "+5V" : v === "GND" ? "GND"
                : v === "NC" ? "NC" : `PRIO.${v}`;
            return [Number(k), mapped];
        })),
    }));

    for (const c of comps) {
        // Simulator-only dashboard LEDs (HR_*/HL_* 3x3 X/O/SEL board and RL_FULL/LED_FULL tie indicator)
        // are not part of the physical point-to-point build.
        if (/^(HR_|HL_)/.test(c.id) || c.id === "RL_FULL" || c.id === "LED_FULL") continue;
        const t = String(c.type).toLowerCase();
        const p: string[] = c.pins;
        if (t === "resistor") {
            const ohms = parseEngLocal(c.value);
            const role = c.id === "AI_RPD" ? "AI_MOVE pull-down" : c.id === "AI_RS" ? "AI_MOVE RC series"
                : c.id.startsWith("RPD_") ? "Button pull-down" : c.id.startsWith("RS_") ? "Button RC series"
                : c.id === "RST_PU" ? "Power-on /CLR pull-up" : c.id === "RST_RS" ? "Reset cap discharge limit" : "LED current limit";
            resistors.push({ block: c.id === "AI_RPD" || c.id === "AI_RS" ? "AI_MOVE" : c.id, a: p[0], b: p[1], ohms, role });
        } else if (t === "capacitor") {
            capacitors.push({ block: c.id === "AI_CD" ? "AI_MOVE" : c.id, a: p[0], b: p[1], farads: parseEngLocal(c.value), role: c.id === "CRST" ? "Power-on reset (~1ms /CLR low)" : c.id === "AI_CD" ? "AI_MOVE debounce" : "Button debounce" });
        } else if (t === "led") {
            leds.push({ block: c.id, anode: p[0], cathode: p[1], color: c.id === "LED_WIN_O" ? "red" : "green" });
        } else if (t === "invertingschmittelm") {
            const isAi = c.id.startsWith("AI_INV");
            addLogic("74HC14", isAi ? "AI_MOVE" : `BTN_${c.id.slice(4)}`, isAi ? `AI_MOVE Schmitt ${c.id.endsWith("1") ? "1" : "2"}` : "Button Schmitt inverter", { A: p[0], Y: p[1] });
        } else if (t === "subcircuit") {
            const model = c.options.model as string;
            if (model === "TTT_Priority9") continue; // packed above from synthesizer dipPinout
            const sp = specs[model];
            const resolve = (sig: string) => Object.hasOwn(sp.pinSigs, sig) ? p[sp.pins.indexOf(sp.pinSigs[sig])] : `${c.id}.${sig}`;
            let aIdx = 0;
            for (let ii = 0; ii < sp.items.length; ii++) {
                const it = sp.items[ii];
                const nets = it.sigs.map(resolve);
                switch (it.tag) {
                    case "a": {
                        if (model === "TTT_WTA" && aIdx >= 2) {
                            const j = aIdx - 2;
                            const asItem = sp.items[ii + 1];
                            const ocNet = resolve(asItem.sigs[0]);
                            cmpUnits.push({ block: "WTA", use: `LM339 ch ${j}: WIN_${j} = (V2_${j} >= VTH)`, pins: { "IN+": { pin: 0, net: nets[1] }, "IN-": { pin: 0, net: nets[0] }, OUT: { pin: 0, net: ocNet } } });
                        } else {
                            const use = model.startsWith("TTT_HN_")
                                ? (aIdx === 0 ? `L1 summer H${c.id.slice(2)} (V1)` : `ReLU follower H${c.id.slice(2)} buffer`)
                                : model.startsWith("TTT_OUT_") ? `L2 summer OUT${c.id.slice(3)} (V2)`
                                : aIdx === 0 ? "VMAX buffer follower" : "VTH buffer follower";
                            opUnits.push({ block: c.id, use, pins: { "IN+": { pin: 0, net: nets[1] }, "IN-": { pin: 0, net: nets[0] }, OUT: { pin: 0, net: nets[2] } } });
                        }
                        aIdx++;
                        break;
                    }
                    case "as": break; // open-collector output stage of the LM339 channel above
                    case "r": {
                        const ohms = Number(it.attrs.r);
                        if (ohms === 1e6 || ohms === 1e5) break; // simulation-only supply bleeder
                        const role = ohms === w.rf1Ohms ? "Rf1 feedback" : ohms === w.rf2Ohms && model.startsWith("TTT_OUT") ? "Rf2 feedback"
                            : ohms === 22000 ? "WTA diode-OR pull-down to -12V" : ohms === 10000 && model === "TTT_WTA" ? (nets[0] === "+5V" ? "WIN pull-up to +5V" : "LM339 OC isolation")
                            : ohms === 1000 ? "Occupied clamp into L2 IN-" : ohms === 4700 ? "ReLU pull-down" : ohms === 330 ? "LED series" : "Rbal gain/bias balance (E96 1%)";
                        resistors.push({ block: c.id, a: nets[0], b: nets[1], ohms, role });
                        break;
                    }
                    case "d":
                        diodes.push({
                            block: c.id, model: String(it.attrs.mo), anode: nets[0], cathode: nets[1],
                            role: it.attrs.mo === "1N4148" ? (model.startsWith("TTT_HN") ? "ReLU half-wave" : "WTA max / threshold drop") : (model === "TTT_WTA" ? "WIN negative clamp (74HC protection)" : "Symmetric op-amp input anti-backfeed clamp"),
                        });
                        break;
                    case "LED":
                        leds.push({ block: c.id, anode: nets[0], cathode: nets[1], color: Number(it.attrs.cr) > 0.5 ? "red (O)" : "green (X)" });
                        break;
                    case "I": addLogic("74HC04", c.id, "Inverter", { A: nets[0], Y: nets[1] }); break;
                    case "And": emitAnd(c.id, nets.slice(0, -1), nets[nets.length - 1]); break;
                    case "Or": emitOr(c.id, nets.slice(0, -1), nets[nets.length - 1]); break;
                    case "DFlipFlop":
                        addLogic("74HC74", c.id, "Cell state latch", { D: nets[0], CLK: nets[3], "/CLR": nets[4], "/PRE": nets[5], Q: nets[1], "/Q": nets[2] });
                        break;
                    case "pt": break; // counted from w.pots below
                }
            }
        }
    }

    // Pack analog ICs: U1..U10 = layer 1 (2 neurons per TL074), U11..U13 = layer 2 + WTA buffers; U14..U16 = LM339
    const opAmpChips = packUnits("TL074CN", opUnits, 1);
    const comparatorChips = packUnits("LM339N", cmpUnits, opAmpChips.length + 1);
    let nextU = opAmpChips.length + comparatorChips.length + 1;
    const logicChips: PackedChip[] = [];
    for (const [part, units] of Object.entries(logicUnits)) {
        const packed = packUnits(part, units, nextU);
        logicChips.push(...packed);
        nextU += packed.length;
    }
    for (const pc of prioChips) {
        pc.ref = `U${nextU++}`;
        const outPins = pc.part === "74HC04" ? new Set([2, 4, 6, 8, 10, 12]) : new Set([3, 6, 8, 11]);
        for (let pin = 1; pin <= 14; pin++) {
            if (pc.pinout[pin] === undefined) pc.pinout[pin] = outPins.has(pin) ? "NC" : "GND";
        }
    }
    const allChips: PackedChip[] = [...opAmpChips, ...comparatorChips, ...logicChips, ...prioChips];

    for (const chip of opAmpChips) {
        for (const u of chip.units) {
            const m = u.use.match(/^(L[12]_[^_]+)/);
            const sumName = u.use.startsWith("L1 summer") ? w.summers[Number(u.block.slice(2))]?.name
                : u.use.startsWith("L2 summer") ? w.summers[w.H + Number(u.block.slice(3))]?.name : null;
            if (sumName) summerChipByName.set(sumName, {
                ic: chip.ref, unit: u.unit,
                inPlusPin: u.pins["IN+"].pin, inMinusPin: u.pins["IN-"].pin, outPin: u.pins.OUT.pin,
            });
            void m;
        }
    }

    // Aggregate BOM deterministically from the walked physical netlist
    const bomMap = new Map<string, { item: string; qty: number; notes: string }>();
    const bump = (item: string, qty: number, notes: string) => {
        const e = bomMap.get(item);
        if (e) e.qty += qty; else bomMap.set(item, { item, qty, notes });
    };
    for (const chip of allChips) {
        const analog = chip.part === "TL074CN" || chip.part === "LM339N";
        bump(`${chip.part} DIP-14`, 1, analog ? "2x 100nF decoupling (pin V+ to GND and pin V- to GND)" : "1x 100nF decoupling (pin 14 to pin 7)");
    }
    bump("Bourns 3296W-1-103 10k 25-turn trimpot", Number(w.stats.pots10k), "Rheostat mode: jumper wiper (pin 2) to pin 3; measure pins 1-2 with DMM, power OFF");
    bump("Bourns 3296W-1-104 100k 25-turn trimpot", Number(w.stats.pots100k), "Rheostat mode: jumper wiper (pin 2) to pin 3; measure pins 1-2 with DMM, power OFF");
    const resGroups = new Map<number, typeof resistors>();
    for (const r of resistors) {
        const g = resGroups.get(r.ohms) ?? [];
        g.push(r); resGroups.set(r.ohms, g);
    }
    for (const [ohms, list] of [...resGroups.entries()].sort((a, b) => a[0] - b[0])) {
        const isRbal = list.some(r => r.role.startsWith("Rbal"));
        const roles = [...new Set(list.map(r => r.role))].join("; ");
        bump(`Resistor ${formatOhms(ohms)} ${isRbal || ohms === w.rf1Ohms || ohms === w.rf2Ohms || ohms === 1000 ? "1% metal-film (E96)" : "1% metal-film"}`, list.length, roles);
    }
    for (const model of ["1N4148", "BAT85"]) {
        const list = diodes.filter(d => d.model === model);
        bump(model === "1N4148" ? "1N4148 small-signal diode (single batch)" : "BAT85 Schottky diode", list.length, [...new Set(list.map(d => d.role))].join("; "));
    }
    bump("Capacitor 100nF X7R ceramic", capacitors.filter(c => Math.abs(c.farads - 1e-7) < 1e-12).length + opAmpChips.length * 2 + comparatorChips.length * 2 + logicChips.length + prioChips.length,
        "1x power-on reset (CRST) + 2 per analog DIP (V+/V-) + 1 per logic DIP");
    bump("Capacitor 1uF film/X7R (>=16V)", capacitors.filter(c => Math.abs(c.farads - 1e-6) < 1e-12).length, "Debounce on 9 cell buttons + AI_MOVE button");
    bump("Capacitor 10uF / 25V electrolytic", 6, "Bulk decoupling at +12V, -12V, +5V entry points (2 each)");
    bump("LED 3mm/5mm green", leds.filter(l => l.color.includes("green")).length, "9 cell X indicators + WIN_X status");
    bump("LED 3mm/5mm red", leds.filter(l => !l.color.includes("green")).length, "9 cell O indicators + WIN_O status");
    bump("Momentary NO pushbutton", 11, "9 cell buttons (SW0..SW8) + RESET + AI_MOVE");
    bump("SPDT toggle switch", 1, "AI_IS_X: common to AI_IS_X net, throws to +5V (AI=X) and GND (AI=O)");
    bump("L7805 +5V regulator (TO-220) + heatsink", 1, "+12V -> +5V for 74HC logic, bias pots and LEDs; 100nF in + 10uF out");
    bump("Regulated dual supply +12V / -12V (>= 500 mA/rail)", 1, "Common star GND. NEVER tie -12V to GND.");

    const potsDetailed = w.pots.map(p => {
        const loc = summerChipByName.get(p.summer);
        return {
            ...p, formatted: formatOhms(p.ohms),
            ic: loc?.ic ?? "?", icUnit: loc?.unit ?? "?",
            summerInputPin: p.polarity === "+" ? loc?.inPlusPin : loc?.inMinusPin,
            summerOutPin: loc?.outPin,
            connection: `${p.input} -> [pin 1 .. wiper=pin 2+3] -> ${loc?.ic} pin ${p.polarity === "+" ? loc?.inPlusPin : loc?.inMinusPin} (${p.summer} ${p.polarity === "+" ? "IN+" : "IN-"})`,
        };
    });

    return {
        stats: w.stats,
        hardware: w.hardware,
        totals: {
            dipIcs: allChips.length,
            tl074: opAmpChips.length, lm339: comparatorChips.length,
            logicDips: logicChips.length + prioChips.length,
            resistors: resistors.length, capacitorsExclDecoupling: capacitors.length,
            diodes1N4148: diodes.filter(d => d.model === "1N4148").length,
            diodesBAT85: diodes.filter(d => d.model === "BAT85").length,
            leds: leds.length, trimpots: w.pots.length,
        },
        bomSummary: [...bomMap.values()],
        chips: allChips,
        opAmpChips, comparatorChips, logicChips, priorityChips: prioChips,
        balanceResistors: w.summers.map(s => {
            const loc = summerChipByName.get(s.name);
            return {
                summer: s.name, ic: loc?.ic, unit: loc?.unit,
                pin: s.rbalSide === "IN+" ? loc?.inPlusPin : loc?.inMinusPin,
                from: `${loc?.ic} pin ${s.rbalSide === "IN+" ? loc?.inPlusPin : loc?.inMinusPin} (${s.rbalSide})`, to: "GND",
                exactOhms: s.rbalExactOhms, e96Ohms: s.rbalE96Ohms,
                formatted: s.rbalE96Ohms ? formatOhms(s.rbalE96Ohms) : "open (>=10M)",
                gainErrorPct: +s.gainErrorPct.toFixed(4),
            };
        }),
        resistors, capacitors, diodes, leds,
        pots: potsDetailed,
        potsByLayer: {
            layer1: potsDetailed.filter(p => p.layer === 1),
            layer2: potsDetailed.filter(p => p.layer === 2),
        },
        buildNotes: [
            "1. Rbal and Rf resistors MUST be 1% E96 metal-film: they set exact differential gain AND cancel common-mode offset. 5% E24 values cause suboptimal moves.",
            "2. Wire every trimpot as a fail-safe rheostat (wiper pin 2 jumpered to end pin 3). Power OFF, adjust between pin 1 and wiper with a 4.5-digit DMM to 'ohms' (+/-1% verified by Monte Carlo).",
            "3. Use 1N4148 diodes from ONE batch for all 20 ReLU + 10 WTA diodes so Vf tracks together (audited 0.50V..0.68V; measured in SPICE 0.577V..0.595V).",
            "4. LM339 MUST run from +12V (pin 3) and -12V (pin 12) because V2/VTH swing to -10.5V. NEVER omit the 10k OC series + 10k pull-up to +5V + BAT85 clamp on every WIN_j output.",
            "5. Every layer-1 hidden neuron uses 2 op-amps: differential summer (V1) + unity-gain JFET follower buffering H. The buffer isolates H from back-feed of saturated layer-2 summers (proven 64/64 SPICE boards optimal).",
            "6. Synchronous MCLK: all 18 cell DFFs share one master move clock from CTRL; selection is on D (D_X = X | (SET_X & /Q_O & /LOCK)). Never gate MCLK with combinational SEL lines.",
            "7. Power-on self-test (empty board after POR): all X/O LEDs off; V2_8 ~ +1.19V (max), VMAX ~ +0.62V, VTH ~ +0.04V; WIN_{2,4,6,8} = +5V; SEL_2 = +5V and all other SEL_j = 0V.",
        ],
    };
}

function parseEngLocal(v: string | number): number {
    if (typeof v === "number") return v;
    const m = String(v).trim().match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Zµ]*)$/i);
    if (!m) return Number(v) || 0;
    const mult: Record<string, number> = { "": 1, k: 1e3, meg: 1e6, m: 1e-3, u: 1e-6, "µ": 1e-6, n: 1e-9, p: 1e-12 };
    return parseFloat(m[1]) * (mult[m[2].toLowerCase()] ?? 1);
}

/** Curated + random board set for real-engine SPICE verification. */
export function sampleTttBoards(count = 24, seed = 42): Array<{ board: Board; ai: 1 | -1; tag: string }> {
    const all = enumerateDecisionStates();
    const curated: Array<{ board: Board; ai: 1 | -1; tag: string }> = [
        { board: [0, 0, 0, 0, 0, 0, 0, 0, 0], ai: 1, tag: "empty board (AI as X)" },
        { board: [0, 0, 0, 0, 1, 0, 0, 0, 0], ai: -1, tag: "human center opening (AI as O)" },
        { board: [1, 0, 0, 0, 0, 0, 0, 0, 0], ai: -1, tag: "human corner opening (AI as O)" },
        { board: [0, 1, 0, 0, 0, 0, 0, 0, 0], ai: -1, tag: "human edge opening (AI as O)" },
        { board: [1, 1, 0, 0, -1, 0, -1, 0, 0], ai: 1, tag: "X immediate win at 2" },
        { board: [1, 1, 0, 0, -1, 0, 0, 0, -1], ai: -1, tag: "O must block X at 2" },
        { board: [1, 0, 0, 0, -1, 0, 0, 0, 1], ai: -1, tag: "double corner trap defense" },
    ];
    let s = seed >>> 0;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const out = [...curated];
    while (out.length < count) {
        const st = all[Math.floor(rnd() * all.length)];
        out.push({ board: st.board, ai: st.ai, tag: `random_${out.length}` });
    }
    return out;
}

/** Load generated analog-core XML into CircuitJS1 MNA engine and verify real SPICE 1N4148/TL074/PotElm/LM339 behavior. */
export async function verifyTttCoreInEngine(xml?: string, count = 24) {
    const t0 = Date.now();
    const core = xml ? null : await generateTttAnalogCore();
    const circuitXml = xml ?? core!.xml;
    if (core && !core.routingVerified)
        throw new Error("Analog core routing verification failed: " + JSON.stringify(core.issues.filter(i => i.severity === "error").slice(0, 5)));
    const hc = await HeadlessCircuit.load(circuitXml);
    hc.analyze({ reset: true, timeStep: 1e-5 });
    // Initialize logic inputs deterministically to 0
    for (let j = 0; j < 9; j++) { hc.setInput(`X_${j}`, 0); hc.setInput(`O_${j}`, 0); }
    hc.simulate({ duration: 2e-3, samples: 1, reset: false, probes: ["VMAX", "VTH"] });

    const w = loadTttWeights();
    const probes = [
        ...Array.from({ length: w.H }, (_, h) => `V1_${h}`),
        ...Array.from({ length: w.H }, (_, h) => `H_${h}`),
        ...Array.from({ length: 9 }, (_, j) => `V2_${j}`),
        "VMAX", "VTH", "VMAX_RAW",
        ...Array.from({ length: 9 }, (_, j) => `WIN_${j}`),
        ...Array.from({ length: 9 }, (_, j) => `SEL_${j}`),
    ];
    const cases = sampleTttBoards(count);
    const results: any[] = [];
    let passed = 0;
    let maxAbsV1 = 0;
    let vfMin = Infinity, vfMax = -Infinity;
    for (const c of cases) {
        for (let j = 0; j < 9; j++) {
            hc.setInput(`X_${j}`, c.board[j] === 1 ? 1 : 0);
            hc.setInput(`O_${j}`, c.board[j] === -1 ? 1 : 0);
        }
        // Same-timestamp actions -> analyze once, then settle analog + digital propagation (~10 gate levels @ 1e-5s -> 5ms sim)
        hc.analyze({ reset: false });
        const sim = hc.simulate({ duration: 5e-3, samples: 1, reset: false, probes });
        const vals = sim.samples[sim.samples.length - 1].values;
        const sel = Array.from({ length: 9 }, (_, j) => (vals[`SEL_${j}`] > 2.5 ? j : -1)).filter(j => j >= 0);
        const wins = Array.from({ length: 9 }, (_, j) => (vals[`WIN_${j}`] > 2.5 ? j : -1)).filter(j => j >= 0);
        const opt = optimalMoves([...c.board], c.ai);
        const vfBoard = Math.max(0.5, Math.min(0.68, +(vals.VMAX - vals.VTH).toFixed(4)));
        const math = predictTtt(c.board, c.ai, { vf: vfBoard });
        for (let h = 0; h < w.H; h++) {
            const v1 = vals[`V1_${h}`], hv = vals[`H_${h}`];
            maxAbsV1 = Math.max(maxAbsV1, Math.abs(v1));
            if (hv > 0.15) {
                const vfEff = v1 - hv;
                vfMin = Math.min(vfMin, vfEff); vfMax = Math.max(vfMax, vfEff);
            }
        }
        const ok = sel.length === 1 && opt.includes(sel[0]);
        if (ok) passed++;
        results.push({
            tag: c.tag, board: c.board, ai: c.ai === 1 ? "X" : "O",
            engineSelected: sel, mathSelected: math.selected, optimalMoves: opt,
            engineInWindow: wins, mathInWindow: math.inWindow.map((b, j) => (b ? j : -1)).filter(j => j >= 0),
            vmaxV: +vals.VMAX.toFixed(4), vthV: +vals.VTH.toFixed(4), measuredVfV: vfBoard,
            v2: Array.from({ length: 9 }, (_, j) => +vals[`V2_${j}`].toFixed(3)),
            optimal: ok,
            stopMessage: sim.diagnostics.stopMessage,
        });
    }
    return {
        passed: passed === cases.length,
        casesPassed: passed,
        casesTotal: cases.length,
        routingVerified: xml ? undefined : core!.routingVerified,
        expectedNetCount: xml ? undefined : core!.expectedNetCount,
        actualNodeCount: xml ? undefined : core!.actualNodeCount,
        maxAbsV1V: +maxAbsV1.toFixed(4),
        measuredReluDiodeDropRangeV: [+vfMin.toFixed(4), +vfMax.toFixed(4)],
        elapsedMs: Date.now() - t0,
        results,
    };
}
