/**
 * Boolean expression / truth-table -> real 74HC custom IC synthesizer.
 *
 * Pipeline:
 *   expression(s) or truth table
 *     -> exact Quine-McCluskey prime implicants + Petrick minimum cover (multi-output sharing)
 *     -> 2-input NAND (74HC00) + inverter (74HC04) technology mapping with DIP-14 pin assignment
 *     -> CircuitJS1 <ccm> gate-level custom chip + <clm> custom-logic model + ready-to-run <cir> testbench
 *     -> exhaustive verification of ALL 2^N input vectors in the real CircuitJS1 engine.
 */
import { HeadlessCircuit } from "./engine";
import { buildRealWorldReport } from "./parts-db";

type Bit = 0 | 1 | 2; // 0, 1, don't-care

// ---------- Expression parser (recursive descent) ----------
interface Token { kind: "id" | "const" | "op" | "lp" | "rp" | "not"; text: string; }

function tokenize(src: string): Token[] {
    const tokens: Token[] = [];
    let i = 0;
    while (i < src.length) {
        const ch = src[i];
        if (/\s/.test(ch)) { i++; continue; }
        if (ch === "(") { tokens.push({ kind: "lp", text: ch }); i++; continue; }
        if (ch === ")") { tokens.push({ kind: "rp", text: ch }); i++; continue; }
        if (ch === "!" || ch === "~" || ch === "/") { tokens.push({ kind: "not", text: ch }); i++; continue; }
        if (ch === "'") { tokens.push({ kind: "op", text: "'" }); i++; continue; }
        if ("&|^+*·".includes(ch)) { tokens.push({ kind: "op", text: ch }); i++; continue; }
        if (ch === "0" || ch === "1") {
            // single-digit constant only if not part of an identifier like A1
            const prev = src[i - 1] ?? " ";
            const next = src[i + 1] ?? " ";
            if (!/[A-Za-z0-9_]/.test(prev) && !/[A-Za-z0-9_]/.test(next)) {
                tokens.push({ kind: "const", text: ch }); i++; continue;
            }
        }
        const m = src.slice(i).match(/^[A-Za-z_][A-Za-z0-9_]*/);
        if (m) {
            const w = m[0];
            const up = w.toUpperCase();
            if (up === "NOT") tokens.push({ kind: "not", text: w });
            else if (up === "AND") tokens.push({ kind: "op", text: "&" });
            else if (up === "OR") tokens.push({ kind: "op", text: "|" });
            else if (up === "XOR") tokens.push({ kind: "op", text: "^" });
            else if (up === "NAND") tokens.push({ kind: "op", text: "nand" });
            else if (up === "NOR") tokens.push({ kind: "op", text: "nor" });
            else tokens.push({ kind: "id", text: w });
            i += w.length;
            continue;
        }
        throw new Error(`Unexpected character "${ch}" in boolean expression "${src}"`);
    }
    return tokens;
}

type Ast =
    | { t: "const"; v: 0 | 1 }
    | { t: "var"; name: string }
    | { t: "not"; a: Ast }
    | { t: "and" | "or" | "xor" | "nand" | "nor"; a: Ast; b: Ast };

function parseExpression(src: string): { ast: Ast; vars: string[] } {
    const toks = tokenize(src);
    let pos = 0;
    const vars: string[] = [];
    const peek = () => toks[pos];
    const take = () => toks[pos++];
    const parseOr = (): Ast => {
        let left = parseXor();
        while (peek()?.text === "|") { take(); left = { t: "or", a: left, b: parseXor() }; }
        return left;
    };
    const parseXor = (): Ast => {
        let left = parseAnd();
        while (peek()?.text === "^") { take(); left = { t: "xor", a: left, b: parseAnd() }; }
        return left;
    };
    const parseAnd = (): Ast => {
        let left = parseUnary();
        while (true) {
            const tk = peek();
            if (!tk) break;
            if (tk.text === "&" || tk.text === "*" || tk.text === "·") { take(); left = { t: "and", a: left, b: parseUnary() }; }
            else if (tk.text === "nand" || tk.text === "nor") { take(); left = { t: tk.text as "nand" | "nor", a: left, b: parseUnary() }; }
            else if (tk.kind === "lp" || tk.kind === "not" || tk.kind === "id" || tk.kind === "const") {
                // implicit AND (juxtaposition), e.g. "AB'" — only if single-char ids? Require explicit op for multi-char ids
                if (tk.kind === "id" && tk.text.length > 1) break;
                left = { t: "and", a: left, b: parseUnary() };
            } else break;
        }
        return left;
    };
    const parseUnary = (): Ast => {
        const tk = peek();
        if (!tk) throw new Error(`Unexpected end of expression "${src}"`);
        let node: Ast;
        if (tk.kind === "not") { take(); node = { t: "not", a: parseUnary() }; }
        else if (tk.kind === "lp") {
            take(); node = parseOr();
            if (take()?.kind !== "rp") throw new Error(`Missing closing parenthesis in "${src}"`);
        } else if (tk.kind === "const") { take(); node = { t: "const", v: Number(tk.text) as 0 | 1 }; }
        else if (tk.kind === "id") {
            take(); node = { t: "var", name: tk.text };
            if (!vars.includes(tk.text)) vars.push(tk.text);
        } else throw new Error(`Unexpected token "${tk.text}" in "${src}"`);
        while (peek()?.text === "'") { take(); node = { t: "not", a: node }; }
        return node;
    };
    const ast = parseOr();
    if (pos < toks.length) throw new Error(`Trailing token "${toks[pos].text}" in "${src}"`);
    return { ast, vars };
}

function evalAst(ast: Ast, env: Record<string, 0 | 1>): 0 | 1 {
    switch (ast.t) {
        case "const": return ast.v;
        case "var": return env[ast.name] ?? 0;
        case "not": return evalAst(ast.a, env) ? 0 : 1;
        case "and": return (evalAst(ast.a, env) & evalAst(ast.b, env)) as 0 | 1;
        case "or": return (evalAst(ast.a, env) | evalAst(ast.b, env)) as 0 | 1;
        case "xor": return (evalAst(ast.a, env) ^ evalAst(ast.b, env)) as 0 | 1;
        case "nand": return (evalAst(ast.a, env) & evalAst(ast.b, env)) ? 0 : 1;
        case "nor": return (evalAst(ast.a, env) | evalAst(ast.b, env)) ? 0 : 1;
    }
}

// ---------- Quine-McCluskey + Petrick ----------
interface Implicant { value: number; mask: number; } // mask bit=1 means "-" (eliminated var)

function countBits(x: number): number {
    let c = 0;
    while (x) { x &= x - 1; c++; }
    return c;
}

function implicantToSOP(imp: Implicant, vars: string[]): string {
    if (imp.mask === (1 << vars.length) - 1) return "1";
    const lits: string[] = [];
    for (let i = 0; i < vars.length; i++) {
        const bit = 1 << (vars.length - 1 - i);
        if (imp.mask & bit) continue;
        lits.push((imp.value & bit) ? vars[i] : `!${vars[i]}`);
    }
    return lits.join(" & ");
}

function minimizeSOP(onSet: number[], dcSet: number[], nVars: number): Implicant[] {
    if (onSet.length === 0) return [];
    const fullMask = (1 << nVars) - 1;
    let current: Implicant[] = [...new Set([...onSet, ...dcSet])].map(v => ({ value: v, mask: 0 }));
    const primes = new Map<string, Implicant>();
    while (current.length > 0) {
        const used = new Set<string>();
        const next = new Map<string, Implicant>();
        for (let i = 0; i < current.length; i++) {
            for (let j = i + 1; j < current.length; j++) {
                const a = current[i], b = current[j];
                if (a.mask !== b.mask) continue;
                const diff = (a.value ^ b.value) & ~a.mask & fullMask;
                if (diff === 0 || (diff & (diff - 1)) !== 0) continue;
                used.add(`${a.value}/${a.mask}`);
                used.add(`${b.value}/${b.mask}`);
                const comb = { value: a.value & ~diff, mask: a.mask | diff };
                next.set(`${comb.value}/${comb.mask}`, comb);
            }
        }
        for (const imp of current) {
            if (!used.has(`${imp.value}/${imp.mask}`)) primes.set(`${imp.value}/${imp.mask}`, imp);
        }
        current = [...next.values()];
    }
    const primeList = [...primes.values()];
    // Chart: minterm -> primes covering it
    const chart = new Map<number, number[]>();
    onSet.forEach((m, mi) => {
        const cov: number[] = [];
        primeList.forEach((p, pi) => { if (((m ^ p.value) & ~p.mask & fullMask) === 0) cov.push(pi); });
        chart.set(mi, cov);
    });
    const chosen = new Set<number>();
    // Essential primes
    for (const [mi, cov] of chart.entries()) {
        if (cov.length === 1) chosen.add(cov[0]);
    }
    const covered = new Set<number>();
    const markCovered = () => {
        covered.clear();
        onSet.forEach((m, mi) => {
            for (const pi of chosen) {
                const p = primeList[pi];
                if (((m ^ p.value) & ~p.mask & fullMask) === 0) { covered.add(mi); break; }
            }
        });
    };
    markCovered();
    const remaining = onSet.map((_, mi) => mi).filter(mi => !covered.has(mi));
    if (remaining.length === 0) return [...chosen].map(pi => primeList[pi]);

    // Petrick's method (exact minimum-literal, then minimum-term cover)
    let products: Set<number>[][] = remaining.map(mi => chart.get(mi)!.filter(pi => !chosen.has(pi)).map(pi => new Set<number>([pi])));
    let acc: Set<number>[] = [new Set<number>()];
    for (const terms of products) {
        const nextAcc: Set<number>[] = [];
        for (const s of acc) {
            for (const t of terms) {
                const u = new Set(s);
                for (const x of t) u.add(x);
                nextAcc.push(u);
            }
        }
        // Prune supersets
        const pruned: Set<number>[] = [];
        for (const cand of nextAcc) {
            if (!pruned.some(p => [...p].every(x => cand.has(x)))) {
                for (let k = pruned.length - 1; k >= 0; k--) {
                    if ([...cand].every(x => pruned[k].has(x))) pruned.splice(k, 1);
                }
                pruned.push(cand);
            }
        }
        acc = pruned;
        if (acc.length > 20000) {
            // Guard for huge tables: sort by cost and keep best 2000
            acc.sort((a, b) => a.size - b.size);
            acc = acc.slice(0, 2000);
        }
    }
    const litCost = (s: Set<number>) => [...s].reduce((sum, pi) => sum + (nVars - countBits(primeList[pi].mask)), 0);
    acc.sort((a, b) => (litCost(a) - litCost(b)) || (a.size - b.size));
    for (const pi of acc[0]) chosen.add(pi);
    return [...chosen].sort((a, b) => a - b).map(pi => primeList[pi]);
}

// ---------- NAND/NOT gate netlist ----------
interface GateInst {
    id: string;
    kind: "NAND2" | "NOT" | "XOR_CONST0" | "NAND_CONST1";
    in: string[]; // signal names
    out: string;
    chipRef?: string;
    pins?: Record<number, string>; // DIP pin -> signal
}

export interface SynthInput {
    name: string;
    /** Ordered input names. If omitted with expressions, discovered in first-seen order. */
    inputs?: string[];
    /** Output expressions, e.g. { SUM: "A ^ B ^ CIN", COUT: "(A & B) | (CIN & (A ^ B))" } or ["Y = A & !B"]. */
    expressions?: Record<string, string> | string[];
    /** Optional explicit truth table: rows of { in: "010" | [0,1,0], out: { Y: 1 | "-" } }. Overrides expressions. */
    truthTable?: Array<{ in: string | number[]; out: Record<string, 0 | 1 | "-" | "x" | "X" | "?" | number | string> }>;
    /** Exhaustively simulate all 2^N vectors (default true for N<=10). */
    verify?: boolean;
    /** Also return the unpacked flat <cir> schematic showing every 74HC gate (default true). */
    includeFlatSchematic?: boolean;
}

const xmlEscape = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function synthesizeChip(spec: SynthInput) {
    // 1. Determine inputs & outputs + truth table
    const exprMap: Record<string, string> = {};
    if (Array.isArray(spec.expressions)) {
        for (const line of spec.expressions) {
            const idx = line.indexOf("=");
            if (idx < 0) throw new Error(`Expression "${line}" must be of form "OUT = <expr>"`);
            exprMap[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
        }
    } else if (spec.expressions) {
        Object.assign(exprMap, spec.expressions);
    }
    const parsedExprs: Record<string, Ast> = {};
    const discoveredVars: string[] = [];
    for (const [out, src] of Object.entries(exprMap)) {
        const { ast, vars } = parseExpression(src);
        parsedExprs[out] = ast;
        for (const v of vars) if (!discoveredVars.includes(v)) discoveredVars.push(v);
    }
    const inputs = spec.inputs?.length ? [...spec.inputs] : discoveredVars;
    const outputs = spec.truthTable?.length
        ? Object.keys(spec.truthTable[0].out)
        : Object.keys(exprMap);
    if (inputs.length === 0 || outputs.length === 0)
        throw new Error("Provide boolean expressions or a truth table with at least 1 input and 1 output.");
    if (inputs.length > 12)
        throw new Error("Maximum 12 inputs supported by exact truth-table synthesis (use a hierarchical design for wider buses).");

    const nRows = 1 << inputs.length;
    const table: Bit[][] = Array.from({ length: nRows }, () => new Array(outputs.length).fill(0));
    if (spec.truthTable?.length) {
        for (const row of spec.truthTable) {
            const bits = typeof row.in === "string" ? row.in.trim().split("").map(Number) : row.in.map(Number);
            if (bits.length !== inputs.length) throw new Error(`Truth-table row "${row.in}" has ${bits.length} bits, expected ${inputs.length}.`);
            let idx = 0;
            for (const b of bits) idx = (idx << 1) | (b ? 1 : 0);
            outputs.forEach((o, oi) => {
                const v = row.out[o];
                table[idx][oi] = (v === 0 || v === "0") ? 0 : (v === 1 || v === "1") ? 1 : 2;
            });
        }
    } else {
        for (let r = 0; r < nRows; r++) {
            const env: Record<string, 0 | 1> = {};
            inputs.forEach((v, i) => { env[v] = ((r >> (inputs.length - 1 - i)) & 1) as 0 | 1; });
            outputs.forEach((o, oi) => { table[r][oi] = evalAst(parsedExprs[o], env); });
        }
    }

    // 2. Minimize each output + share identical product terms across outputs
    const outPrimes: Implicant[][] = [];
    const minimizedSOP: Record<string, string> = {};
    outputs.forEach((o, oi) => {
        const on: number[] = [], dc: number[] = [];
        for (let r = 0; r < nRows; r++) {
            if (table[r][oi] === 1) on.push(r);
            else if (table[r][oi] === 2) dc.push(r);
        }
        if (on.length === 0) {
            outPrimes.push([]);
            minimizedSOP[o] = "0";
            return;
        }
        if (on.length + dc.length === nRows) {
            outPrimes.push([{ value: 0, mask: nRows - 1 }]);
            minimizedSOP[o] = "1";
            return;
        }
        const primes = minimizeSOP(on, dc, inputs.length);
        outPrimes.push(primes);
        minimizedSOP[o] = primes.map(p => implicantToSOP(p, inputs)).map(s => s.includes("&") ? `(${s})` : s).join(" | ");
    });

    // 3. Multi-level technology mapping: iterative XOR/XNOR factoring + shared 2-input NAND (74HC00) / NOT (74HC04)
    const gates: GateInst[] = [];
    let gateSeq = 0;
    const compMap = new Map<string, string>(); // sig <-> !sig

    const addGate = (kind: GateInst["kind"], ins: string[]): string => {
        const keyIns = kind === "NAND2" ? [...ins].sort() : ins;
        const existing = gates.find(g => g.kind === kind && g.in.length === keyIns.length && g.in.every((x, i) => x === keyIns[i]));
        if (existing) return existing.out;
        const id = `G${++gateSeq}`;
        const out = `n_${id}`;
        gates.push({ id, kind, in: keyIns, out });
        return out;
    };
    const invert = (sig: string): string => {
        const known = compMap.get(sig);
        if (known) return known;
        const out = addGate("NOT", [sig]);
        compMap.set(sig, out);
        compMap.set(out, sig);
        return out;
    };
    const const0 = () => addGate("XOR_CONST0", ["+5V", "+5V"]); // NAND(1,1) = 0 on real 74HC00
    const const1 = () => "+5V"; // VCC rail IS logic 1!

    // Classic 4-NAND2 XOR; shares NAND(a,b) with any carry/product term a&b!
    const xor2 = (a: string, b: string): string => {
        if (compMap.get(a) === b) return const1();
        if (a === b) return const0();
        if (a === "+5V") return invert(b);
        if (b === "+5V") return invert(a);
        const t = addGate("NAND2", [a, b]);
        const u = addGate("NAND2", [a, t]);
        const v = addGate("NAND2", [b, t]);
        const y = addGate("NAND2", [u, v]);
        compMap.set(y, invert(y));
        compMap.set(compMap.get(y)!, y);
        return y;
    };

    // Exact multi-input NAND using 2-input NAND + NOT (AND of first k-1, then NAND with last)
    const and2 = (a: string, b: string): string => invert(addGate("NAND2", [a, b]));
    const nandOf = (sigs: string[]): string => {
        const list = [...new Set(sigs)];
        if (list.length === 0) return const0();
        if (list.length === 1) return invert(list[0]);
        if (list.length === 2) return addGate("NAND2", list);
        const half = Math.ceil(list.length / 2);
        const andTree = (xs: string[]): string =>
            xs.length === 1 ? xs[0] : and2(andTree(xs.slice(0, Math.ceil(xs.length / 2))), andTree(xs.slice(Math.ceil(xs.length / 2))));
        if (list.length === 3) return addGate("NAND2", [and2(list[0], list[1]), list[2]]);
        // Left-fold AND of first k-1 signals, then final NAND2: maximizes common-subexpression
        // sharing of prefix products across outputs (priority encoders, decoders, comparators).
        let accSig = list[0];
        for (let k = 1; k < list.length - 1; k++) accSig = and2(accSig, list[k]);
        return addGate("NAND2", [accSig, list[list.length - 1]]);
    };

    // Iterative XOR/XNOR pairing over product terms (each term = AND of signal names)
    type Term = { key: string; lits: string[] };
    const factorTerms = (initial: Term[]): Term[] => {
        let terms = initial;
        let merged = true;
        while (merged) {
            merged = false;
            outer: for (let i = 0; i < terms.length; i++) {
                for (let j = i + 1; j < terms.length; j++) {
                    const A = terms[i].lits, B = terms[j].lits;
                    if (A.length !== B.length) continue;
                    const onlyA = A.filter(a => !B.includes(a));
                    const onlyB = B.filter(b => !A.includes(b));
                    if (onlyA.length !== 2 || onlyB.length !== 2) continue;
                    const [a0, a1] = onlyA;
                    const complementaryPair =
                        (compMap.get(a0) === onlyB[0] && compMap.get(a1) === onlyB[1]) ||
                        (compMap.get(a0) === onlyB[1] && compMap.get(a1) === onlyB[0]);
                    if (!complementaryPair) continue;
                    // A = (a0 & a1 & rest), B = (!a0 & !a1 & rest)  =>  XNOR(a0, a1) & rest
                    const rest = A.filter(a => B.includes(a)).sort();
                    const gateSig = invert(xor2(a0, a1));
                    const lits = [...rest, gateSig].sort();
                    const key = lits.join("&");
                    terms = terms.filter((_, k) => k !== i && k !== j);
                    if (!terms.some(t => t.key === key)) terms.push({ key, lits });
                    merged = true;
                    break outer;
                }
            }
        }
        return terms;
    };

    const termCompCache = new Map<string, string>(); // term key -> complement signal (NAND of its literals)
    const compOfTerm = (t: Term): string => {
        let s = termCompCache.get(t.key);
        if (!s) { s = nandOf(t.lits); termCompCache.set(t.key, s); }
        return s;
    };

    const outputDrivers: Record<string, string> = {};
    outputs.forEach((o, oi) => {
        const primes = outPrimes[oi];
        if (primes.length === 0) { outputDrivers[o] = const0(); return; }
        if (primes.length === 1 && primes[0].mask === nRows - 1) { outputDrivers[o] = const1(); return; }
        const rawTerms: Term[] = primes.map(imp => {
            const lits: string[] = [];
            for (let i = 0; i < inputs.length; i++) {
                const bit = 1 << (inputs.length - 1 - i);
                if (imp.mask & bit) continue;
                lits.push((imp.value & bit) ? inputs[i] : invert(inputs[i]));
            }
            // Negated literals first (in input order), direct inputs last -> shared negated prefixes fold left
            lits.sort((a, b) => {
                return (inputs.includes(a) ? 1 : 0) - (inputs.includes(b) ? 1 : 0) || 0;
            });
            return { key: [...lits].sort().join("&"), lits };
        });
        const terms = factorTerms(rawTerms);
        if (terms.length === 1 && terms[0].lits.length === 1) {
            const sig = terms[0].lits[0];
            // Buffer through a real gate stage if the output is a raw input or VCC (never short input->output inside a chip)
            outputDrivers[o] = (inputs.includes(sig) || sig === "+5V") ? addGate("NOT", [addGate("NOT", [sig])]) : sig;
            return;
        }
        const compTerms = terms.map(compOfTerm);
        outputDrivers[o] = nandOf(compTerms);
    });

    // 4. Pack gates into physical 74HC00 (4x NAND2) and 74HC04 (6x NOT) DIP-14s
    const hc00Pins: DipGatePins[] = [
        { a: 1, b: 2, y: 3 }, { a: 4, b: 5, y: 6 }, { a: 9, b: 10, y: 8 }, { a: 12, b: 13, y: 11 },
    ];
    const hc04Pins: Array<{ a: number; y: number }> = [
        { a: 1, y: 2 }, { a: 3, y: 4 }, { a: 5, y: 6 }, { a: 13, y: 12 }, { a: 11, y: 10 }, { a: 9, y: 8 },
    ];
    let nandChip = 0, nandSlot = 0, invChip = 0, invSlot = 0;
    const dipChips: Array<{ ref: string; part: string; pinout: Record<number, string> }> = [];
    const ensureDip = (part: string, idx: number) => {
        let c = dipChips.find(d => d.part === part && d.ref === `U_${part.slice(2)}_${idx}`);
        if (!c) {
            c = { ref: `U_${part.slice(2)}_${idx}`, part, pinout: { 14: "+5V", 7: "GND" } };
            dipChips.push(c);
        }
        return c;
    };
    for (const g of gates) {
        if (g.kind === "NOT") {
            const chip = ensureDip("74HC04", invChip);
            const slot = hc04Pins[invSlot];
            chip.pinout[slot.a] = g.in[0];
            chip.pinout[slot.y] = g.out;
            g.chipRef = chip.ref;
            g.pins = { [slot.a]: g.in[0], [slot.y]: g.out };
            if (++invSlot === 6) { invSlot = 0; invChip++; }
        } else {
            // NAND2 & XOR_CONST0 both map to a 2-input NAND slot (XOR_CONST0 in real hardware = NAND(A, !A) or tie to GND via resistor)
            const chip = ensureDip("74HC00", nandChip);
            const slot = hc00Pins[nandSlot];
            if (g.kind === "XOR_CONST0") {
                // Constant 0: in real hardware use NAND with both inputs tied to +5V -> output 0!
                chip.pinout[slot.a] = "+5V";
                chip.pinout[slot.b] = "+5V";
                g.in = ["+5V", "+5V"];
            } else {
                chip.pinout[slot.a] = g.in[0];
                chip.pinout[slot.b] = g.in[1];
            }
            chip.pinout[slot.y] = g.out;
            g.chipRef = chip.ref;
            g.pins = { [slot.a]: g.in[0], [slot.b]: g.in[1], [slot.y]: g.out };
            if (++nandSlot === 4) { nandSlot = 0; nandChip++; }
        }
    }
    // Tie unused CMOS inputs on the last chips to GND
    for (const chip of dipChips) {
        const slots = chip.part === "74HC00" ? hc00Pins.flatMap(s => [s.a, s.b]) : hc04Pins.map(s => s.a);
        for (const p of slots) if (!Object.hasOwn(chip.pinout, p)) chip.pinout[p] = "GND";
    }

    // 5. Build <ccm> gate-level custom chip model (inputs on W, outputs on E, VCC/GND on N/S)
    const chipName = spec.name.replace(/[^A-Za-z0-9_.-]/g, "_");
    const extPins: Array<{ name: string; node: number; side: number; pos: number }> = [];
    let nextNode = 1;
    const nodeOf = new Map<string, number>();
    const isGnd = (s: string) => /^(GND|0|VSS)$/i.test(s);
    const getNode = (sig: string): number => {
        const s = sig.toUpperCase() === "VCC" ? "+5V" : (isGnd(sig) ? "GND" : sig);
        // External pins MUST have nd >= 1 (nd=0 is reserved for hardwired internal ground and leaves the pin node null!)
        let nd = nodeOf.get(s);
        if (!nd) { nd = nextNode++; nodeOf.set(s, nd); }
        return nd;
    };
    const allExt = [...inputs, ...outputs, "+5V", "GND"];
    for (const nm of [...inputs, "+5V", "GND"]) getNode(nm);
    inputs.forEach((nm, i) => extPins.push({ name: nm, node: getNode(nm), side: 2, pos: i }));
    type SynthCcmItem = { tag: string; attrs: Record<string, string | number>; nn: number[] };
    const ccmItems: SynthCcmItem[] = [];
    outputs.forEach((nm, i) => {
        getNode(nm);
        const drv = outputDrivers[nm];
        if (drv === "+5V") {
            // Constant-1 output: 50Ω pull-up to VCC (~74HC output Ron in HIGH state)
            const outNode = getNode(nm);
            ccmItems.push({ tag: "r", attrs: { f: 0, r: 50 }, nn: [getNode("+5V"), outNode] });
            extPins.push({ name: nm, node: outNode, side: 3, pos: i });
        } else {
            let d = drv;
            const usedExt = new Set(extPins.map(e => e.node));
            if (inputs.includes(d) || usedExt.has(getNode(d))) d = addGate("NOT", [addGate("NOT", [d])]);
            extPins.push({ name: nm, node: getNode(d), side: 3, pos: i });
        }
    });
    extPins.push({ name: "VCC", node: getNode("+5V"), side: 0, pos: 0 });
    extPins.push({ name: "GND", node: getNode("GND"), side: 1, pos: 0 });

    // Quiescent supply path so VCC and GND always exist as internal nodes (GateElm has implicit power pins)
    ccmItems.push({ tag: "r", attrs: { f: 0, r: 100000 }, nn: [getNode("+5V"), getNode("GND")] });
    for (const g of gates) {
        const inNodes = g.in.map(s => getNode(s === "+5V" ? "+5V" : s));
        const outNode = getNode(g.out);
        if (g.kind === "NOT") {
            ccmItems.push({ tag: "I", attrs: { f: 0, sl: 0.5, hi: 5 }, nn: [inNodes[0], outNode] });
        } else {
            ccmItems.push({ tag: "Nand", attrs: { f: 0, in: 2, hi: 5 }, nn: [inNodes[0], inNodes[1], outNode] });
        }
    }
    // CompositeElm requires EVERY <ext nd> to appear in at least one internal element's nn list;
    // unused minimized-away inputs (e.g. Y = C ignores A, B) get a harmless 1 MOhm pull-down to GND.
    const referenced = new Set<number>();
    for (const it of ccmItems) for (const n of it.nn) referenced.add(n);
    for (const ep of extPins) {
        if (!referenced.has(ep.node))
            ccmItems.push({ tag: "r", attrs: { f: 0, r: 1000000 }, nn: [ep.node, getNode("GND")] });
    }
    const sizeY = Math.max(2, inputs.length, outputs.length);
    const maxWeLen = Math.max(0, ...inputs.map(s => s.length), ...outputs.map(s => s.length));
    const sizeX = Math.max(2, maxWeLen <= 4 ? 2 : maxWeLen <= 7 ? 4 : 5);
    const { layoutCcmChildren } = await import("./ccm-layout");
    const nodeNames = new Map<number, string>();
    for (const [sig, nd] of nodeOf) nodeNames.set(nd, sig === "+5V" ? "VCC" : sig);
    const laidOutChildren = await layoutCcmChildren({ name: chipName, ext: extPins, items: ccmItems, nodeNames });
    const ccmLines: string[] = [`  <ccm nm="${xmlEscape(chipName)}" f="1" sx="${sizeX}" sy="${sizeY}">`];
    for (const ep of extPins)
        ccmLines.push(`    <ext nm="${xmlEscape(ep.name)}" nd="${ep.node}" ps="${ep.pos}" sd="${ep.side}"/>`);
    ccmLines.push(...laidOutChildren);
    ccmLines.push(`  </ccm>`);
    void allExt;
    const ccmXml = ccmLines.join("\n");
    const { validateCompositeModelsXml } = await import("./engine");
    await validateCompositeModelsXml(ccmXml);

    // 6. Build <clm> pattern-rule model (fast ideal-logic equivalent for pure digital use)
    const ruleLines: string[] = [];
    for (let r = 0; r < nRows; r++) {
        const lhs = inputs.map((_, i) => String((r >> (inputs.length - 1 - i)) & 1)).join("");
        const rhs = table[r].map(b => (b === 2 ? "-" : String(b))).join("");
        ruleLines.push(`${lhs}=${rhs}`);
    }
    const clmXml = `  <clm nm="${xmlEscape(chipName + "_CL")}" f="0" in="${inputs.map(xmlEscape).join(",")}" o="${outputs.map(xmlEscape).join(",")}" if="${xmlEscape("Synthesized from: " + JSON.stringify(minimizedSOP))}">${xmlEscape(ruleLines.join("\n"))}</clm>`;

    // 7. Build a ready-to-open <cir> testbench using EXACT pin coordinates from the engine's SubcircuitElm
    const chipX = 256, chipY = 160;
    const chipW = 64, chipH = Math.max(32, (sizeY - 1) * 32);
    const modelHc = await HeadlessCircuit.load(
        `<cir ts="0.00001">\n${ccmXml}\n  <cc x="${chipX} ${chipY} ${chipX + chipW} ${chipY + chipH}" f="1" mo="${xmlEscape(chipName)}" hv="5"/>\n</cir>`);
    const chipCe: any = modelHc.app.elmList[0];
    const tb: string[] = [`<cir f="12" ts="0.000001" ic="1" cb="50" pb="50" vr="5" mts="1e-12">`, ccmXml, clmXml];
    const posStr = (x1: number, y1: number, x2: number, y2: number) => `${Math.round(x1)} ${Math.round(y1)} ${Math.round(x2)} ${Math.round(y2)}`;
    extPins.forEach((ep, idx) => {
        const pt = chipCe.getPost(idx);
        const px = Math.round(pt.x), py = Math.round(pt.y);
        if (ep.side === 2) {
            const lx = px - 96;
            tb.push(`  <L x="${posStr(lx, py, lx + 32, py)}" f="0" hi="5" lo="0"/>`);
            tb.push(`  <ln x="${posStr(lx, py, lx - 32, py)}" f="0" te="${xmlEscape(ep.name)}"/>`);
            tb.push(`  <w x="${posStr(lx, py, px, py)}" f="0"/>`);
        } else if (ep.side === 3) {
            const mx = px + 96;
            tb.push(`  <w x="${posStr(px, py, mx, py)}" f="0"/>`);
            tb.push(`  <M x="${posStr(mx, py, mx + 32, py)}" f="0" th="2.5"/>`);
            tb.push(`  <ln x="${posStr(mx, py, mx + 48, py)}" f="0" te="${xmlEscape("OUT_" + ep.name)}"/>`);
        } else if (ep.name === "VCC") {
            tb.push(`  <R x="${posStr(px, py - 64, px, py - 32)}" f="16" wf="0" maxv="5"/>`);
            tb.push(`  <w x="${posStr(px, py - 64, px, py)}" f="0"/>`);
        } else if (ep.name === "GND") {
            tb.push(`  <w x="${posStr(px, py, px, py + 32)}" f="0"/>`);
            tb.push(`  <g x="${posStr(px, py + 32, px, py + 48)}" f="0"/>`);
        }
    });
    tb.push(`  <cc x="${posStr(chipX, chipY, chipCe.x2, chipCe.y2)}" f="1" mo="${xmlEscape(chipName)}" hv="5"/>`);
    tb.push(`</cir>`);
    const testbenchXml = tb.join("\n");

    // 8. Exhaustively verify the gate-level <ccm> chip in the REAL CircuitJS engine
    let verification: any = { verified: false, reason: "Verification skipped (verify=false or >10 inputs)." };
    const shouldVerify = spec.verify !== false && inputs.length <= 10;
    if (shouldVerify) {
        const hc = await HeadlessCircuit.load(testbenchXml);
        const probes = outputs.map(o => "OUT_" + o);
        const mismatches: any[] = [];
        let maxSettleUs = 0;
        const t0 = Date.now();
        hc.analyze({ reset: true });
        const settleAndRead = (): number[] => {
            let prev: number[] = hc.simulate({ reset: false, duration: 20e-6, samples: 1, probes }).samples[0]
                ? probes.map(p => hc.readProbe(p)) : [];
            for (let chunk = 1; chunk <= 10; chunk++) {
                hc.simulate({ reset: false, duration: 20e-6, samples: 1, probes });
                const cur = probes.map(p => hc.readProbe(p));
                const delta = Math.max(...cur.map((v, k) => Math.abs(v - prev[k])));
                prev = cur;
                if (delta < 1e-4) {
                    maxSettleUs = Math.max(maxSettleUs, (chunk + 1) * 20);
                    break;
                }
            }
            return prev;
        };
        settleAndRead();
        for (let r = 0; r < nRows; r++) {
            inputs.forEach((nm, i) => hc.setInput(nm, ((r >> (inputs.length - 1 - i)) & 1) === 1));
            const vals = settleAndRead();
            const bits = vals.map(v => (v > 2.5 ? 1 : 0));
            for (let oi = 0; oi < outputs.length; oi++) {
                const exp = table[r][oi];
                if (exp !== 2 && bits[oi] !== exp) {
                    mismatches.push({ inputVector: inputs.map((_, i) => (r >> (inputs.length - 1 - i)) & 1).join(""), output: outputs[oi], expected: exp, got: bits[oi], voltage: vals[oi] });
                }
            }
        }
        verification = {
            verified: mismatches.length === 0,
            model: "gate-level <ccm> (74HC00 NAND2 + 74HC04 NOT) inside real CircuitJS1 MNA engine, adaptive settling",
            totalVectors: nRows,
            passedVectors: nRows - new Set(mismatches.map(m => m.inputVector)).size,
            worstCasePropagationDelayUsSim: maxSettleUs,
            mismatches: mismatches.slice(0, 10),
            elapsedMs: Date.now() - t0,
        };
    }

    // 9. Flat gate-level schematic (unpacked, for inspection & breadboard reference)
    let flatSchematicXml: string | undefined;
    let bom: any;
    if (spec.includeFlatSchematic !== false) {
        const { buildFromNetlist } = await import("./circuit-builder");
        const comps: any[] = [
            ...inputs.map(nm => ({ id: `IN_${nm}`, type: "logicInput", pins: [nm] })),
            ...dipChips.map(c => ({ id: c.ref, type: c.part, pins: Object.fromEntries(Object.entries(c.pinout).map(([k, v]) => [k, v])) })),
            ...outputs.map(o => ({ id: `OUT_${o}`, type: "wireLink", pins: [outputDrivers[o], o] })),
            ...outputs.map(o => ({ id: `LED_${o}`, type: "led", pins: [o, "GND"] })),
        ];
        const flat = await buildFromNetlist({ title: `${chipName} (unpacked 74HC00/74HC04)`, components: comps, decoupling: true });
        flatSchematicXml = flat.xml;
        bom = { ...flat.bom, dipPinout: dipChips };
    } else {
        bom = { dipPinout: dipChips };
    }

    return {
        name: chipName,
        inputs,
        outputs,
        externalPinOrder: allExt,
        minimizedSOP,
        stats: {
            gateCount: gates.length,
            nand2Gates: gates.filter(g => g.kind !== "NOT").length,
            notGates: gates.filter(g => g.kind === "NOT").length,
            chips74HC00: dipChips.filter(d => d.part === "74HC00").length,
            chips74HC04: dipChips.filter(d => d.part === "74HC04").length,
        },
        gates,
        dipPinout: dipChips,
        verification,
        modelsXml: `${ccmXml}\n${clmXml}`,
        testbenchXml,
        flatSchematicXml,
        bom,
    };
}

interface DipGatePins { a: number; b: number; y: number; }
