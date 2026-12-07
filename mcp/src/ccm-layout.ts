/**
 * Internal <ccm> subcircuit schematic layouter.
 *
 * Historically CcmBuilder / logic-synth emitted every internal element at
 * x="0 0 64 0" (or no x at all) with zero <w> wires: MNA worked via `nn`, but
 * double-clicking any subcircuit showed all parts stacked at the origin with
 * nothing visibly connected.
 *
 * This module instantiates the REAL CircuitJS1 elements, orders them by signal
 * flow (left -> right), places them orthogonally without overlaps, adds visible
 * external-pin terminals, routes real <w> wires with the shared A* router, and
 * PROVES via union-find that the drawn wire graph is isomorphic to `nn`.
 */
import { HeadlessCircuit } from "./engine";
import { CirSim } from "../../ts/CirSim";
import { CircuitXMLDeserializer } from "../../ts/CircuitXMLDeserializer";
import { Point } from "../../ts/Point";
import { WireElm } from "../../ts/WireElm";
import { GroundElm } from "../../ts/GroundElm";
import { LabeledNodeElm } from "../../ts/LabeledNodeElm";
import { ChipElm } from "../../ts/ChipElm";
import { setOrthoPosition, measureElementBox, measureBodyBox, routeNetlist, type Box, type PostOwner } from "./ortho-layout";

export interface CcmExtPin { name: string; node: number; side: number; pos: number }
export interface CcmLayoutItem {
    tag: string;
    attrs: Record<string, string | number>;
    nn: number[];
}

const xmlEsc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Pin roles for left-to-right signal-flow leveling. */
function pinRoles(ce: any): { inputs: number[]; outputs: number[] } {
    const cls = ce.getClassName?.() ?? "";
    const n = ce.getPostCount();
    if (cls === "DFlipFlopElm") return { inputs: [0, 3, 4, 5], outputs: [1, 2] };
    if (cls === "OpAmpElm" || cls === "ComparatorElm") return { inputs: [0, 1], outputs: [2] };
    if (ce instanceof ChipElm || cls.endsWith("GateElm")) return { inputs: Array.from({ length: n - 1 }, (_, i) => i), outputs: [n - 1] };
    if (cls === "AnalogSwitchElm" || cls === "AnalogSwitch2Elm") return { inputs: [2], outputs: [0, 1] };
    if (cls === "InverterElm" || cls === "InvertingSchmittElm" || cls === "SchmittElm") return { inputs: [0], outputs: [1] };
    if (cls === "DiodeElm" || cls === "LEDElm" || cls === "ZenerElm") return { inputs: [0], outputs: [1] };
    return { inputs: [], outputs: [] };
}

/**
 * Layout & wire one <ccm> body. Returns display-ready child XML lines (after <ext> lines).
 * `nn` on electrical elements is preserved verbatim; <w>/<g>/<ln> are visual-only in
 * CompositeElm.loadCompositeXml and rendered by SubcircuitElm.buildDisplayElmList().
 */
export async function layoutCcmChildren(args: {
    name: string;
    ext: CcmExtPin[];
    items: CcmLayoutItem[];
    groundNodes?: Set<number>;
    nodeNames?: Map<number, string>;
}): Promise<string[]> {
    const { name, ext, items } = args;
    const hc = await HeadlessCircuit.load("<cir/>");
    hc.activate();

    const gndSet = new Set<number>(args.groundNodes ?? []);
    for (const e of ext) if (/^(GND|0|VSS)$/i.test(e.name)) gndSet.add(e.node);

    // 1. Instantiate real elements from their XML dump tag + attrs
    interface PlacedItem {
        idx: number; ce: any; item: CcmLayoutItem;
        level: number; vertical: boolean; wHint: number;
        box?: Box; x?: number; y?: number;
    }
    const pitems: PlacedItem[] = items.map((item, idx) => {
        const className = CirSim.xmlDumpTypeMap.get(item.tag);
        if (!className) throw new Error(`<ccm ${name}>: unknown tag <${item.tag}>`);
        const ce: any = CirSim.constructElement(className, 0, 0);
        const doc = document.implementation.createDocument(null, "cir", null);
        const el: any = doc.createElement(item.tag);
        el.setAttribute("x", "0 0 64 0");
        for (const [k, v] of Object.entries(item.attrs)) {
            if (k !== "x") el.setAttribute(k, String(v));
        }
        const xml = new CircuitXMLDeserializer(hc.app);
        xml.parseChildElement(el);
        (xml as any).currentElm = ce;
        ce.undumpXml(xml);
        if (ce.getPostCount() !== item.nn.length)
            throw new Error(`<ccm ${name}> item ${idx} <${item.tag}>: ${ce.getPostCount()} posts vs nn="${item.nn.join(" ")}"`);
        const cls = ce.getClassName?.() ?? "";
        const wHint = (cls === "PotElm") ? 112 : (cls.endsWith("GateElm") || cls === "OpAmpElm" || cls === "ComparatorElm") ? 96 : 64;
        // Resistors/caps/diodes whose second pin is GND read naturally as vertical shunts to ground
        const vertical = (cls === "ResistorElm" || cls === "CapacitorElm" || cls === "DiodeElm" || cls === "LEDElm")
            && gndSet.has(item.nn[1]) && !gndSet.has(item.nn[0]);
        return { idx, ce, item, level: 0, vertical, wHint };
    });

    // 2. Classify external pins & signal-flow roles (active / passive / shunt)
    const isRailName = (s: string) => /^[+-]?\d+(\.\d+)?V$/.test(s) || /^(VCC|VDD|VEE)$/i.test(s);
    const railNodes0 = new Set<number>(ext.filter(e => isRailName(e.name) && !gndSet.has(e.node)).map(e => e.node));
    const isRailOrGnd = (nd: number) => gndSet.has(nd) || railNodes0.has(nd);
    const isRailOnly = (pi: PlacedItem) => pi.item.nn.every(isRailOrGnd);
    const railOnlyItems = pitems.filter(isRailOnly);
    for (const pi of railOnlyItems) {
        const distinctRails = new Set(pi.item.nn.filter(nd => railNodes0.has(nd))).size;
        if (distinctRails >= 2 && !pi.vertical) pi.wHint = 96;
    }

    const driversByNode = new Map<number, Set<number>>();
    pitems.forEach((pi, i) => {
        for (const p of pinRoles(pi.ce).outputs) {
            const nd = pi.item.nn[p];
            if (isRailOrGnd(nd)) continue;
            if (!driversByNode.has(nd)) driversByNode.set(nd, new Set());
            driversByNode.get(nd)!.add(i);
        }
    });
    const driven = new Set<number>(driversByNode.keys());
    const inputOnly = new Set<number>();
    for (const e of ext) {
        if (gndSet.has(e.node)) continue;
        if (e.side === 2 || !driven.has(e.node)) inputOnly.add(e.node);
    }
    // Rails that also feed signal passives (e.g. +5V bias trimpot) stay on top AND act as sources.
    const inExt = ext.filter(e => inputOnly.has(e.node) && !isRailName(e.name));
    const outExt = ext.filter(e => !inputOnly.has(e.node) && !isRailName(e.name) && !gndSet.has(e.node));
    const railExt = ext.filter(e => isRailName(e.name) && !gndSet.has(e.node));
    const extSourceNodes = new Set<number>(ext.filter(e => inputOnly.has(e.node)).map(e => e.node));

    type RoleKind = "active" | "passive" | "shunt";
    const kindOfItem = (pi: PlacedItem): RoleKind => {
        const cls = pi.ce.getClassName?.() ?? "";
        if (cls === "PotElm" || cls === "AnalogSwitchElm" || cls === "AnalogSwitch2Elm") {
            return pinRoles(pi.ce).outputs.length > 0 ? "active" : "passive";
        }
        const roles = pinRoles(pi.ce);
        if (pi.item.nn.some(isRailOrGnd)) return "shunt";
        if (roles.outputs.length > 0) {
            // Diode/LED whose anode is GND (negative clamp) is also just a shunt
            if (gndSet.has(pi.item.nn[0])) return "shunt";
            return "active";
        }
        return "passive";
    };
    const flowItems = pitems.filter(pi => !isRailOnly(pi) && kindOfItem(pi) !== "shunt");
    const flowIdx = new Map<PlacedItem, number>();
    flowItems.forEach((pi, i) => flowIdx.set(pi, i));

    // 3. Directed signal-flow graph -> Tarjan SCC (breaks local op-amp/Rf & RS-latch loops)
    //    -> longest-path layering on the condensation DAG (true left-to-right stages).
    const nf = flowItems.length;
    const adj: number[][] = Array.from({ length: nf }, () => [] as number[]);
    const hasExtSource = new Array<boolean>(nf).fill(false);
    const byNet = new Map<number, { actOut: number[]; actIn: number[]; pass: number[] }>();
    flowItems.forEach((pi, i) => {
        const roles = pinRoles(pi.ce);
        const kind = kindOfItem(pi);
        for (let p = 0; p < pi.item.nn.length; p++) {
            const nd = pi.item.nn[p];
            if (gndSet.has(nd)) continue;
            if (isRailOrGnd(nd) && !extSourceNodes.has(nd)) continue;
            if (!byNet.has(nd)) byNet.set(nd, { actOut: [], actIn: [], pass: [] });
            const b = byNet.get(nd)!;
            if (kind === "active") {
                if (roles.outputs.includes(p)) b.actOut.push(i);
                if (roles.inputs.includes(p)) b.actIn.push(i);
            } else {
                b.pass.push(i);
            }
        }
        if (pi.item.nn.some(nd => extSourceNodes.has(nd))) hasExtSource[i] = true;
    });
    for (const { actOut, actIn, pass } of byNet.values()) {
        for (const a of actOut) {
            for (const b of actIn) if (a !== b) adj[a].push(b);
            for (const p of pass) adj[a].push(p);
        }
        for (const p of pass) {
            for (const b of actIn) adj[p].push(b);
            // Only chain passives on actively-driven nets; on passive summing nodes (INP/INM)
            // all summing resistors/pots are parallel siblings at the stage before the summer.
            if (actOut.length > 0) for (const q of pass) if (p !== q) adj[p].push(q);
        }
    }
    // Tarjan SCC
    const tIndex = new Array<number>(nf).fill(-1);
    const tLow = new Array<number>(nf).fill(0);
    const onStack = new Array<boolean>(nf).fill(false);
    const stack: number[] = [];
    const compOf = new Array<number>(nf).fill(-1);
    const comps: number[][] = [];
    let nextIdx = 0;
    const strongconnect = (v: number): void => {
        const call = (u: number): void => {
            tIndex[u] = tLow[u] = nextIdx++;
            stack.push(u); onStack[u] = true;
            for (const w of adj[u]) {
                if (tIndex[w] === -1) { call(w); tLow[u] = Math.min(tLow[u], tLow[w]); }
                else if (onStack[w]) tLow[u] = Math.min(tLow[u], tIndex[w]);
            }
            if (tLow[u] === tIndex[u]) {
                const cid = comps.length; const members: number[] = [];
                while (true) {
                    const w = stack.pop()!; onStack[w] = false;
                    compOf[w] = cid; members.push(w);
                    if (w === u) break;
                }
                comps.push(members);
            }
        };
        call(v);
    };
    for (let v = 0; v < nf; v++) if (tIndex[v] === -1) strongconnect(v);

    const nc = comps.length;
    const compPreds: Array<Set<number>> = Array.from({ length: nc }, () => new Set());
    const compSeeded = new Array<boolean>(nc).fill(false);
    for (let u = 0; u < nf; u++) {
        const cu = compOf[u];
        if (hasExtSource[u]) compSeeded[cu] = true;
        for (const w of adj[u]) if (compOf[w] !== cu) compPreds[compOf[w]].add(cu);
    }
    const compLevel = new Array<number>(nc).fill(1);
    for (let iter = 0; iter < nc + 2; iter++) {
        let changed = false;
        for (let c = 0; c < nc; c++) {
            let lv = 1;
            for (const pr of compPreds[c]) lv = Math.max(lv, compLevel[pr] + 1);
            if (lv !== compLevel[c]) { compLevel[c] = lv; changed = true; }
        }
        if (!changed) break;
    }
    flowItems.forEach((pi, i) => { pi.level = compLevel[compOf[i]]; });

    // Shunts (R/C/D to GND or rail) attach to the stage of their signal peer
    for (const pi of pitems) {
        if (isRailOnly(pi) || flowIdx.has(pi)) continue;
        let bestLv = 1;
        for (const nd of pi.item.nn) {
            if (isRailOrGnd(nd)) continue;
            const peers = flowItems.filter(o => o.item.nn.includes(nd));
            if (peers.length) {
                // Prefer the active consumer/producer stage over raw input passives when available
                const actLv = peers.filter(o => kindOfItem(o) === "active").map(o => o.level);
                bestLv = Math.max(bestLv, actLv.length ? Math.min(...actLv) : Math.max(...peers.map(o => o.level)));
            }
        }
        pi.level = bestLv;
    }

    const byLevel = new Map<number, PlacedItem[]>();
    for (const pi of pitems) {
        if (isRailOnly(pi)) continue;
        if (!byLevel.has(pi.level)) byLevel.set(pi.level, []);
        byLevel.get(pi.level)!.push(pi);
    }
    for (const arr of byLevel.values()) arr.sort((a, b) => a.idx - b.idx);

    // 4. Column X positions + Sugiyama row ordering with compact, drift-free vertical packing
    const colGap = 288;
    const leftX = 192;
    const topY = 256;
    const levels = [...byLevel.keys()].sort((a, b) => a - b);
    const colX = new Map<number, number>();
    let curX = leftX + 192;
    let maxRight = curX;
    const snap16 = (v: number) => Math.round(v / 16) * 16;

    // Reserve room above passives/op-amps for their drawn value text ("6.9k", "100k")
    const topPadOf = (pi: PlacedItem): number => pi.vertical ? 16 : 32;
    // Count shared buses (fanout > 1 across different rows) entering each column channel so the
    // vertical trunk bundle physically fits at 16px per track instead of being crushed into 100px.
    const sharedBusesInto = (lv: number): number => {
        const arr = byLevel.get(lv)!;
        let shared = 0;
        for (const nd of new Set(arr.flatMap(pi => pi.item.nn))) {
            if (gndSet.has(nd) || railNodes0.has(nd)) continue;
            const usersHere = arr.filter(pi => pi.item.nn.includes(nd));
            const fedFromLeft = (lv === levels[0] && (inputOnly.has(nd) || extSourceNodes.has(nd))) ||
                levels.some(prev => prev < lv && byLevel.get(prev)!.some(pi => pinRoles(pi.ce).outputs.some(p => pi.item.nn[p] === nd)));
            if (fedFromLeft && usersHere.length > 1) shared++;
        }
        return shared;
    };
    for (let li = 0; li < levels.length; li++) {
        const lv = levels[li];
        colX.set(lv, curX);
        let colMaxX = curX + 64;
        for (const pi of byLevel.get(lv)!) {
            const bb = measureBodyBox(pi.ce, curX, topY + topPadOf(pi), pi.wHint, pi.vertical);
            colMaxX = Math.max(colMaxX, bb.x2);
        }
        maxRight = Math.max(maxRight, colMaxX);
        let gap = colGap;
        if (li + 1 < levels.length) {
            const needNext = sharedBusesInto(levels[li + 1]);
            gap = Math.max(gap, 96 + 16 * (needNext + 2));
        }
        if (li === 0) {
            const needFirst = sharedBusesInto(lv);
            // Reserve left-of-column-1 trunk space by shifting column 1 right when many shared input buses enter
            const extraLeft = Math.max(0, 16 * (needFirst + 2) - 64);
            if (extraLeft > 0) {
                const shift = Math.ceil(extraLeft / 16) * 16;
                colX.set(lv, curX + shift);
                colMaxX += shift;
            }
        }
        maxRight = Math.max(maxRight, colMaxX);
        curX = Math.ceil((colMaxX + gap) / 16) * 16;
    }
    const rightX = Math.ceil((maxRight + 192) / 16) * 16;

    const netUseCount = new Map<number, number>();
    for (const pi of pitems) for (const nd of new Set(pi.item.nn)) netUseCount.set(nd, (netUseCount.get(nd) ?? 0) + 1);
    const isGlobalNode = (nd: number) =>
        (gndSet.has(nd) || (railNodes0.has(nd) && !extSourceNodes.has(nd)) || (netUseCount.get(nd) ?? 0) > 10);

    const inY = new Map<number, number>();
    const outY = new Map<number, number>();

    // Measure each column's packed vertical layout (offsets relative to column top edge)
    interface ColMetrics { offsets: Map<PlacedItem, number>; height: number; centers: Map<PlacedItem, number> }
    const measureCol = (arr: PlacedItem[], x: number): ColMetrics => {
        const offsets = new Map<PlacedItem, number>();
        const centers = new Map<PlacedItem, number>();
        let cursor = topY;
        let prevBottom = -Infinity;
        let prevPi: PlacedItem | null = null;
        for (let i = 0; i < arr.length; i++) {
            const pi = arr[i];
            const ref = measureBodyBox(pi.ce, x, 2048, pi.wHint, pi.vertical);
            const up = 2048 - ref.y1, down = ref.y2 - 2048;
            let anchorY = i === 0 ? topY + Math.ceil(up / 16) * 16 : cursor;
            if (prevPi) {
                const gap = (prevPi.vertical && pi.vertical) ? 48 : 64;
                anchorY = Math.ceil((prevBottom + gap + up) / 16) * 16;
            }
            offsets.set(pi, anchorY - topY);
            centers.set(pi, (anchorY - up + anchorY + down) / 2 - topY);
            cursor = anchorY;
            prevBottom = anchorY + down;
            prevPi = pi;
        }
        return { offsets, height: Math.max(64, prevBottom - topY), centers };
    };

    // ---- Phase 1: crossing minimization on NORMALIZED [0..1] ranks (drift-free by construction) ----
    const rankOfCol = new Map<number, Map<PlacedItem, number>>();
    const updateRanks = (lv: number): void => {
        const arr = byLevel.get(lv)!;
        const m = new Map<PlacedItem, number>();
        arr.forEach((pi, i) => m.set(pi, arr.length > 1 ? i / (arr.length - 1) : 0.5));
        rankOfCol.set(lv, m);
    };
    for (const lv of levels) updateRanks(lv);
    const firstConsumerKey = (nd: number): [number, number] => {
        let best: [number, number] = [1e9, 0];
        for (const pi of pitems) {
            if (isRailOnly(pi)) continue;
            const p = pi.item.nn.indexOf(nd);
            if (p >= 0 && (pi.idx < best[0])) best = [pi.idx, p];
        }
        return best;
    };
    let inOrder = [...inExt].sort((a, b) => {
        const ka = firstConsumerKey(a.node), kb = firstConsumerKey(b.node);
        return (ka[0] - kb[0]) || (ka[1] - kb[1]);
    });
    let outOrder = [...outExt].sort((a, b) => {
        const ka = firstConsumerKey(a.node), kb = firstConsumerKey(b.node);
        return (ka[0] - kb[0]) || (ka[1] - kb[1]);
    });
    // Bias pots fed from a top rail (e.g. +5V) read best at the top of column 1
    const firstLv = levels[0];
    if (firstLv !== undefined) {
        const arr1 = byLevel.get(firstLv)!;
        arr1.sort((a, b) => {
            const ar = a.item.nn.some(nd => railNodes0.has(nd)) ? 0 : 1;
            const br = b.item.nn.some(nd => railNodes0.has(nd)) ? 0 : 1;
            return (ar - br) || (a.idx - b.idx);
        });
        updateRanks(firstLv);
    }
    const inRank = new Map<number, number>();
    const outRank = new Map<number, number>();
    const syncExtRanks = (): void => {
        inOrder.forEach((e, i) => inRank.set(e.node, inOrder.length > 1 ? i / (inOrder.length - 1) : 0.5));
        outOrder.forEach((e, i) => outRank.set(e.node, outOrder.length > 1 ? i / (outOrder.length - 1) : 0.5));
    };
    syncExtRanks();

    // Bit-slice coupling: bijective 1-to-1 local links between adjacent stages (e.g. Or2_j <-> Inv_j <-> And2_j,
    // comparator_j <-> switch_j) MUST share the same relative row order in every coupled column, otherwise
    // crossing them is unavoidable. Union such exclusive pairs into ordering groups.
    const groupParent = new Map<PlacedItem, PlacedItem>();
    const gfind = (x: PlacedItem): PlacedItem => {
        let r = x;
        while (groupParent.has(r) && groupParent.get(r) !== r) r = groupParent.get(r)!;
        let c = x;
        while (c !== r) { const n = groupParent.get(c)!; groupParent.set(c, r); c = n; }
        return r;
    };
    const gunion = (a: PlacedItem, b: PlacedItem): void => {
        const ra = gfind(a), rb = gfind(b);
        if (ra !== rb) groupParent.set(rb, ra);
    };
    const shareLocalNet = (a: PlacedItem, b: PlacedItem): boolean =>
        a.item.nn.some(nd => !isGlobalNode(nd) && b.item.nn.includes(nd));
    for (let li = 0; li + 1 < levels.length; li++) {
        const A = byLevel.get(levels[li])!, B = byLevel.get(levels[li + 1])!;
        if (A.length !== B.length || A.length < 2) continue;
        const fwd = new Map<PlacedItem, PlacedItem[]>();
        const bwd = new Map<PlacedItem, PlacedItem[]>();
        for (const a of A) fwd.set(a, B.filter(b => shareLocalNet(a, b)));
        for (const b of B) bwd.set(b, A.filter(a => shareLocalNet(a, b)));
        // Only lock columns that form a clean bijection overall (bit-slice banks)
        if ([...fwd.values()].every(v => v.length === 1) && [...bwd.values()].every(v => v.length === 1)) {
            for (const [a, vs] of fwd) gunion(a, vs[0]);
        }
    }

    const rankNeighbors = (pi: PlacedItem): number[] => {
        const rs: number[] = [];
        const seen = new Set<number>();
        const myGroup = gfind(pi);
        for (const nd of pi.item.nn) {
            if (isGlobalNode(nd) || seen.has(nd)) continue;
            seen.add(nd);
            if (inRank.has(nd)) rs.push(inRank.get(nd)!);
            if (outRank.has(nd)) rs.push(outRank.get(nd)!);
            if (railNodes0.has(nd)) rs.push(0); // top-rail-fed passive (bias pot)
            for (const [, rm] of rankOfCol) {
                for (const [other, r] of rm) {
                    if (other !== pi && gfind(other) !== myGroup && other.item.nn.includes(nd)) rs.push(r);
                }
            }
        }
        return rs;
    };

    for (let pass = 0; pass < 10; pass++) {
        const seq = pass % 2 === 0 ? levels : [...levels].reverse();
        for (const lv of seq) {
            const arr = byLevel.get(lv)!;
            const score = new Map<PlacedItem, number>();
            const rm = rankOfCol.get(lv)!;
            const groupAcc = new Map<PlacedItem, number[]>();
            for (const pi of arr) {
                const rs = rankNeighbors(pi);
                const v = rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : rm.get(pi)!;
                const g = gfind(pi);
                if (!groupAcc.has(g)) groupAcc.set(g, []);
                groupAcc.get(g)!.push(v);
            }
            for (const pi of arr) {
                const gs = groupAcc.get(gfind(pi))!;
                let v = gs.reduce((a, b) => a + b, 0) / gs.length;
                if (kindOfItem(pi) !== "active" && gs.length === 1) {
                    const actPeers = arr.filter(o => o !== pi && kindOfItem(o) === "active" && o.item.nn.some(nd => pi.item.nn.includes(nd) && !isGlobalNode(nd)));
                    if (actPeers.length) v = Math.min(...actPeers.map(o => score.get(o) ?? rm.get(o)!)) + 0.12;
                }
                score.set(pi, v);
            }
            arr.sort((a, b) => (score.get(a)! - score.get(b)!) || (gfind(a).idx - gfind(b).idx) || (a.idx - b.idx));
            updateRanks(lv);
        }
        outOrder.sort((a, b) => {
            const ya: number[] = [], yb: number[] = [];
            for (const [olv, rm] of rankOfCol) {
                for (const [pi, r] of rm) {
                    if (pi.item.nn.includes(a.node)) ya.push((olv * 0) + r);
                    if (pi.item.nn.includes(b.node)) yb.push((olv * 0) + r);
                }
            }
            return (ya.length ? Math.min(...ya) : 0.5) - (yb.length ? Math.min(...yb) : 0.5);
        });
        // Key each input port by its earliest consumer's row; if it enters a later stage of a
        // coupled bit-slice bank (e.g. WIN_j -> And2_j), inherit its slice's first-column row.
        const m1 = rankOfCol.get(firstLv);
        const firstColMembers = new Map<PlacedItem, PlacedItem>();
        if (m1) for (const [pi] of m1) firstColMembers.set(gfind(pi), pi);
        const portKey = (nd: number): [number, number] => {
            let best: [number, number] = [Infinity, 0];
            for (const lv of levels) {
                for (const pi of byLevel.get(lv)!) {
                    if (isGlobalNode(nd)) continue;
                    const p = pi.item.nn.indexOf(nd);
                    if (p < 0) continue;
                    if (m1?.has(pi)) {
                        const cand: [number, number] = [m1.get(pi)! + p * 0.012, p];
                        if (cand[0] < best[0]) best = cand;
                    } else {
                        const rep = firstColMembers.get(gfind(pi));
                        if (rep && m1) {
                            const cand: [number, number] = [m1.get(rep)! + 0.04 + p * 0.012, p];
                            if (cand[0] < best[0]) best = cand;
                        }
                    }
                }
            }
            return best;
        };
        inOrder.sort((a, b) => {
            const ka = portKey(a.node), kb = portKey(b.node);
            return (ka[0] - kb[0]) || (ka[1] - kb[1]);
        });
        syncExtRanks();
    }

    // ---- Phase 2: single deterministic Y assignment anchored on the tallest column ----
    const metrics = new Map<number, ColMetrics>();
    let tallestLv = levels[0];
    for (const lv of levels) {
        const m = measureCol(byLevel.get(lv)!, colX.get(lv)!);
        metrics.set(lv, m);
        if (m.height > metrics.get(tallestLv)!.height) tallestLv = lv;
    }
    const colTop = new Map<number, number>();
    const tallestH = metrics.get(tallestLv)!.height;
    colTop.set(tallestLv, topY);
    const placedCenter = (pi: PlacedItem): number => colTop.get(pi.level)! + metrics.get(pi.level)!.centers.get(pi)!;
    const placedPinY = (pi: PlacedItem, nd: number): number => {
        const ay = colTop.get(pi.level)! + metrics.get(pi.level)!.offsets.get(pi)!;
        setOrthoPosition(pi.ce, colX.get(pi.level)!, ay, pi.wHint, pi.vertical);
        for (let p = 0; p < pi.item.nn.length; p++) if (pi.item.nn[p] === nd) return pi.ce.getPost(p).y;
        return placedCenter(pi);
    };
    const placeFromPlaced = (lv: number, dir: 1 | -1): void => {
        const h = metrics.get(lv)!.height;
        const ys: number[] = [];
        for (const pi of byLevel.get(lv)!) {
            const seen = new Set<number>();
            for (const nd of pi.item.nn) {
                if (isGlobalNode(nd) || seen.has(nd)) continue;
                seen.add(nd);
                for (const [olv] of colTop) {
                    if ((olv - lv) * dir <= 0) continue;
                    for (const other of byLevel.get(olv)!) if (other.item.nn.includes(nd)) ys.push(placedPinY(other, nd));
                }
                if (dir === -1 && inRank.has(nd)) ys.push(topY + inRank.get(nd)! * tallestH);
                if (dir === 1 && outRank.has(nd)) ys.push(topY + outRank.get(nd)! * tallestH);
            }
        }
        const target = ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : topY + tallestH / 2;
        const start = Math.max(topY, Math.min(topY + tallestH - h, Math.round((target - h / 2) / 16) * 16));
        colTop.set(lv, start);
    };
    for (let i = levels.indexOf(tallestLv) + 1; i < levels.length; i++) placeFromPlaced(levels[i], -1);
    for (let i = levels.indexOf(tallestLv) - 1; i >= 0; i--) placeFromPlaced(levels[i], 1);

    for (const lv of levels) {
        const x = colX.get(lv)!, top = colTop.get(lv)!, m = metrics.get(lv)!;
        for (const pi of byLevel.get(lv)!) { pi.x = x; pi.y = top + m.offsets.get(pi)!; }
    }

    // External input/output terminal Y: align to consumer/driver pin height where possible
    for (const e of inOrder) {
        let y = topY + 32 + inRank.get(e.node)! * Math.max(0, tallestH - 64);
        for (const lv of levels) {
            const users = byLevel.get(lv)!.filter(pi => pi.item.nn.includes(e.node) && !isGlobalNode(e.node));
            if (users.length) { y = Math.min(...users.map(pi => placedPinY(pi, e.node))); break; }
        }
        if (railNodes0.has(e.node)) y = 192;
        inY.set(e.node, snap16(y));
    }
    // De-collide input terminals with >=48px pitch
    {
        const sorted = [...inOrder].sort((a, b) => (inY.get(a.node)! - inY.get(b.node)!) || (firstConsumerKey(a.node)[0] - firstConsumerKey(b.node)[0]) || (firstConsumerKey(a.node)[1] - firstConsumerKey(b.node)[1]));
        let prev = 176;
        for (const e of sorted) {
            const y = Math.max(prev + 48, snap16(inY.get(e.node)!));
            inY.set(e.node, y); prev = y;
        }
    }
    for (const e of outOrder) {
        let y = topY + 32 + outRank.get(e.node)! * Math.max(0, tallestH - 64);
        for (let li = levels.length - 1; li >= 0; li--) {
            const users = byLevel.get(levels[li])!.filter(pi => pi.item.nn.includes(e.node));
            if (users.length) { y = Math.min(...users.map(pi => placedPinY(pi, e.node))); break; }
        }
        outY.set(e.node, snap16(y));
    }
    {
        const sorted = [...outOrder].sort((a, b) => (outY.get(a.node)! - outY.get(b.node)!) || (firstConsumerKey(a.node)[0] - firstConsumerKey(b.node)[0]) || (firstConsumerKey(a.node)[1] - firstConsumerKey(b.node)[1]));
        let prev = 176;
        for (const e of sorted) {
            const y = Math.max(prev + 48, snap16(outY.get(e.node)!));
            outY.set(e.node, y); prev = y;
        }
    }

    // Place rail-only quiescent/bleeder resistors directly under their rail terminals (y = 128)
    let railX = leftX + 192;
    for (const pi of railOnlyItems) {
        pi.x = railX; pi.y = 112;
        const bb = measureBodyBox(pi.ce, pi.x, pi.y, pi.wHint, pi.vertical);
        railX = Math.ceil((bb.x2 + 64) / 16) * 16;
    }

    // 5. Assemble elements + external terminals, collect netPoints & postOwner
    const elms: any[] = [];
    const netPoints = new Map<number, Point[]>();
    const postOwner = new Map<string, PostOwner>();
    const keyOf = (p: Point) => `${p.x},${p.y}`;
    const addPt = (nd: number, pt: Point, ref: string, pin: number, ce: any) => {
        const k = keyOf(pt);
        const prev = postOwner.get(k);
        if (prev && prev.net !== String(nd) && !(gndSet.has(Number(prev.net)) && gndSet.has(nd)))
            throw new Error(`<ccm ${name}>: pin collision at ${k} (${prev.ref}[${prev.net}] vs ${ref}[${nd}])`);
        postOwner.set(k, { ref, pin, net: String(nd), ce });
        if (!netPoints.has(nd)) netPoints.set(nd, []);
        netPoints.get(nd)!.push(new Point(pt.x, pt.y));
    };
    let maxBottom = topY;

    const finalBodies: Array<{ box: Box; ref: string }> = [];
    for (const pi of pitems) {
        setOrthoPosition(pi.ce, pi.x!, pi.y!, pi.wHint, pi.vertical);
        const bb = measureBodyBox(pi.ce, pi.x!, pi.y!, pi.wHint, pi.vertical);
        maxBottom = Math.max(maxBottom, bb.y2);
        for (const fb of finalBodies) {
            if (bb.x1 < fb.box.x2 && bb.x2 > fb.box.x1 && bb.y1 < fb.box.y2 && bb.y2 > fb.box.y1)
                throw new Error(`<ccm ${name}>: internal body overlap between e${pi.idx} (${pi.x},${pi.y}) and ${fb.ref}`);
        }
        finalBodies.push({ box: bb, ref: `e${pi.idx}` });
        elms.push(pi.ce);
        for (let p = 0; p < pi.item.nn.length; p++) addPt(pi.item.nn[p], pi.ce.getPost(p), `e${pi.idx}`, p, pi.ce);
    }

    const terminals: LabeledNodeElm[] = [];
    for (const e of inExt) {
        const py = inY.get(e.node)!;
        const ln: any = CirSim.constructElement("LabeledNodeElm", leftX, py);
        ln.setPosition(leftX, py, leftX - 48, py);
        ln.text = e.name;
        (ln as any).__ccmNode = e.node;
        ln.setPoints();
        terminals.push(ln); elms.push(ln);
        addPt(e.node, ln.getPost(0), `ext:${e.name}`, 0, ln);
    }
    for (const e of outExt) {
        const py = outY.get(e.node)!;
        const ln: any = CirSim.constructElement("LabeledNodeElm", rightX, py);
        ln.setPosition(rightX, py, rightX + 48, py);
        ln.text = e.name;
        (ln as any).__ccmNode = e.node;
        ln.setPoints();
        terminals.push(ln); elms.push(ln);
        addPt(e.node, ln.getPost(0), `ext:${e.name}`, 0, ln);
    }
    const railExtOrdered = [...railExt].sort((a, b) => {
        const xa = railOnlyItems.find(pi => pi.item.nn.includes(a.node))?.x ?? 1e9;
        const xb = railOnlyItems.find(pi => pi.item.nn.includes(b.node))?.x ?? 1e9;
        return xa - xb;
    });
    railExtOrdered.forEach((e, i) => {
        const px = leftX + 192 + i * 96;
        const py = 64;
        const ln: any = CirSim.constructElement("LabeledNodeElm", px, py);
        ln.setPosition(px, py, px, py - 48);
        ln.text = e.name;
        (ln as any).__ccmNode = e.node;
        ln.setPoints();
        terminals.push(ln); elms.push(ln);
        addPt(e.node, ln.getPost(0), `ext:${e.name}`, 0, ln);
    });

    // Ground symbols on every GND post (global node inside schematic view; skipped by MNA when x present)
    const grounds: GroundElm[] = [];
    const gndPts = new Set<string>();
    for (const nd of gndSet) {
        for (const pt of netPoints.get(nd) ?? []) {
            const k = keyOf(pt);
            if (gndPts.has(k)) continue;
            gndPts.add(k);
            const g: any = CirSim.constructElement("GroundElm", pt.x, pt.y);
            g.setPosition(pt.x, pt.y, pt.x, pt.y + 16);
            g.setPoints();
            grounds.push(g);
            elms.push(g);
        }
        netPoints.delete(nd);
    }

    // Reserve a guaranteed 64px horizontal escape stub out of every W/E external terminal so
    // no early vertical trunk can fence off an unrouted port at the left/right boundary.
    const escapeWires: WireElm[] = [];
    const escapeTipByNode = new Map<number, string>();
    for (const ln of terminals) {
        const nd = (ln as any).__ccmNode as number;
        if (gndSet.has(nd) || isRailName(ln.text)) continue;
        const p0 = ln.getPost(0);
        const dir = p0.x === leftX ? 1 : -1;
        const tip = new Point(p0.x + dir * 64, p0.y);
        const w = new WireElm(p0.x, p0.y);
        w.setPosition(p0.x, p0.y, tip.x, tip.y);
        w.setPoints();
        escapeWires.push(w);
        elms.push(w);
        const pts = netPoints.get(nd)!;
        const i0 = pts.findIndex(q => q.x === p0.x && q.y === p0.y);
        if (i0 >= 0) pts[i0] = tip;
        postOwner.set(keyOf(tip), { ref: `ext:${ln.text}`, pin: 0, net: String(nd), ce: w });
        escapeTipByNode.set(nd, keyOf(tip));
    }

    // 6. Route every internal net with REAL orthogonal <w> wires (no hidden label shortcuts)
    const compElms = elms.filter(e => !(e instanceof LabeledNodeElm));
    const stringNetPoints = new Map<string, Point[]>();
    for (const [nd, pts] of netPoints) stringNetPoints.set(String(nd), pts);
    const minX = Math.min(...elms.map(e => Math.min(e.x, e.x2))) - 128;
    const minY = Math.min(...elms.map(e => Math.min(e.y, e.y2))) - 128;
    const maxX = Math.max(...elms.map(e => Math.max(e.x, e.x2)), maxBottom) + 128;
    const maxY = Math.max(...elms.map(e => Math.max(e.y, e.y2)), maxBottom) + 128;

    // Route against component obstacles first; terminals are thin stubs we also include so wires don't cross them
    let stats: { wireCount: number; labelCount: number };
    const labelStartIdx = elms.length;
    try {
    const netNames = new Map<string, string>();
    for (const nd of netPoints.keys()) netNames.set(String(nd), args.nodeNames?.get(nd) ?? `n${nd}`);
    const preLabeledPosts = new Set<string>();
    for (const ln of terminals) {
        const p0 = ln.getPost(0);
        const nd = (ln as any).__ccmNode as number;
        if (netNames.get(String(nd)) === ln.text) {
            preLabeledPosts.add(keyOf(p0));
            const tk = escapeTipByNode.get(nd);
            if (tk) preLabeledPosts.add(tk);
        }
    }
    stats = routeNetlist({
        elms,
        netPoints: stringNetPoints,
        postOwner,
        bounds: { x1: minX, y1: minY, x2: maxX, y2: maxY },
        busLabelThreshold: Infinity,
        maxWireSpan: Infinity,
        addNetLabels: false,
        netNames,
        labelWiredClusters: true,
        allowLabelFallback: true,
        preLabeledPosts,
        initialWires: escapeWires.map(w => ({ ax: w.point1.x, ay: w.point1.y, bx: w.point2.x, by: w.point2.y })),
        widePad: 0,
    });
    } catch (err: any) {
        throw new Error(`<ccm ${name}>: ${err?.message ?? err}`);
    }

    // 7. PROVE drawn connectivity === nn connectivity (union-find over shared coordinates + <w> segments)
    const termRefs = [
        ...inExt.map((e, i) => ({ ce: terminals[i], node: e.node, name: e.name })),
        ...outExt.map((e, i) => ({ ce: terminals[inExt.length + i], node: e.node, name: e.name })),
        ...railExtOrdered.map((e, i) => ({ ce: terminals[inExt.length + outExt.length + i], node: e.node, name: e.name })),
    ];
    // Drop unused port-escape stubs whose inner tip never connected to anything (avoids
    // drawing a 64px wire ending in empty space when that port joined its net by name),
    // accepting the removal ONLY if the visual isomorphism proof still passes.
    const runIsoCheck = (): void => {
        const rl = elms.slice(labelStartIdx)
            .filter(e => e instanceof LabeledNodeElm)
            .map(e => ({ ce: e, text: String(e.text) }));
        for (const t of termRefs) rl.push({ ce: t.ce, text: t.name });
        verifyVisualIsomorphism(name, pitems.map(p => ({ ce: p.ce, nn: p.item.nn, idx: p.idx })), elms.filter(e => e instanceof WireElm), gndSet, termRefs, rl);
    };
    runIsoCheck();
    {
        const allW = elms.filter(e => e instanceof WireElm);
        const otherW = new Set(allW.filter(w => !escapeWires.includes(w)));
        const newLnTips = new Set<string>(elms.slice(labelStartIdx)
            .filter(e => e instanceof LabeledNodeElm)
            .map(e => { const p = e.getPost(0); return `${p.x},${p.y}`; }));
        const touchesOther = (x: number, y: number, self: WireElm): boolean => {
            if (newLnTips.has(`${x},${y}`)) return true;
            for (const w of allW) {
                if (w === self) continue;
                if (otherW.has(w)) {
                    if ((w.point1.x === x && w.point1.y === y) || (w.point2.x === x && w.point2.y === y)) return true;
                    if (w.point1.x === w.point2.x && x === w.point1.x && y > Math.min(w.point1.y, w.point2.y) && y < Math.max(w.point1.y, w.point2.y)) return true;
                    if (w.point1.y === w.point2.y && y === w.point1.y && x > Math.min(w.point1.x, w.point2.x) && x < Math.max(w.point1.x, w.point2.x)) return true;
                }
            }
            return false;
        };
        const orphanEscapes = escapeWires.filter(w => {
            const p0 = w.point1, tip = w.point2;
            // sample every 16px inside the escape (excluding p0) for any surviving routed wire / label
            for (let d = 16; d <= 64; d += 16) {
                const sx = p0.x + Math.sign(tip.x - p0.x) * d, sy = p0.y + Math.sign(tip.y - p0.y) * d;
                if (touchesOther(sx, sy, w)) return false;
            }
            return true;
        });
        if (orphanEscapes.length > 0) {
            const removed = new Set<any>(orphanEscapes);
            const kept = elms.filter(e => !removed.has(e));
            const saved = elms.splice(0, elms.length, ...kept);
            try { runIsoCheck(); stats.wireCount -= orphanEscapes.length; }
            catch { elms.splice(0, elms.length, ...saved); }
        }
    }

    // 8. Serialize: electrical children with real x + untouched nn, followed by <w>, <g>, <ln>
    const out: string[] = [];
    for (const pi of pitems) {
        const { ce, item } = pi;
        const x = `${ce.x} ${ce.y} ${ce.x2} ${ce.y2}`;
        const at = Object.entries(item.attrs)
            .filter(([k]) => k !== "x")
            .map(([k, v]) => ` ${k}="${xmlEsc(String(v))}"`).join("");
        const fAttr = Object.hasOwn(item.attrs, "f") ? "" : ` f="${ce.flags ?? 0}"`;
        out.push(`    <${item.tag} x="${x}" nn="${item.nn.join(" ")}"${fAttr}${at}/>`);
    }
    for (const e of elms) {
        if (e instanceof WireElm) out.push(`    <w x="${e.x} ${e.y} ${e.x2} ${e.y2}" f="0"/>`);
    }
    for (const g of grounds) out.push(`    <g x="${g.x} ${g.y} ${g.x2} ${g.y2}" f="0"/>`);
    for (const e of elms) {
        if (e instanceof LabeledNodeElm) out.push(`    <ln x="${e.x} ${e.y} ${e.x2} ${e.y2}" f="0" te="${xmlEsc(e.text)}"/>`);
    }
    void stats;
    return out;
}

/**
 * Union-find over exact post coordinates + every routed <w> segment:
 *  - two pins with DIFFERENT nn must NEVER be joined by drawn wires (visual short);
 *  - all pins sharing one nn MUST be joined by drawn wires (no hidden / broken net).
 */
export function verifyVisualIsomorphism(
    name: string,
    comps: Array<{ ce: any; nn: number[]; idx: number }>,
    wires: WireElm[],
    gndSet: Set<number>,
    termRefs: Array<{ ce: any; node: number; name: string }>,
    routedLabels: Array<{ ce: any; text: string }> = [],
): void {
    const parent = new Map<string, string>();
    const find = (x: string): string => {
        if (!parent.has(x)) parent.set(x, x);
        let r = x;
        while (parent.get(r)! !== r) r = parent.get(r)!;
        let c = x;
        while (c !== r) { const n = parent.get(c)!; parent.set(c, r); c = n; }
        return r;
    };
    const union = (a: string, b: string) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
    const pk = (x: number, y: number) => `pt:${x},${y}`;
    const bindLater: Array<[string, number, string]> = [];
    const pinId = (ci: number, pi: number) => `pin:${ci}:${pi}`;

    comps.forEach((c, ci) => {
        for (let p = 0; p < c.nn.length; p++) {
            const pt = c.ce.getPost(p);
            if (!pt) throw new Error(`<ccm ${name}> e${ci} pin ${p}: null post`);
            union(pinId(ci, p), pk(pt.x, pt.y));
            if (gndSet.has(c.nn[p])) union(pinId(ci, p), "GND");
        }
    });
    termRefs.forEach((t, i) => {
        const pt = t.ce.getPost(0);
        union(`ext:${i}`, pk(pt.x, pt.y));
        if (gndSet.has(t.node)) union(`ext:${i}`, "GND");
        bindLater.push([`ext:${i}`, t.node, `ext:${t.name}`]);
    });
    // Register every post coordinate as a vertex, then split wires at any post lying on them
    // and at every HxV wire crossing (CircuitJS1 plain <w> crossings are electrical junctions).
    const allPostKeys = new Set<string>();
    for (const k of [...parent.keys()]) if (k.startsWith("pt:")) allPostKeys.add(k);
    for (let i = 0; i < wires.length; i++) {
        const a = wires[i];
        const aH = a.y === a.y2;
        for (const k of allPostKeys) {
            const [px, py] = k.slice(3).split(",").map(Number);
            if (px >= Math.min(a.x, a.x2) && px <= Math.max(a.x, a.x2) &&
                py >= Math.min(a.y, a.y2) && py <= Math.max(a.y, a.y2)) {
                union(pk(a.x, a.y), k);
            }
        }
        for (let j = i + 1; j < wires.length; j++) {
            const b = wires[j];
            const bH = b.y === b.y2;
            if (aH === bH) {
                if (aH && a.y === b.y && Math.max(Math.min(a.x, a.x2), Math.min(b.x, b.x2)) <= Math.min(Math.max(a.x, a.x2), Math.max(b.x, b.x2)))
                    union(pk(a.x, a.y), pk(b.x, b.y));
                if (!aH && a.x === b.x && Math.max(Math.min(a.y, a.y2), Math.min(b.y, b.y2)) <= Math.min(Math.max(a.y, a.y2), Math.max(b.y, b.y2)))
                    union(pk(a.x, a.y), pk(b.x, b.y));
            } else {
                const h = aH ? a : b, v = aH ? b : a;
                if (v.x >= Math.min(h.x, h.x2) && v.x <= Math.max(h.x, h.x2) &&
                    h.y >= Math.min(v.y, v.y2) && h.y <= Math.max(v.y, v.y2)) {
                    const cross = pk(v.x, h.y);
                    union(pk(h.x, h.y), cross);
                    union(pk(v.x, v.y), cross);
                }
            }
        }
        union(pk(a.x, a.y), pk(a.x2, a.y2));
    }
    routedLabels.forEach((rl, i) => {
        const pt = rl.ce.getPost(0);
        union(pk(pt.x, pt.y), `label:${rl.text}`);
    });

    // Map each union root -> nn (must be unique unless both are GND)
    const rootNode = new Map<string, number>();
    const bind = (id: string, nd: number, desc: string) => {
        const r = find(id);
        const eff = gndSet.has(nd) ? -1 : nd;
        const prev = rootNode.get(r);
        if (prev !== undefined && prev !== eff) {
            throw new Error(`<ccm ${name}> VISUAL_SHORT: drawn wires join node ${prev} and node ${eff} at ${desc}`);
        }
        rootNode.set(r, eff);
    };
    comps.forEach((c, ci) => c.nn.forEach((nd, p) => bind(pinId(ci, p), nd, `e${ci}.pin${p}`)));
    for (const [id, nd, desc] of bindLater) bind(id, nd, desc);

    // Every multi-pin net must collapse to ONE visual root (all pins + its external terminal wire endpoint)
    const netRoots = new Map<number, Set<string>>();
    comps.forEach((c, ci) => c.nn.forEach((nd, p) => {
        const eff = gndSet.has(nd) ? -1 : nd;
        if (!netRoots.has(eff)) netRoots.set(eff, new Set());
        netRoots.get(eff)!.add(find(pinId(ci, p)));
    }));
    termRefs.forEach((t, i) => {
        const eff = gndSet.has(t.node) ? -1 : t.node;
        if (!netRoots.has(eff)) netRoots.set(eff, new Set());
        netRoots.get(eff)!.add(find(`ext:${i}`));
    });
    for (const [nd, roots] of netRoots) {
        if (nd === -1) continue;
        // External terminals also sit on this net: count roots that contain this nd
        const rootsWithNode = new Set<string>();
        for (const [r, n] of rootNode) if (n === nd) rootsWithNode.add(r);
        if (rootsWithNode.size > 1 || roots.size > 1) {
            throw new Error(`<ccm ${name}> VISUAL_OPEN: node ${nd} is split into ${Math.max(roots.size, rootsWithNode.size)} disconnected drawn islands`);
        }
    }
}
