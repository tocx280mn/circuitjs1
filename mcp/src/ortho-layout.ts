/**
 * Native orthogonal element placement + shared A* schematic router.
 *
 * CircuitJS1 elements are ONLY drawn upright when placed horizontally (dy = 0)
 * or vertically (dx = 0). Placing a part across opposite corners of its
 * reservation box (dx = 64, dy = 48) draws diagonal resistors/switches/op-amps
 * and corrupts chip bounding boxes, making routed wires look disconnected.
 *
 * This module is shared by the top-level netlist builder (circuit-builder.ts)
 * and the internal <ccm> subcircuit layouter (ccm-layout.ts) so BOTH levels
 * get real, orthogonal, visibly wired schematics.
 */
import { Point } from "../../ts/Point";
import { WireElm } from "../../ts/WireElm";
import { WireRouter } from "../../ts/WireRouter";
import { ChipElm } from "../../ts/ChipElm";
import { GateElm } from "../../ts/GateElm";
import { GroundElm } from "../../ts/GroundElm";
import { RailElm } from "../../ts/RailElm";
import { LabeledNodeElm } from "../../ts/LabeledNodeElm";
import { CirSim } from "../../ts/CirSim";
import { UIManager } from "../../ts/UIManager";

export interface Box { x1: number; y1: number; x2: number; y2: number }
export interface PostOwner { ref: string; pin: number; net: string; ce?: any }

export function isGroundNet(net: string): boolean {
    return /^(GND|0|VSS)$/i.test(net);
}

/**
 * Position a real CircuitJS1 element at grid anchor (px, py) with native
 * orthogonal geometry:
 *  - ChipElm / SubcircuitElm / CustomLogicElm: horizontal top-edge anchor,
 *    dy = 0, width >= sizeX * cspc2 (chip body extends downward by sizeY*cspc2).
 *  - GroundElm: vertical stem downward (dx = 0, dy = 16).
 *  - RailElm: vertical stem upward (dx = 0, dy = -32).
 *  - LabeledNodeElm: horizontal 32px text stub.
 *  - Everything else (R, C, L, D, LED, switches, Schmitt, OpAmp, Pot, ...):
 *    strictly HORIZONTAL (dy = 0), left-to-right signal flow.
 */
export function setOrthoPosition(ce: any, px: number, py: number, wHint = 64, vertical = false): void {
    let dx = Math.max(64, Math.round(wHint / 16) * 16);
    let dy = 0;
    if (ce instanceof GroundElm) {
        dx = 0; dy = 16;
    } else if (ce instanceof RailElm) {
        dx = 0; dy = -32;
    } else if (ce instanceof LabeledNodeElm) {
        dx = 32; dy = 0;
    } else if (ce instanceof GateElm) {
        if (ce.gheight !== 16) ce.setSize(2);
        dx = Math.max(96, Math.round(wHint / 16) * 16);
        if (vertical) ce.setPosition(px, py, px, py + dx);
        else ce.setPosition(px, py, px + dx, py);
        ce.setPoints();
        snapPostsToGrid(ce);
        return;
    } else if (ce instanceof ChipElm) {
        if (typeof ce.setSize === "function" && ce.cspc2 !== 32) ce.setSize(2);
        ce.setPosition(px, py, px + Math.max(32, ce.sizeX * ce.cspc2), py);
        ce.setPoints();
        snapPostsToGrid(ce);
        return;
    } else if (ce?.isSubcircuitElm?.() || ce?.chip instanceof ChipElm) {
        ce.setPosition(px, py, px + 64, py);
        ce.setPoints();
        const chip = ce.chip as ChipElm;
        const w = Math.max(32, (chip?.sizeX ?? 2) * (chip?.cspc2 ?? 32));
        ce.setPosition(px, py, px + w, py);
        ce.setPoints();
        return;
    }
    const cls = ce.getClassName?.() ?? "";
    if ((cls === "OpAmpElm" || cls === "ComparatorElm") && typeof ce.setSize === "function" && ce.opheight !== 16) {
        ce.setSize(2);
    }
    if (vertical) { ce.setPosition(px, py, px, py + dx); }
    else { ce.setPosition(px, py, px + dx, py + dy); }
    ce.setPoints();
    snapPostsToGrid(ce);
}

/** Shift an element by <=8px if needed so its posts land exactly on the 16px routing grid. */
function snapPostsToGrid(ce: any): void {
    if (ce.getPostCount?.() < 1 || ce instanceof GroundElm || ce instanceof RailElm) return;
    const p0 = ce.getPost(0);
    if (!p0) return;
    const rx = ((p0.x % 16) + 16) % 16, ry = ((p0.y % 16) + 16) % 16;
    if (rx === 0 && ry === 0) return;
    if (rx > 0 && rx !== 8 || ry > 0 && ry !== 8) return; // non-grid-internal parts handled by stubs
    ce.setPosition(ce.x - rx, ce.y - ry, ce.x2 - rx, ce.y2 - ry);
    ce.setPoints();
}

/**
 * Real occupied bounding box AFTER orthogonal placement: body bbox + every post
 * with routing clearance + chip pin-label margin (pin text is drawn inside the
 * body near N/S edges and just outside stubs for tall labels).
 */
export function measureElementBox(ce: any, px: number, py: number, wHint = 64, clearance = 32, vertical = false): Box {
    setOrthoPosition(ce, px, py, wHint, vertical);
    let x1 = px - 16, y1 = py - 16, x2 = px + 16, y2 = py + 16;
    const bb = ce.boundingBox;
    if (bb && Number.isFinite(bb.x) && Number.isFinite(bb.width)) {
        x1 = Math.min(x1, bb.x);
        y1 = Math.min(y1, bb.y);
        x2 = Math.max(x2, bb.x + bb.width);
        y2 = Math.max(y2, bb.y + bb.height);
    }
    if (ce instanceof ChipElm && Array.isArray(ce.rectPointsX)) {
        for (let i = 0; i < 4; i++) {
            x1 = Math.min(x1, ce.rectPointsX[i]);
            y1 = Math.min(y1, ce.rectPointsY[i]);
            x2 = Math.max(x2, ce.rectPointsX[i]);
            y2 = Math.max(y2, ce.rectPointsY[i]);
        }
    }
    const n = ce.getPostCount();
    for (let i = 0; i < n; i++) {
        const p = ce.getPost(i);
        x1 = Math.min(x1, p.x - clearance);
        y1 = Math.min(y1, p.y - clearance);
        x2 = Math.max(x2, p.x + clearance);
        y2 = Math.max(y2, p.y + clearance);
    }
    // PotElm slider text ("label") sits ~32px below/above the body; LogicInput/Output draw text.
    const cls = ce.getClassName?.() ?? "";
    if (cls === "PotElm") { if (vertical) { x1 -= 16; x2 += 48; } else { y1 -= 16; y2 += 40; } }
    if (ce instanceof LabeledNodeElm) { x2 += Math.max(32, String(ce.text ?? "").length * 8); y1 -= 16; y2 += 16; }
    return {
        x1: Math.floor(x1 / 16) * 16,
        y1: Math.floor(y1 / 16) * 16,
        x2: Math.ceil(x2 / 16) * 16,
        y2: Math.ceil(y2 / 16) * 16,
    };
}

/**
 * Route every net into plain orthogonal WireElm segments using Prim's MST over
 * already-connected vertices of the net + CircuitJS1's obstacle-avoiding A*
 * WireRouter, splitting all T-junctions and HxV crossings so every junction is
 * a real shared electrical node in MNA.
 */
export function routeNetlist(args: {
    elms: any[];
    netPoints: Map<string, Point[]>;
    postOwner: Map<string, PostOwner>;
    bounds: Box;
    busLabelThreshold?: number;
    maxWireSpan?: number;
    addNetLabels?: boolean;
    /** Display label per net key (e.g. signal name instead of integer node id). */
    netNames?: Map<string, string>;
    /** Safe inside <ccm> (MNA skips wires/labels): wire local clusters and tag each cluster with net label. */
    labelWiredClusters?: boolean;
    /** When A* proves a net cannot route without crossing, fall back to local wiring (<=144px) + named net labels. */
    allowLabelFallback?: boolean;
    /** Emit one named <ln> per fully wired net (flat schematics: probe/control anchors & EDA net names). Default: !allowLabelFallback. */
    labelRoutedNets?: boolean;
    /** Post coords ("x,y") that already carry a LabeledNodeElm with this net's name (external <ccm> terminals). */
    preLabeledPosts?: Set<string>;
    initialWires?: Array<{ ax: number; ay: number; bx: number; by: number }>;
    widePad?: number;
}): { wireCount: number; labelCount: number } {
    const { elms, netPoints, postOwner, bounds } = args;
    const busLabelThreshold = args.busLabelThreshold ?? 8;
    const maxWireSpan = args.maxWireSpan ?? Infinity;
    const addNetLabels = args.addNetLabels ?? true;
    const labelOf = (net: string) => args.netNames?.get(net) ?? net;
    const pad = args.widePad ?? 1024;
    let wireCount = 0, labelCount = 0;
    const placedWires: Array<{ ax: number; ay: number; bx: number; by: number; net: string }> = [];
    for (const iw of args.initialWires ?? []) {
        const own = postOwner.get(`${iw.ax},${iw.ay}`) ?? postOwner.get(`${iw.bx},${iw.by}`);
        placedWires.push({ ...iw, net: own?.net ?? "\0initial" });
        wireCount++;
    }
    const segsIntersect = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean => {
        const aH = ay === by, cH = cy === dy;
        if (aH && cH) return ay === cy && Math.max(Math.min(ax, bx), Math.min(cx, dx)) <= Math.min(Math.max(ax, bx), Math.max(cx, dx));
        if (!aH && !cH) return ax === cx && Math.max(Math.min(ay, by), Math.min(cy, dy)) <= Math.min(Math.max(ay, by), Math.max(cy, dy));
        const [hx1, hx2, hy] = aH ? [Math.min(ax, bx), Math.max(ax, bx), ay] : [Math.min(cx, dx), Math.max(cx, dx), cy];
        const [vx, vy1, vy2] = aH ? [cx, Math.min(cy, dy), Math.max(cy, dy)] : [ax, Math.min(ay, by), Math.max(ay, by)];
        return vx >= hx1 && vx <= hx2 && hy >= vy1 && hy <= vy2;
    };
    const recordWire = (p: Point, q: Point, net: string) => {
        placedWires.push({ ax: p.x, ay: p.y, bx: q.x, by: q.y, net });
    };

    const overlapsBox = (b: Box) => elms.some((e: any) => {
        const bb = e.boundingBox;
        if (!bb || e instanceof WireElm) return false;
        return b.x1 < bb.x + bb.width && b.x2 > bb.x && b.y1 < bb.y + bb.height && b.y2 > bb.y;
    });

    const netOrder = [...netPoints.entries()].map(([net, pts]) => {
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const p of pts) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
        return { net, pts, fanout: new Set(pts.map(p => `${p.x},${p.y}`)).size, perim: (x2 - x1) + (y2 - y1) };
    }).sort((a, b) => {
        const aExt = a.pts.some(p => postOwner.get(`${p.x},${p.y}`)?.ref.startsWith("ext:")) ? 1 : 0;
        const bExt = b.pts.some(p => postOwner.get(`${p.x},${p.y}`)?.ref.startsWith("ext:")) ? 1 : 0;
        return (bExt - aExt) || (b.perim - a.perim) || (b.fanout - a.fanout);
    });

    let obstacleElms: any[] | null = null;
    const labelStems: Array<{ x1: number; y1: number; x2: number; y2: number; net: string }> = [];
    for (const e of elms) {
        if (e.getClassName?.() === "LabeledNodeElm") {
            const p0 = e.getPost?.(0);
            const ownNet = p0 ? postOwner.get(`${p0.x},${p0.y}`)?.net : undefined;
            labelStems.push({ x1: e.point1.x, y1: e.point1.y, x2: e.point2.x, y2: e.point2.y, net: ownNet ?? `\0label:${labelCount++}:${e.text}` });
        }
    }
    const rectBounds = { x: bounds.x1, y: bounds.y1, width: bounds.x2 - bounds.x1, height: bounds.y2 - bounds.y1 };
    const wideBounds = { x: rectBounds.x - pad, y: rectBounds.y - pad, width: rectBounds.width + 2 * pad, height: rectBounds.height + 2 * pad };

    function emitBusStub(pt: Point, net: string): boolean {
        if (args.preLabeledPosts?.has(`${pt.x},${pt.y}`)) return true; // external terminal IS already this net's label
        const own = postOwner.get(`${pt.x},${pt.y}`);
        const ce = own?.ce;
        let dx = -1, dy = 0;
        const chipPins = ce?.pins ?? ce?.chip?.pins;
        if (chipPins?.[own!.pin]) {
            const side = chipPins[own!.pin].side;
            if (side === 0) { dx = 0; dy = -1; } else if (side === 1) { dx = 0; dy = 1; }
            else if (side === 3) { dx = 1; dy = 0; } else { dx = -1; dy = 0; }
        } else if (ce) {
            const vert = Math.abs((ce.y2 ?? 0) - (ce.y ?? 0)) > Math.abs((ce.x2 ?? 0) - (ce.x ?? 0));
            if (ce.getPostCount?.() === 1) {
                if (ce instanceof GroundElm) { dx = 0; dy = 1; }
                else if (ce instanceof RailElm) { dx = 0; dy = -1; }
                else if (vert) { dx = 0; dy = 1; }
                else { dx = 1; dy = 0; }
            } else {
                const ownIdx = own!.pin;
                const lastIdx = ce.getPostCount() - 1;
                if (ownIdx === 0) { dx = vert ? 0 : -1; dy = vert ? -1 : 0; }
                else if (ownIdx === lastIdx) { dx = vert ? 0 : 1; dy = vert ? 1 : 0; }
                else {
                    const cx = ((ce.x ?? 0) + (ce.x2 ?? 0)) / 2, cy = ((ce.y ?? 0) + (ce.y2 ?? 0)) / 2;
                    if (vert) { dx = pt.x >= cx ? 1 : -1; dy = 0; }
                    else { dx = 0; dy = pt.y >= cy ? 1 : -1; }
                }
            }
        }
        const onSeg = (px: number, py: number, ax: number, ay: number, bx: number, by: number): boolean =>
            (ax === bx ? px === ax && py >= Math.min(ay, by) && py <= Math.max(ay, by)
                : ay === by ? py === ay && px >= Math.min(ax, bx) && px <= Math.max(ax, bx) : false);
        // A label stub may share ONLY its origin post `pt` with existing copper. If any later cell
        // of (pt -> tip] or of the <ln> stem lands on an existing wire (even of the SAME net), the
        // new <w> would duplicate/loop an existing edge -> CircuitJS "wire loop detected".
        const stubClear = (q: Point, lnEnd: Point): boolean => {
            if (overlapsBox({ x1: Math.min(q.x, lnEnd.x) - 2, y1: Math.min(q.y, lnEnd.y) - 2, x2: Math.max(q.x, lnEnd.x) + 2, y2: Math.max(q.y, lnEnd.y) + 2 })) return false;
            for (const [k, own] of postOwner) {
                if (own.net !== net) {
                    const [ox, oy] = k.split(",").map(Number);
                    if ((ox !== pt.x || oy !== pt.y) &&
                        (onSeg(ox, oy, pt.x, pt.y, q.x, q.y) || onSeg(ox, oy, q.x, q.y, lnEnd.x, lnEnd.y))) return false;
                }
            }
            const tail: Point[] = [];
            const ux = Math.sign(q.x - pt.x), uy = Math.sign(q.y - pt.y);
            const stubSteps = (Math.abs(q.x - pt.x) + Math.abs(q.y - pt.y)) / 16;
            for (let st = 1; st <= stubSteps; st++) tail.push(new Point(pt.x + ux * st * 16, pt.y + uy * st * 16));
            const lnSteps = (Math.abs(lnEnd.x - q.x) + Math.abs(lnEnd.y - q.y)) / 16;
            for (let st = 1; st <= lnSteps; st++) tail.push(new Point(q.x + ux * st * 16, q.y + uy * st * 16));
            for (const pw of placedWires) {
                if (pw.net !== net && segsIntersect(pt.x, pt.y, q.x, q.y, pw.ax, pw.ay, pw.bx, pw.by)) return false;
                for (const c of tail) if (onSeg(c.x, c.y, pw.ax, pw.ay, pw.bx, pw.by)) return false;
            }
            for (const ls of labelStems) {
                for (const c of tail) if (onSeg(c.x, c.y, ls.x1, ls.y1, ls.x2, ls.y2)) return false;
            }
            return true;
        };
        let tip = new Point(pt.x, pt.y);
        const dirs: Array<[number, number]> = [[dx, dy], [dy, -dx], [-dy, dx], [-dx, -dy]];
        outer: for (const [ux, uy] of dirs) {
            if (ux === 0 && uy === 0) continue;
            for (const len of [32, 16]) {
                const cand = new Point(pt.x + ux * len, pt.y + uy * len);
                const lnTip = new Point(cand.x + ux * 32, cand.y + uy * 32);
            const minLx = Math.min(cand.x, lnTip.x), maxLx = Math.max(cand.x, lnTip.x);
            const minLy = Math.min(cand.y, lnTip.y), maxLy = Math.max(cand.y, lnTip.y);
            if (stubClear(cand, lnTip) && !overlapsBox({ x1: minLx - 2, y1: minLy - 2, x2: maxLx + 2, y2: maxLy + 2 })) {
                tip = cand; dx = ux; dy = uy; break outer;
            }
            }
        }
        const gotStub = tip.x !== pt.x || tip.y !== pt.y;
        if (gotStub) {
            const w = new WireElm(pt.x, pt.y);
            w.setPosition(pt.x, pt.y, tip.x, tip.y);
            w.setPoints();
            elms.push(w);
            recordWire(pt, tip, net);
            wireCount++;
        }
        const ln: any = CirSim.constructElement("LabeledNodeElm", tip.x, tip.y);
        ln.setPosition(tip.x, tip.y, tip.x + dx * 32, tip.y + dy * 32);
        ln.text = labelOf(net);
        ln.setPoints();
        elms.push(ln);
        labelStems.push({ x1: ln.point1.x, y1: ln.point1.y, x2: ln.point2.x, y2: ln.point2.y, net });
        labelCount++;
        return gotStub;
    }


    const orderedPasses = [
        ...netOrder.filter(n => new Set(n.pts.map(p => `${p.x},${p.y}`)).size <= busLabelThreshold),
        ...netOrder.filter(n => new Set(n.pts.map(p => `${p.x},${p.y}`)).size > busLabelThreshold),
    ];
    for (const { net, pts } of orderedPasses) {
        const uniq: Point[] = [];
        const seen = new Set<string>();
        for (const pt of pts) {
            const k = `${pt.x},${pt.y}`;
            if (!seen.has(k)) { seen.add(k); uniq.push(pt); }
        }
        if (uniq.length === 0) continue;

        // Single-linkage clustering: nearby pins (Manhattan <= maxWireSpan) are wired together;
        // distant clusters are joined electrically via a shared LabeledNodeElm name.
        let clusters: Point[][] = [uniq];
        if (Number.isFinite(maxWireSpan) && uniq.length > 1 && uniq.length <= busLabelThreshold) {
            const cp = uniq.map((_, i) => i);
            const cfind = (i: number): number => cp[i] === i ? i : (cp[i] = cfind(cp[i]));
            for (let i = 0; i < uniq.length; i++)
                for (let j = i + 1; j < uniq.length; j++)
                    if (Math.abs(uniq[i].x - uniq[j].x) + Math.abs(uniq[i].y - uniq[j].y) <= maxWireSpan)
                        cp[cfind(i)] = cfind(j);
            const byRoot = new Map<number, Point[]>();
            uniq.forEach((pt, i) => {
                const r = cfind(i);
                if (!byRoot.has(r)) byRoot.set(r, []);
                byRoot.get(r)!.push(pt);
            });
            clusters = [...byRoot.values()];
        }

        if (uniq.length > busLabelThreshold) {
            // High-fanout bus: outward stub + net label per unique pin coordinate.
            // Each stub roots at a real component post, so SimulationManager's wire-closure
            // pass resolves every label acyclically (unlike labels stacked on routed posts).
            for (const pt of uniq) emitBusStub(pt, net);
            continue;
        }
        if (clusters.length > 1) {
            if (args.labelWiredClusters) {
                // Inside <ccm>: wire each local cluster with real <w> segments and join
                // distant clusters visually via the shared signal-name label.
                for (const cl of clusters) {
                    if (cl.length === 1) { emitBusStub(cl[0], net); continue; }
                    const se = elms.length, sw = placedWires.length, ss = labelStems.length, sl = labelCount;
                    const clPre = cl.some(pt => args.preLabeledPosts?.has(`${pt.x},${pt.y}`));
                    try { routeCluster(cl, net, !clPre); }
                    catch (err: any) {
                        if (!args.allowLabelFallback || !/ROUTING_FAILED|ROUTING_WIRE_CROSS|ROUTING_PIN_SHORT/.test(String(err?.message))) throw err;
                        elms.length = se; placedWires.length = sw; labelStems.length = ss; labelCount = sl;
                        for (const pt of cl) emitBusStub(pt, net);
                    }
                }
            } else {
                for (const pt of uniq) emitBusStub(pt, net);
            }
            continue;
        }
        if (uniq.length === 1) {
            if (!addNetLabels) continue;
            emitBusStub(uniq[0], net);
            continue;
        }
        if (args.allowLabelFallback) {
            const savedElms = elms.length, savedWires = placedWires.length, savedStems = labelStems.length, savedLabels = labelCount;
            try {
                routeCluster(uniq, net);
            } catch (err: any) {
                if (!/ROUTING_FAILED|ROUTING_WIRE_CROSS|ROUTING_PIN_SHORT/.test(String(err?.message))) throw err;
                elms.length = savedElms;
                placedWires.length = savedWires;
                labelStems.length = savedStems;
                labelCount = savedLabels;
                // Planar channel is full for a full-span trunk: wire only immediate local peers
                // (<=144px, e.g. rheostat wiper<->end or touching posts) and join groups by signal label.
                const localSpan = 144;
                const cp = uniq.map((_, i) => i);
                const cfind = (i: number): number => cp[i] === i ? i : (cp[i] = cfind(cp[i]));
                for (let i = 0; i < uniq.length; i++)
                    for (let j = i + 1; j < uniq.length; j++)
                        if (Math.abs(uniq[i].x - uniq[j].x) + Math.abs(uniq[i].y - uniq[j].y) <= localSpan)
                            cp[cfind(i)] = cfind(j);
                const byRoot = new Map<number, Point[]>();
                uniq.forEach((pt, i) => {
                    const r = cfind(i);
                    if (!byRoot.has(r)) byRoot.set(r, []);
                    byRoot.get(r)!.push(pt);
                });
                const needLabels = byRoot.size > 1 || (addNetLabels && !!args.labelRoutedNets);
                for (const mini of byRoot.values()) {
                    if (mini.length === 1) { emitBusStub(mini[0], net); continue; }
                    const se = elms.length, sw = placedWires.length, ss = labelStems.length, sl = labelCount;
                    const alreadyLabeled = mini.some(pt => args.preLabeledPosts?.has(`${pt.x},${pt.y}`));
                    try { routeCluster(mini, net, needLabels && !alreadyLabeled); }
                    catch (err2: any) {
                        if (!/ROUTING_FAILED|ROUTING_WIRE_CROSS|ROUTING_PIN_SHORT/.test(String(err2?.message))) throw err2;
                        elms.length = se; placedWires.length = sw; labelStems.length = ss; labelCount = sl;
                        for (const pt of mini) emitBusStub(pt, net);
                    }
                }
            }
        } else {
            routeCluster(uniq, net);
        }
    }
    return { wireCount, labelCount };

    function routeCluster(uniq: Point[], net: string, forceLabel = false): void {
        const connected: Point[] = [uniq[0]];
        const pending = new Set<number>(uniq.map((_, i) => i).slice(1));
        const netSegs: Array<[Point, Point]> = [];
        (UIManager as any).theUI = (CirSim as any).theApp?.ui ?? (UIManager as any).theUI;

        while (pending.size > 0) {
            let bestA: Point | null = null, bestB = -1, bestD = Infinity;
            for (const a of connected) {
                for (const b of pending) {
                    const d = Math.abs(a.x - uniq[b].x) + Math.abs(a.y - uniq[b].y);
                    if (d < bestD) { bestD = d; bestA = a; bestB = b; }
                }
            }
            const target = uniq[bestB];
            const a0 = bestA!, b0 = target;
            const gs = new Point(Math.round(a0.x / 16) * 16, Math.round(a0.y / 16) * 16);
            const gt = new Point(Math.round(b0.x / 16) * 16, Math.round(b0.y / 16) * 16);
            let mid: Point[] | null = null;
            if (gs.x === gt.x && gs.y === gt.y) mid = [gs];
            for (const bnds of [rectBounds, wideBounds]) {
                if (mid) break;
                try {
                    const router = new WireRouter();
                    // Exclude LabeledNodeElm text boxes from body obstacles (their wide textRect
                    // forms a solid wall over the input terminal column); block only their thin stem instead.
                    if (!obstacleElms) obstacleElms = elms.filter(e => e.getClassName?.() !== "LabeledNodeElm");
                    router.initGrid({ x: gs.x, y: gs.y, x2: gt.x, y2: gt.y } as any, 16, obstacleElms, bnds);
                    for (const ln of labelStems) {
                        if (ln.net === net) continue;
                        const steps = Math.max(Math.abs(ln.x2 - ln.x1), Math.abs(ln.y2 - ln.y1)) / 16;
                        for (let st = 0; st <= steps; st++) {
                            const lx = ln.x1 + Math.sign(ln.x2 - ln.x1) * st * 16;
                            const ly = ln.y1 + Math.sign(ln.y2 - ln.y1) * st * 16;
                            if ((lx !== gs.x || ly !== gs.y) && (lx !== gt.x || ly !== gt.y)) router.addObstaclePoint(lx, ly);
                        }
                    }
                    // Plain <w> crossings ARE electrical junctions in CircuitJS1 (unlike RoutedWireElm).
                    // WireRouter only blocks parallel overlap by default, so explicitly mark every cell
                    // occupied by a DIFFERENT net's wire as a hard OBSTACLE to forbid HxV cross-shorts.
                    for (const pw of placedWires) {
                        if (pw.net === net) continue;
                        const steps = Math.max(Math.abs(pw.bx - pw.ax), Math.abs(pw.by - pw.ay)) / 16;
                        for (let st = 0; st <= steps; st++) {
                            const wx = pw.ax + Math.sign(pw.bx - pw.ax) * st * 16;
                            const wy = pw.ay + Math.sign(pw.by - pw.ay) * st * 16;
                            if ((wx !== gs.x || wy !== gs.y) && (wx !== gt.x || wy !== gt.y))
                                router.addObstaclePoint(wx, wy);
                        }
                    }
                    router.clearPoint(gs.x, gs.y);
                    router.clearPoint(gt.x, gt.y);
                    const routed = router.routeWire(gs.x, gs.y, gt.x, gt.y);
                    if (routed.length >= 2) mid = routed;
                } catch { /* try wider bounds */ }
            }
            if (!mid) {
                throw new Error(`ROUTING_FAILED on net "${net}": no collision-free 16px path from (${a0.x},${a0.y}) to (${b0.x},${b0.y}). Increase component spacing.`);
            }
            const path: Point[] = [];
            if (a0.x !== gs.x || a0.y !== gs.y) path.push(a0, new Point(a0.x, gs.y));
            path.push(...mid);
            if (b0.x !== gt.x || b0.y !== gt.y) path.push(new Point(b0.x, gt.y), b0);
            const clean: Point[] = [];
            for (const pt of path) {
                const last = clean[clean.length - 1];
                if (!last || last.x !== pt.x || last.y !== pt.y) clean.push(pt);
            }
            for (let s = 0; s + 1 < clean.length; s++) {
                netSegs.push([clean[s], clean[s + 1]]);
                if (s > 0) connected.push(new Point(clean[s].x, clean[s].y));
            }
            connected.push(new Point(target.x, target.y));
            pending.delete(bestB);
        }

        const vertexKeys = new Set<string>();
        const vertexPts = new Map<string, Point>();
        const vkey = (p: Point) => `${p.x},${p.y}`;
        for (const [a, b] of netSegs) {
            for (const p of [a, b]) { vertexKeys.add(vkey(p)); vertexPts.set(vkey(p), p); }
        }
        for (let i = 0; i < netSegs.length; i++) {
            for (let j = i + 1; j < netSegs.length; j++) {
                const [a, b] = netSegs[i], [c, d] = netSegs[j];
                const abH = a.y === b.y, cdH = c.y === d.y;
                if (abH === cdH) continue;
                const [h1, h2] = abH ? [a, b] : [c, d];
                const [v1, v2] = abH ? [c, d] : [a, b];
                const ix = v1.x, iy = h1.y;
                if (ix > Math.min(h1.x, h2.x) && ix < Math.max(h1.x, h2.x) &&
                    iy > Math.min(v1.y, v2.y) && iy < Math.max(v1.y, v2.y)) {
                    const p = new Point(ix, iy);
                    vertexKeys.add(vkey(p)); vertexPts.set(vkey(p), p);
                }
            }
        }
        const edgeMap = new Map<string, [string, string, Point, Point]>();
        for (const [a, b] of netSegs) {
            const horiz = a.y === b.y;
            const onSeg = [...vertexKeys].filter(k => {
                const p = vertexPts.get(k)!;
                if (horiz) return p.y === a.y && p.x > Math.min(a.x, b.x) && p.x < Math.max(a.x, b.x);
                return p.x === a.x && p.y > Math.min(a.y, b.y) && p.y < Math.max(a.y, b.y);
            }).map(k => vertexPts.get(k)!).sort((p, q) => horiz ? p.x - q.x : p.y - q.y);
            const chain = [a, ...onSeg, b];
            for (let s = 0; s + 1 < chain.length; s++) {
                const p = chain[s], q = chain[s + 1];
                if (p.x === q.x && p.y === q.y) continue;
                const kp = vkey(p), kq = vkey(q);
                const ek = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
                if (!edgeMap.has(ek)) edgeMap.set(ek, [kp, kq, p, q]);
            }
        }
        const parent = new Map<string, string>();
        const find = (x: string): string => {
            let r = x;
            while (parent.get(r) && parent.get(r) !== r) r = parent.get(r)!;
            let cur = x;
            while (cur !== r) { const nxt = parent.get(cur)!; parent.set(cur, r); cur = nxt; }
            return r;
        };
        for (const [kp, kq, p, q] of edgeMap.values()) {
            for (const pw of placedWires) {
                if (pw.net !== net && segsIntersect(p.x, p.y, q.x, q.y, pw.ax, pw.ay, pw.bx, pw.by)) {
                    throw new Error(`ROUTING_WIRE_CROSS on net "${net}": segment (${p.x},${p.y})->(${q.x},${q.y}) crosses net "${pw.net}" wire (${pw.ax},${pw.ay})->(${pw.bx},${pw.by})`);
                }
            }
            for (const end of [p, q]) {
                const own = postOwner.get(vkey(end));
                if (own && own.net !== net) {
                    const otherPt = end === p ? q : p;
                    throw new Error(`ROUTING_PIN_SHORT on net "${net}": wire endpoint (${end.x},${end.y}) touches ${own.ref} pin ${own.pin} [${own.net}]`);
                }
            }
            const rp = find(kp), rq = find(kq);
            if (rp === rq) continue;
            parent.set(rp, rq);
            // Never emit a <w> over copper of this same net that already covers every 16px cell
            // (e.g. an earlier outward label stub); parallel <w> edges trigger "wire loop detected".
            const steps = (Math.abs(q.x - p.x) + Math.abs(q.y - p.y)) / 16;
            const sx = Math.sign(q.x - p.x), sy = Math.sign(q.y - p.y);
            let alreadyCopper = steps > 0;
            for (let st = 0; st <= steps && alreadyCopper; st++) {
                const cx = p.x + sx * st * 16, cy = p.y + sy * st * 16;
                alreadyCopper = placedWires.some(pw => pw.net === net &&
                    (pw.ax === pw.bx ? cx === pw.ax && cy >= Math.min(pw.ay, pw.by) && cy <= Math.max(pw.ay, pw.by)
                        : pw.ay === pw.by ? cy === pw.ay && cx >= Math.min(pw.ax, pw.bx) && cx <= Math.max(pw.ax, pw.bx) : false));
            }
            // Inside <ccm>, escape/bus stubs intentionally share copper (MNA uses nn). Only skip in
            // flat labelRoutedNets mode where a post-route info stub could duplicate a routed <w>.
            if (alreadyCopper && !!args.labelRoutedNets) continue;
            const w = new WireElm(p.x, p.y);
            w.setPosition(p.x, p.y, q.x, q.y);
            w.setPoints();
            elms.push(w);
            recordWire(p, q, net);
            wireCount++;
        }
        if (forceLabel || (addNetLabels && (args.labelRoutedNets ?? !args.allowLabelFallback))) {
            // Join this wired island to its peers via ONE outward-stubbed label on a real post
            // (never drop a <ln> on top of an already-wired post: SimulationManager's label pass
            // requires every label to root at a wire tip).
            const candidates = [...uniq].sort((a, b) => b.x - a.x || a.y - b.y);
            for (const anchor of candidates) {
                const before = labelCount;
                if (emitBusStub(anchor, net)) break;
                if (labelCount > before) break;
            }
        }
    }
}

/** Tight symbol-body box (leads or chip rectangle, excluding wire stubs) for overlap checks. */
export function measureBodyBox(ce: any, px: number, py: number, wHint = 64, vertical = false): Box {
    setOrthoPosition(ce, px, py, wHint, vertical);
    let x1 = Math.min(ce.x, ce.x2), y1 = Math.min(ce.y, ce.y2);
    let x2 = Math.max(ce.x, ce.x2), y2 = Math.max(ce.y, ce.y2);
    if (ce instanceof ChipElm && Array.isArray(ce.rectPointsX)) {
        x1 = Math.min(...ce.rectPointsX); x2 = Math.max(...ce.rectPointsX);
        y1 = Math.min(...ce.rectPointsY); y2 = Math.max(...ce.rectPointsY);
        return { x1, y1, x2, y2 };
    }
    if (ce?.chip instanceof ChipElm && Array.isArray(ce.chip.rectPointsX)) {
        const ch = ce.chip;
        return {
            x1: Math.min(...ch.rectPointsX), x2: Math.max(...ch.rectPointsX),
            y1: Math.min(...ch.rectPointsY), y2: Math.max(...ch.rectPointsY),
        };
    }
    const bb = ce.boundingBox;
    if (ce.lead1 && ce.lead2) {
        const lx1 = Math.min(ce.lead1.x, ce.lead2.x), lx2 = Math.max(ce.lead1.x, ce.lead2.x);
        const ly1 = Math.min(ce.lead1.y, ce.lead2.y), ly2 = Math.max(ce.lead1.y, ce.lead2.y);
        const horiz = Math.abs(ce.x2 - ce.x) >= Math.abs(ce.y2 - ce.y);
        if (bb && Number.isFinite(bb.width)) {
            if (horiz) {
                x1 = lx1; x2 = lx2;
                y1 = Math.min(ly1, bb.y); y2 = Math.max(ly2, bb.y + bb.height);
            } else {
                y1 = ly1; y2 = ly2;
                x1 = Math.min(lx1, bb.x); x2 = Math.max(lx2, bb.x + bb.width);
            }
        } else {
            x1 = lx1; x2 = lx2; y1 = ly1; y2 = ly2;
        }
    }
    const pad = 2;
    if (ce.getClassName?.() === "PotElm" && ce.post3) {
        x1 = Math.min(x1, ce.post3.x - pad); x2 = Math.max(x2, ce.post3.x + pad);
        y1 = Math.min(y1, ce.post3.y - pad); y2 = Math.max(y2, ce.post3.y + pad);
    }
    return { x1: x1 - pad, y1: y1 - pad, x2: x2 + pad, y2: y2 + pad };
}
