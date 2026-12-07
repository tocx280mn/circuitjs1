/**
 * Declarative netlist -> real CircuitJS1 schematic builder.
 *
 * An AI (or user) describes components by reference designator and NAMED NETS
 * (using physical DIP pin numbers for real ICs like 74HC00, LM324, LM339, NE555,
 * CD4017, 74HC74, 74HC138, 74HC151, 74HC163, 74HC595, CD4511...).
 *
 * The builder:
 *  1. Validates every connection against real datasheet pinouts (power pins,
 *     floating CMOS inputs, op-amp rails, LM339 open-collector pull-ups...).
 *  2. Expands physical DIP ICs into CircuitJS1 primitives (packing gates and
 *     tying unused inputs safely to GND/VCC just like on a real board).
 *  3. Places elements on a clean grid and routes wires with CircuitJS1's own
 *     obstacle-avoiding A* WireRouter (RoutedWireElm).
 *  4. Re-loads the generated XML into the real engine and verifies that the
 *     electrical node count equals the expected net count (catches any short or
 *     missed junction automatically).
 */
import { HeadlessCircuit } from "./engine";
import { REAL_ICS, type BuildIssue } from "./parts-db";
import { CirSim } from "../../ts/CirSim";
import { CircuitXMLDeserializer } from "../../ts/CircuitXMLDeserializer";
import { CircuitXMLSerializer } from "../../ts/CircuitXMLSerializer";
import { WireRouter } from "../../ts/WireRouter";
import { WireElm } from "../../ts/WireElm";
import { Point } from "../../ts/Point";
import { TextElm } from "../../ts/TextElm";
import { UIManager } from "../../ts/UIManager";

export interface NetlistComponent {
    id: string;
    /** Passive/simulator type ("resistor", "capacitor", "led", "pot", "rheostat", "opamp", ...)
     *  OR a real DIP part number from REAL_ICS ("74HC00", "LM339", "NE555", "TL074", ...). */
    type: string;
    value?: string | number;
    /**
     * For 2/3-pin parts: ordered net names in post order, e.g. ["VIN", "N1"].
     * For DIP ICs: { "1": "A", "2": "B", "3": "Y1", "7": "GND", "14": "+5V" } (1-based DIP pin numbers;
     * named pins like "VCC"/"GND"/"1A" are also accepted and resolved via the datasheet).
     */
    pins: string[] | Record<string, string>;
    /** Optional overrides: { position, maxOut, minOut, model, x, y, closed, hiV, invert, ... } */
    options?: Record<string, any>;
}

export interface NetlistSpec {
    title?: string;
    timeStep?: number;
    /**
     * Power rails to instantiate as DC sources to GND, e.g. { "+5V": 5, "+12V": 12, "-12V": -12 }.
     * If omitted, rails named +<N>V / -<N>V are auto-created when used.
     */
    supplies?: Record<string, number>;
    /** When true (default), automatically add 100nF decoupling per DIP IC to GND/+5V. */
    decoupling?: boolean;
    /** Embedded <ccm> / <clm> model definitions (XML fragments) usable by type:"subcircuit"/"customlogic". */
    customChipModels?: string;
    /** Nets with more unique pins than this use EDA-style net labels (LabeledNodeElm) instead of long bus wires. Default 8; Infinity forces all-wire routing. */
    busLabelThreshold?: number;
    /** Explicit net names allowed to have only 1 connected pin (e.g. an intentionally unconnected test pad). */
    allowSinglePinNets?: string[];
    /** Optional initial browser viewport saved as vw="scale tx ty" so large schematics open on the control panel. */
    view?: { scale: number; x?: number; y?: number };
    components: NetlistComponent[];
}

const GROUND_NAMES = new Set(["GND", "0", "VSS", "AGND", "DGND"]);

export function isGroundNet(net: string): boolean {
    return GROUND_NAMES.has(net.toUpperCase());
}

/** Parse engineering values: "10k" -> 10000, "100n" -> 1e-7, "4.7kΩ" -> 4700, "1M"/"1meg" -> 1e6, "2.2m" -> 0.0022 */
export function parseEng(v: string | number | undefined, fallback = 0): number {
    if (v == null) return fallback;
    if (typeof v === "number") return v;
    const s = v.trim().replace(/[ΩΩ]/g, "").replace(/(ohms?|farads?|henry|volts?|[FHV])$/i, "");
    const m = s.match(/^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-zA-Zµ]*)$/i);
    if (!m) return fallback;
    const num = parseFloat(m[1]);
    const suf = m[2];
    const mult: Record<string, number> = {
        "": 1, p: 1e-12, n: 1e-9, u: 1e-6, "µ": 1e-6, m: 1e-3,
        k: 1e3, K: 1e3, M: 1e6, meg: 1e6, MEG: 1e6, g: 1e9, G: 1e9,
    };
    const factor = Object.hasOwn(mult, suf) ? mult[suf] : mult[suf.toLowerCase()];
    if (factor === undefined) throw new Error(`Cannot parse engineering value "${v}"`);
    return num * factor;
}

interface Primitive {
    ref: string;
    className: string;
    xmlTag?: string;
    flags: number;
    attrs: Record<string, string | number | boolean>;
    nets: string[]; // net name per post index ("" = leave open)
    ce: any;
    category: number; // layout column group: 0 inputs/supplies, 1 passives/small, 2 chips/opamps, 3 outputs
    width: number;
    height: number;
}

interface DipGate {
    inputs: number[];
    output: number;
}

interface DipSpec {
    kind: "quad2" | "nor2" | "hexInv" | "dualDFF" | "quadOpAmp" | "dualOpAmp" | "singleOpAmp" | "quadComp" | "timer555" | "cd4017" | "mux151" | "dmux138" | "ctr163" | "bcd4511" | "shift595" | "uln2003" | "l293d";
    className: string;
    vccPin: number;
    gndPin: number;
    gates?: DipGate[];
    /** map from DIP pin number -> primitive post index (for single-primitive chips) */
    pinMap?: Record<number, number>;
    /** default net tie-offs for optional pins if omitted by user: "VCC" | "GND" */
    defaults?: Record<number, "VCC" | "GND">;
}

const QUAD_STD: DipGate[] = [
    { inputs: [1, 2], output: 3 },
    { inputs: [4, 5], output: 6 },
    { inputs: [9, 10], output: 8 },
    { inputs: [12, 13], output: 11 },
];
const QUAD_NOR: DipGate[] = [
    { inputs: [2, 3], output: 1 },
    { inputs: [5, 6], output: 4 },
    { inputs: [8, 9], output: 10 },
    { inputs: [11, 12], output: 13 },
];
const QUAD_OA: DipGate[] = [
    { inputs: [2, 3], output: 1 },   // IN-, IN+
    { inputs: [6, 5], output: 7 },
    { inputs: [9, 10], output: 8 },
    { inputs: [13, 12], output: 14 },
];
const QUAD_CMP: DipGate[] = [
    { inputs: [4, 5], output: 2 },   // ComparatorElm post0 = IN- ("-" on symbol), post1 = IN+ ("+" on symbol)
    { inputs: [6, 7], output: 1 },
    { inputs: [8, 9], output: 14 },
    { inputs: [10, 11], output: 13 },
];

export const DIP_SPECS: Record<string, DipSpec> = {
    "74HC00": { kind: "quad2", className: "NandGateElm", vccPin: 14, gndPin: 7, gates: QUAD_STD },
    "74HC08": { kind: "quad2", className: "AndGateElm", vccPin: 14, gndPin: 7, gates: QUAD_STD },
    "74HC32": { kind: "quad2", className: "OrGateElm", vccPin: 14, gndPin: 7, gates: QUAD_STD },
    "74HC86": { kind: "quad2", className: "XorGateElm", vccPin: 14, gndPin: 7, gates: QUAD_STD },
    "74HC02": { kind: "nor2", className: "NorGateElm", vccPin: 14, gndPin: 7, gates: QUAD_NOR },
    "74HC04": {
        kind: "hexInv", className: "InverterElm", vccPin: 14, gndPin: 7,
        gates: [1, 3, 5, 13, 11, 9].map((p, i) => ({ inputs: [p], output: [2, 4, 6, 12, 10, 8][i] })),
    },
    "74HC14": {
        kind: "hexInv", className: "InvertingSchmittElm", vccPin: 14, gndPin: 7,
        gates: [1, 3, 5, 13, 11, 9].map((p, i) => ({ inputs: [p], output: [2, 4, 6, 12, 10, 8][i] })),
    },
    "74HC74": { kind: "dualDFF", className: "DFlipFlopElm", vccPin: 14, gndPin: 7, defaults: { 1: "VCC", 4: "VCC", 13: "VCC", 10: "VCC" } },
    "LM324": { kind: "quadOpAmp", className: "OpAmpElm", vccPin: 4, gndPin: 11, gates: QUAD_OA },
    "TL074": { kind: "quadOpAmp", className: "OpAmpElm", vccPin: 4, gndPin: 11, gates: QUAD_OA },
    "LM358": { kind: "dualOpAmp", className: "OpAmpElm", vccPin: 8, gndPin: 4, gates: QUAD_OA.slice(0, 2) },
    "TL072": { kind: "dualOpAmp", className: "OpAmpElm", vccPin: 8, gndPin: 4, gates: QUAD_OA.slice(0, 2) },
    "LM741": { kind: "singleOpAmp", className: "OpAmpElm", vccPin: 7, gndPin: 4, gates: [{ inputs: [2, 3], output: 6 }] },
    "LM339": { kind: "quadComp", className: "ComparatorElm", vccPin: 3, gndPin: 12, gates: QUAD_CMP },
    "NE555": {
        kind: "timer555", className: "TimerElm", vccPin: 8, gndPin: 1,
        pinMap: { 7: 0, 2: 1, 6: 2, 8: 3, 5: 4, 3: 5, 4: 6, 1: 7 },
        defaults: { 4: "VCC" },
    },
    "CD4017": { kind: "cd4017", className: "RingCounterElm", vccPin: 16, gndPin: 8, defaults: { 13: "GND", 15: "GND" } },
    "74HC151": {
        kind: "mux151", className: "MultiplexerElm", vccPin: 16, gndPin: 8,
        pinMap: { 4: 0, 3: 1, 2: 2, 1: 3, 15: 4, 14: 5, 13: 6, 12: 7, 11: 8, 10: 9, 9: 10, 5: 11 },
        defaults: { 7: "GND" },
    },
    "74HC138": { kind: "dmux138", className: "DeMultiplexerElm", vccPin: 16, gndPin: 8, defaults: { 4: "GND", 5: "GND", 6: "VCC" } },
    "74HC163": {
        kind: "ctr163", className: "Counter2Elm", vccPin: 16, gndPin: 8,
        pinMap: { 11: 0, 12: 1, 13: 2, 14: 3, 6: 4, 5: 5, 4: 6, 3: 7, 2: 8, 1: 9, 7: 10, 15: 11, 9: 12, 10: 13 },
        defaults: { 1: "VCC", 7: "VCC", 9: "VCC", 10: "VCC", 3: "GND", 4: "GND", 5: "GND", 6: "GND" },
    },
    "CD4511": {
        kind: "bcd4511", className: "SevenSegDecoderElm", vccPin: 16, gndPin: 8,
        pinMap: { 13: 0, 12: 1, 11: 2, 10: 3, 9: 4, 15: 5, 14: 6, 6: 7, 2: 8, 1: 9, 7: 10 },
        defaults: { 3: "VCC", 4: "VCC", 5: "GND" },
    },
    "74HC595": { kind: "shift595", className: "SipoShiftElm", vccPin: 16, gndPin: 8, defaults: { 10: "VCC", 13: "GND" } },
    "ULN2003A": { kind: "uln2003", className: "NDarlingtonElm", vccPin: 9, gndPin: 8 },
};

const ALIASES: Record<string, string> = {
    "CD4017B": "CD4017", "4017": "CD4017", "CD4511BE": "CD4511", "4511": "CD4511",
    "NE555P": "NE555", "555": "NE555", "LM324N": "LM324", "TL074CN": "TL074",
    "LM358P": "LM358", "TL072CP": "TL072", "LM741CN": "LM741", "LM339N": "LM339",
    "SN74HC00N": "74HC00", "SN74HC04N": "74HC04", "SN74HC08N": "74HC08",
    "SN74HC32N": "74HC32", "SN74HC86N": "74HC86", "SN74HC74N": "74HC74",
    "SN74HC595N": "74HC595", "SN74HC138N": "74HC138", "SN74HC151N": "74HC151",
    "SN74HC163N": "74HC163", "ULN2003AN": "ULN2003A",
};

export function normalizeIC(part: string): string {
    const up = part.trim().toUpperCase();
    return ALIASES[up] ?? up;
}

export interface BuiltCircuit {
    xml: string;
    title: string;
    issues: BuildIssue[];
    nets: string[];
    expectedNetCount: number;
    actualNodeCount: number;
    routingVerified: boolean;
    autoAdded: string[];
    pinTable: Array<{ ref: string; part: string; pin: string; net: string; x: number; y: number }>;
    bom: ReturnType<typeof import("./parts-db").buildRealWorldReport>;
}

function resolveDipPins(comp: NetlistComponent, icKey: string): { byNum: Map<number, string>; issues: BuildIssue[] } {
    const issues: BuildIssue[] = [];
    const ic = REAL_ICS[icKey];
    const byNum = new Map<number, string>();
    if (Array.isArray(comp.pins))
        throw new Error(`${comp.id} (${icKey}): DIP ICs require pins as an object keyed by DIP pin number (1..N) or datasheet pin name.`);
    for (const [rawKey, net] of Object.entries(comp.pins ?? {})) {
        if (!net) continue;
        let pinNum: number | null = null;
        if (/^\d+$/.test(rawKey)) {
            pinNum = parseInt(rawKey);
        } else if (ic) {
            const target = rawKey.trim().toUpperCase().replace(/\s*\(.*\)/, "");
            for (const [numStr, name] of Object.entries(ic.pins)) {
                const nm = name.toUpperCase().replace(/\s*\(.*\)/, "");
                const base = nm.split(/[\s/]+/)[0];
                if (nm === target || base === target || (target === "VDD" && (nm === "VCC" || nm.startsWith("VDD"))) ||
                    (target === "VCC" && (nm.startsWith("VCC") || nm.startsWith("VDD") || nm === "V+")) ||
                    (target === "V+" && nm === "V+") || (target === "V-" && (nm === "V-" || nm.startsWith("V-"))) ||
                    (target === "GND" && (nm === "GND" || nm.startsWith("VSS")))) {
                    pinNum = parseInt(numStr);
                    break;
                }
            }
            if (pinNum == null)
                issues.push({ severity: "error", code: "UNKNOWN_PIN_NAME", message: `${comp.id} (${icKey}) has no datasheet pin named "${rawKey}".`, fix: `Valid pin names: ${Object.entries(ic.pins).map(([n, p]) => `${n}=${p}`).join(", ")}` });
        }
        if (pinNum == null) continue;
        const maxPins = ic ? Object.keys(ic.pins).length : 16;
        if (pinNum < 1 || pinNum > maxPins)
            issues.push({ severity: "error", code: "PIN_OUT_OF_RANGE", message: `${comp.id} (${icKey}) pin ${pinNum} is outside 1..${maxPins}.`, fix: `Check the ${icKey} ${ic?.package ?? ""} pinout.` });
        else
            byNum.set(pinNum, net);
    }
    return { byNum, issues };
}

/** Infer rail voltage from net name ("+5V"->5, "VCC"->5, "+12V"->12, "-12V"->-12) */
function railVoltage(net: string, supplies: Record<string, number>): number | null {
    if (Object.hasOwn(supplies, net)) return supplies[net];
    const m = net.match(/^([+-])\s*(\d+(?:\.\d+)?)\s*V$/i);
    if (m) return (m[1] === "-" ? -1 : 1) * parseFloat(m[2]);
    if (/^(VCC|VDD|VLOGIC|5V|\+5)$/i.test(net)) return 5;
    if (/^V\+$/.test(net)) return 12;
    if (/^V-$/.test(net)) return -12;
    return null;
}

export async function buildFromNetlist(spec: NetlistSpec): Promise<BuiltCircuit> {
    const issues: BuildIssue[] = [];
    const autoAdded: string[] = [];
    const supplies: Record<string, number> = { "+5V": 5, ...(spec.supplies ?? {}) };
    const components: NetlistComponent[] = spec.components.map(c => ({ ...c }));

    // Pre-scan rails used anywhere so auto-created sources & op-amp limits know real rail voltages
    for (const c of components) {
        const nets = Array.isArray(c.pins) ? c.pins : Object.values(c.pins ?? {});
        for (const n of nets) {
            const v = railVoltage(n, supplies);
            if (v !== null && !Object.hasOwn(supplies, n)) supplies[n] = v;
        }
    }
    if (!Object.hasOwn(supplies, "VCC")) supplies.VCC = 5;

    // Datasheet validation + auto-fixes for real DIP ICs
    for (const c of components) {
        const icKey = normalizeIC(c.type);
        const dspec = DIP_SPECS[icKey];
        if (!dspec) continue;
        const ic = REAL_ICS[icKey];
        const { byNum, issues: pinIssues } = resolveDipPins(c, icKey);
        issues.push(...pinIssues);
        // Apply safe defaults for optional control pins
        if (dspec.defaults) {
            for (const [pinStr, tie] of Object.entries(dspec.defaults)) {
                const pin = parseInt(pinStr);
                if (!byNum.has(pin)) {
                    const target = tie === "VCC" ? (byNum.get(dspec.vccPin) ?? "+5V") : "GND";
                    byNum.set(pin, target);
                    autoAdded.push(`${c.id} pin ${pin} (${ic?.pins[pin] ?? tie}) tied to ${target} (safe unused default).`);
                }
            }
        }
        // Power pins check
        if (!byNum.has(dspec.vccPin)) {
            const rail = dspec.kind === "quadOpAmp" || dspec.kind === "dualOpAmp" || dspec.kind === "singleOpAmp"
                ? (Object.hasOwn(supplies, "+12V") ? "+12V" : "+5V")
                : "+5V";
            byNum.set(dspec.vccPin, rail);
            autoAdded.push(`${c.id} pin ${dspec.vccPin} (VCC/V+) connected to ${rail}.`);
        }
        if (!byNum.has(dspec.gndPin)) {
            const needsNeg = (icKey === "TL074" || icKey === "TL072" || icKey === "LM741") && Object.hasOwn(supplies, "-12V");
            byNum.set(dspec.gndPin, needsNeg ? "-12V" : "GND");
            autoAdded.push(`${c.id} pin ${dspec.gndPin} (GND/V-) connected to ${byNum.get(dspec.gndPin)}.`);
        }

        // Check gate / op-amp / comparator inputs & unused units
        if (dspec.gates) {
            const isAnalog = ["quadOpAmp", "dualOpAmp", "singleOpAmp", "quadComp"].includes(dspec.kind);
            dspec.gates.forEach((g, gi) => {
                const used = byNum.has(g.output) || g.inputs.some(p => byNum.has(p));
                if (!used) {
                    if (!isAnalog) {
                        for (const ip of g.inputs) byNum.set(ip, "GND");
                    } else {
                        // Unused op-amp: voltage follower with IN+ at GND/mid-rail; unused comparator: inputs to GND/VCC
                        if (dspec.kind === "quadComp") {
                            byNum.set(g.inputs[0], byNum.get(dspec.vccPin)!);
                            byNum.set(g.inputs[1], "GND");
                        } else {
                            const vpos = railVoltage(byNum.get(dspec.vccPin)!, supplies) ?? 5;
                            const vnegRaw = byNum.get(dspec.gndPin)!;
                            const vneg = isGroundNet(vnegRaw) ? 0 : (railVoltage(vnegRaw, supplies) ?? 0);
                            const safeBias = vneg >= 0 && vpos >= 4 ? "+2V5_BIAS" : "GND";
                            if (safeBias === "+2V5_BIAS" && !Object.hasOwn(supplies, "+2V5_BIAS")) {
                                supplies["+2V5_BIAS"] = vpos / 2;
                                autoAdded.push(`Created mid-rail reference +2V5_BIAS (${vpos / 2}V) so unused single-supply op-amp inputs stay in common-mode range (use 2x10k divider + 10uF in hardware).`);
                            }
                            byNum.set(g.inputs[0], `__${c.id}_G${gi}_FOLLOW`);
                            byNum.set(g.output, `__${c.id}_G${gi}_FOLLOW`);
                            byNum.set(g.inputs[1], safeBias);
                        }
                    }
                    return;
                }
                for (const ip of g.inputs) {
                    if (!byNum.has(ip)) {
                        if (isAnalog) {
                            issues.push({ severity: "error", code: "FLOATING_ANALOG_INPUT", message: `${c.id} pin ${ip} (${ic?.pins[ip]}) is used but its input is floating.`, fix: "Connect both op-amp/comparator inputs to defined nets." });
                        } else {
                            byNum.set(ip, "GND");
                            issues.push({ severity: "warning", code: "TIED_UNUSED_INPUT", message: `${c.id} pin ${ip} (${ic?.pins[ip]}) was left unconnected on a used gate.`, fix: `Tied to GND automatically (required for real CMOS; a floating CMOS input oscillates).` });
                        }
                    }
                }
                if (dspec.kind === "quadComp" && byNum.has(g.output)) {
                    const outNet = byNum.get(g.output)!;
                    // LM339 output is open-collector: auto-add 10k pull-up to +5V
                    const pullNet = Object.hasOwn(supplies, "+5V") ? "+5V" : byNum.get(dspec.vccPin)!;
                    components.push({
                        id: `${c.id}_PU${gi + 1}`, type: "resistor", value: "10k",
                        pins: [outNet, pullNet],
                    });
                    autoAdded.push(`${c.id}_PU${gi + 1}: 10kΩ pull-up from ${outNet} (LM339 pin ${g.output}, open-collector) to ${pullNet}.`);
                }
            });
        }

        // Check all datasheet input pins on MSI chips for floating inputs
        if (ic && ["timer555", "cd4017", "mux151", "dmux138", "ctr163", "bcd4511", "shift595"].includes(dspec.kind)) {
            for (const [pinStr, name] of Object.entries(ic.pins)) {
                const p = parseInt(pinStr);
                if (p === dspec.vccPin || p === dspec.gndPin) continue;
                const isOut = /\b(Y\d|Q\d|Q0|Q1|Q2|Q3|Q4|Q5|Q6|Q7|OUT|RCO|CO|^[a-g]$|Y$|\/W$)/.test(name) && !/^(I\d|A|B|C|D|S\d|SER)/.test(name);
                if (!isOut && !byNum.has(p) && p !== 5 /* 555 CTRL gets cap */) {
                    byNum.set(p, "GND");
                    issues.push({ severity: "warning", code: "TIED_UNUSED_INPUT", message: `${c.id} pin ${p} (${name}) was left floating.`, fix: "Tied to GND automatically so CMOS input is never floating." });
                }
            }
        }
        if (dspec.kind === "timer555" && !byNum.has(5)) {
            components.push({ id: `${c.id}_CCTRL`, type: "capacitor", value: "10n", pins: ["__555CTL_" + c.id, "GND"] });
            byNum.set(5, "__555CTL_" + c.id);
            autoAdded.push(`${c.id}_CCTRL: 10nF from NE555 pin 5 (CTRL) to GND (standard datasheet practice).`);
        }

        // Rewrite pins as numeric map for expansion
        (c as any).__resolvedPins = byNum;
        (c as any).__icKey = icKey;
    }

    // LED series resistor auto-check & injection
    for (const c of [...components]) {
        if (c.type.toLowerCase() === "led" && Array.isArray(c.pins)) {
            const [anode, cathode] = c.pins;
            const hasResistor = components.some(r =>
                (r !== c) && ["resistor", "r", "pot", "rheostat"].includes(r.type.toLowerCase()) && Array.isArray(r.pins) &&
                (r.pins.includes(anode) || r.pins.includes(cathode)));
            if (!hasResistor) {
                const mid = `__LED_${c.id}_R`;
                components.push({ id: `${c.id}_RLIM`, type: "resistor", value: "470", pins: [anode, mid] });
                c.pins = [mid, cathode];
                autoAdded.push(`${c.id}_RLIM: 470Ω current-limiting resistor added in series with LED ${c.id} (~6mA at 5V).`);
            }
        }
    }

    // Decoupling capacitors (one 100nF per DIP IC between its VCC pin net and GND)
    const dipCount = components.filter(c => DIP_SPECS[normalizeIC(c.type)]).length;
    if (spec.decoupling !== false) {
        for (const c of components) {
            const byNum: Map<number, string> | undefined = (c as any).__resolvedPins;
            const dspec = DIP_SPECS[normalizeIC(c.type)];
            if (!byNum || !dspec) continue;
            const vccNet = byNum.get(dspec.vccPin)!;
            components.push({ id: `${c.id}_CDEC`, type: "capacitor", value: "100n", pins: [vccNet, "GND"] });
        }
        if (dipCount > 0) autoAdded.push(`Added ${dipCount} × 100nF decoupling capacitors (one across each IC's V+/GND pins).`);
    }

    // Instantiate supply sources for every used rail
    const usedNets = new Set<string>();
    for (const c of components) {
        const nets = (c as any).__resolvedPins ? [...((c as any).__resolvedPins as Map<number, string>).values()] : (Array.isArray(c.pins) ? c.pins : Object.values(c.pins ?? {}));
        for (const n of nets) if (n && !isGroundNet(n)) usedNets.add(n);
    }
    for (const n of [...usedNets]) {
        const v = railVoltage(n, supplies);
        if (v !== null && !components.some(c => c.type.toLowerCase() === "rail" && Array.isArray(c.pins) && c.pins[0] === n)) {
            components.push({ id: `PS_${n.replace(/[^A-Za-z0-9]/g, "")}`, type: "rail", value: v, pins: [n] });
        }
    }

    // Strictly validate embedded <ccm> models before placing anything (unknown tags, skipped labels, wrong nn arity, bad <ext>)
    if (spec.customChipModels) {
        const { validateCompositeModelsXml } = await import("./engine");
        await validateCompositeModelsXml(spec.customChipModels);
    }
    // Build an isolated engine context to construct real CircuitJS elements and read exact pin coordinates
    const hc = spec.customChipModels
        ? await HeadlessCircuit.load(`<cir ts="${spec.timeStep ?? 5e-6}">\n${spec.customChipModels}\n</cir>`)
        : await HeadlessCircuit.load("$ 1 5e-6\n");
    hc.activate();
    const prims: Primitive[] = [];
    const pinTable: BuiltCircuit["pinTable"] = [];
    let auxRes = 0, auxInv = 0;

    const makePrim = (ref: string, className: string, flags: number, attrs: Record<string, string | number | boolean>, nets: string[], category: number, w = 64, h = 64): Primitive => {
        const ce: any = CirSim.constructElement(className, 0, 0);
        const doc = document.implementation.createDocument(null, "cir", null);
        const el: any = doc.createElement(ce.getXmlDumpType());
        el.setAttribute("x", `0 0 ${w} ${h}`);
        el.setAttribute("f", String(flags));
        for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
        const xml = new CircuitXMLDeserializer(hc.app);
        xml.parseChildElement(el);
        (xml as any).currentElm = ce;
        ce.undumpXml(xml);
        const posts = ce.getPostCount();
        if (nets.length !== posts)
            throw new Error(`${ref} (${className}): expected ${posts} nets, got ${nets.length}`);
        return { ref, className, flags, attrs, nets, ce, category, width: Math.max(64, w), height: Math.max(64, h) };
    };

    const textAnnotations: TextElm[] = [];
    for (const c of components) {
        const t = c.type.toLowerCase();
        const opt = c.options ?? {};
        const byNum: Map<number, string> | undefined = (c as any).__resolvedPins;
        const icKey: string | undefined = (c as any).__icKey;
        if (byNum && icKey) {
            const dspec = DIP_SPECS[icKey];
            const vccNet = byNum.get(dspec.vccPin)!;
            const vnegNet = byNum.get(dspec.gndPin)!;
            const vpos = railVoltage(vccNet, supplies) ?? 5;
            const vneg = isGroundNet(vnegNet) ? 0 : (railVoltage(vnegNet, supplies) ?? 0);
            const netAt = (pin: number) => byNum.get(pin) ?? "";
            if (dspec.gates && ["quad2", "nor2", "hexInv"].includes(dspec.kind)) {
                dspec.gates.forEach((g, gi) => {
                    const attrs = dspec.kind === "hexInv" ? { sl: 0.5, hi: vpos } : { in: 2, hi: vpos };
                    prims.push(makePrim(`${c.id}.${gi + 1}`, dspec.className, 0, attrs, [...g.inputs.map(netAt), netAt(g.output)], 2, 96, 48));
                });
            } else if (dspec.kind === "dualDFF") {
                const halves = [
                    { D: 2, CLK: 3, CLR: 1, PRE: 4, Q: 5, nQ: 6 },
                    { D: 12, CLK: 11, CLR: 13, PRE: 10, Q: 9, nQ: 8 },
                ];
                halves.forEach((h, hi) => {
                    const f = 2 | 4 | 8; // RESET | SET | INVERT_SET_RESET (/CLR & /PRE active-low)
                    // DFlipFlopElm posts with f=14: 0=D, 1=Q, 2=/Q, 3=CLK, 4=/R, 5=/S
                    prims.push(makePrim(`${c.id}.${hi + 1}`, "DFlipFlopElm", f, {}, [netAt(h.D), netAt(h.Q), netAt(h.nQ), netAt(h.CLK), netAt(h.CLR), netAt(h.PRE)], 2, 96, 80));
                });
            } else if (["quadOpAmp", "dualOpAmp", "singleOpAmp"].includes(dspec.kind)) {
                const singleSupply = vneg >= 0;
                const maxOut = opt.maxOut ?? (vpos - (icKey.startsWith("LM") && icKey !== "LM741" ? 1.5 : 1.5));
                const minOut = opt.minOut ?? (singleSupply && icKey.startsWith("LM") && icKey !== "LM741" ? vneg + 0.02 : vneg + 1.5);
                dspec.gates!.forEach((g, gi) => {
                    // f = 8 (FLAG_GAIN) | 1 (FLAG_SWAP => IN+ on top, IN- on bottom)
                    prims.push(makePrim(`${c.id}.${gi + 1}`, "OpAmpElm", 9, { ma: maxOut, mi: minOut, ga: 100000 },
                        [netAt(g.inputs[0]), netAt(g.inputs[1]), netAt(g.output)], 2, 96, 64));
                });
            } else if (dspec.kind === "quadComp") {
                dspec.gates!.forEach((g, gi) => {
                    // ComparatorElm: post0 = IN- (top), post1 = IN+ (bottom), post2 = OUT (open-collector to GND; LOW when IN+ < IN-)
                    prims.push(makePrim(`${c.id}.${gi + 1}`, "ComparatorElm", 1, {}, [netAt(g.inputs[0]), netAt(g.inputs[1]), netAt(g.output)], 2, 96, 64));
                });
            } else if (dspec.kind === "cd4017") {
                // RingCounterElm bi=10: 0=CLK(14), 1=/R, 2..11=Q0..Q9, 12=/CE(13).
                // CD4017 RESET (15) is active-HIGH, so invert it before /R.
                const qPins = [3, 2, 4, 7, 10, 1, 5, 6, 9, 11];
                const rstNet = netAt(15);
                let invRstNet: string;
                if (isGroundNet(rstNet)) {
                    invRstNet = vccNet;
                } else {
                    invRstNet = `__${c.id}_nRST`;
                    prims.push(makePrim(`${c.id}_RINV`, "InverterElm", 0, { sl: 0.5, hi: vpos }, [rstNet, invRstNet], 2, 64, 48));
                }
                prims.push(makePrim(c.id, "RingCounterElm", 2, { bi: 10 },
                    [netAt(14), invRstNet, ...qPins.map(netAt), netAt(13)], 2, 96, 160));
            } else if (dspec.kind === "dmux138") {
                // DeMultiplexerElm se=3: 0..7=Q0..Q7 (active high), 8=S0, 9=S1, 10=S2, 11=enable (active low? Q pin)
                // 74HC138 outputs are ACTIVE-LOW (/Y0../Y7) on pins 15,14,13,12,11,10,9,7 -> add 8 inverters.
                const yPins = [15, 14, 13, 12, 11, 10, 9, 7];
                const internalY = yPins.map((_, i) => `__${c.id}_YH${i}`);
                const enNet = `__${c.id}_EN`;
                // Enable E3=1 & /E1=0 & /E2=0 -> AND3(/E1', /E2', E3). Simplify: enable directly from E3 if /E1,/E2 grounded, else AND gate
                prims.push(makePrim(`${c.id}_ENAND`, "AndGateElm", 0, { in: 3, hi: vpos },
                    [`__${c.id}_nE1`, `__${c.id}_nE2`, netAt(6), enNet], 2, 96, 64));
                prims.push(makePrim(`${c.id}_E1I`, "InverterElm", 0, { sl: 0.5, hi: vpos }, [netAt(4), `__${c.id}_nE1`], 2, 64, 48));
                prims.push(makePrim(`${c.id}_E2I`, "InverterElm", 0, { sl: 0.5, hi: vpos }, [netAt(5), `__${c.id}_nE2`], 2, 64, 48));
                prims.push(makePrim(c.id, "DeMultiplexerElm", 0, { se: 3 },
                    [...internalY, netAt(1), netAt(2), netAt(3), enNet], 2, 128, 160));
                yPins.forEach((yp, i) => {
                    prims.push(makePrim(`${c.id}_YI${i}`, "InverterElm", 0, { sl: 0.5, hi: vpos }, [internalY[i], netAt(yp)], 2, 64, 48));
                });
                autoAdded.push(`${c.id} (74HC138): modelled with 3-to-8 demux + 8 output inverters (active-low /Y0../Y7) + enable logic; on a real board these are all inside the single DIP-16.`);
            } else if (dspec.kind === "shift595") {
                // SipoShiftElm (D=14, CLK=11, Q0..Q7) -> LatchElm 8-bit (clock=12 ST_CP) = Q0..Q7
                const sipoQ = Array.from({ length: 8 }, (_, i) => `__${c.id}_SR${i}`);
                prims.push(makePrim(`${c.id}_SR`, "SipoShiftElm", 0, { bi: 8 }, [netAt(14), netAt(11), ...sipoQ], 2, 96, 128));
                const qPins = [15, 1, 2, 3, 4, 5, 6, 7];
                prims.push(makePrim(`${c.id}_LAT`, "LatchElm", 2, { bi: 8 }, [...sipoQ, ...qPins.map(netAt), netAt(12)], 2, 96, 128));
                if (netAt(9)) {
                    // Q7' serial out (pin 9) taps SR stage 7 before latch
                    components.push({ id: `${c.id}_Q7S`, type: "wireLink", pins: [sipoQ[7], netAt(9)] });
                }
                autoAdded.push(`${c.id} (74HC595): modelled as 8-bit SIPO shift register (SH_CP pin 11) + 8-bit output latch (ST_CP pin 12).`);
            } else if (dspec.pinMap) {
                const maxPost = Math.max(...Object.values(dspec.pinMap));
                const nets: string[] = new Array(maxPost + 1).fill("");
                for (const [pinStr, post] of Object.entries(dspec.pinMap)) nets[post] = netAt(parseInt(pinStr));
                let attrs: Record<string, string | number | boolean> = {};
                let flags = 0;
                if (dspec.kind === "timer555") { flags = 2 | 4 | 8; }
                if (dspec.kind === "mux151") { attrs = { se: 3 }; }
                if (dspec.kind === "ctr163") { attrs = { bi: 4 }; }
                if (dspec.kind === "bcd4511") { attrs = { bi: 4, sgt: 0 }; }
                prims.push(makePrim(c.id, dspec.className, flags, attrs, nets, 2, 96, 160));
            } else {
                throw new Error(`DIP part ${icKey} is in catalog but has no simulation expansion yet.`);
            }
            continue;
        }

        const p = Array.isArray(c.pins) ? c.pins : Object.values(c.pins ?? {});
        const v = c.value;
        switch (t) {
            case "text": {
                const te = new TextElm(Math.round((opt.x ?? 0) / 16) * 16, Math.round((opt.y ?? 0) / 16) * 16);
                te.text = String(v ?? opt.text ?? "");
                te.size = Number(opt.size ?? 18);
                if (opt.color) te.color = String(opt.color);
                te.split();
                textAnnotations.push(te);
                break;
            }
            case "wirelink": prims.push(makePrim(c.id, "WireElm", 0, {}, [p[0], p[1]], 1, 64, 0)); break;
            case "resistor":
            case "r": prims.push(makePrim(c.id, "ResistorElm", 0, { r: parseEng(v, 1000) }, [p[0], p[1]], 1)); break;
            case "capacitor":
            case "c": prims.push(makePrim(c.id, "CapacitorElm", 0, { c: parseEng(v, 1e-6), iv: 0, sr: opt.seriesResistance ?? 0 }, [p[0], p[1]], 1)); break;
            case "polarcapacitor": prims.push(makePrim(c.id, "PolarCapacitorElm", 0, { c: parseEng(v, 10e-6) }, [p[0], p[1]], 1)); break;
            case "inductor":
            case "l": prims.push(makePrim(c.id, "InductorElm", 0, { in: parseEng(v, 1e-3), sr: opt.seriesResistance ?? 0.1 }, [p[0], p[1]], 1)); break;
            case "diode":
            case "d": prims.push(makePrim(c.id, "DiodeElm", opt.fwdrop ? 1 : 0, opt.fwdrop ? { fwdrop: opt.fwdrop } : { mo: opt.model ?? "default" }, [p[0], p[1]], 1)); break;
            case "zener": prims.push(makePrim(c.id, "ZenerElm", 0, { zv: parseEng(v, 5.1) }, [p[0], p[1]], 1)); break;
            case "led": prims.push(makePrim(c.id, "LEDElm", 0, { mo: "default-led", cr: opt.cr ?? 1, cg: opt.cg ?? 0, cb: opt.cb ?? 0 }, [p[0], p[1]], 3)); break;
            case "ledmatrix": {
                const sx = opt.sx ?? 3, sy = opt.sy ?? 3;
                prims.push(makePrim(c.id, "LEDArrayElm", 0, { sx, sy }, p, 3, 96, 96));
                break;
            }
            case "pot":
            case "rheostat": {
                const maxR = parseEng(v, 10000);
                const pos = opt.position ?? (opt.k !== undefined ? 0.005 + 0.0099 * opt.k : 0.5);
                // Fail-safe rheostat: tie unused end (post 1) to wiper (post 2) -> exact R1 = maxR*pos between post 0 and wiper
                const nets = t === "rheostat" ? [p[0], p[1], p[1]] : [p[0], p[1], p[2]];
                prims.push(makePrim(c.id, "PotElm", 1, { ma: maxR, po: pos, sl: opt.label ?? c.id }, nets, 1, 64, 64));
                break;
            }
            case "opamp": prims.push(makePrim(c.id, "OpAmpElm", 9, { ma: opt.maxOut ?? 15, mi: opt.minOut ?? -15, ga: 100000 }, [p[0], p[1], p[2]], 2, 96, 64)); break;
            case "comparator": prims.push(makePrim(c.id, "ComparatorElm", 1, {}, [p[0], p[1], p[2]], 2, 96, 64)); break;
            case "logicinput": prims.push(makePrim(c.id, "LogicInputElm", opt.numeric ? 2 : 0, { hi: opt.hiV ?? 5, lo: 0 }, [p[0]], 0, 48, 32)); break;
            case "logicoutput": prims.push(makePrim(c.id, "LogicOutputElm", 0, { th: opt.threshold ?? 2.5 }, [p[0]], 3, 48, 32)); break;
            case "pushswitch": prims.push(makePrim(c.id, "PushSwitchElm", 0, { p: opt.closed ? 0 : 1, mm: true, lab: c.id }, [p[0], p[1]], 0)); break;
            case "switch": prims.push(makePrim(c.id, "SwitchElm", 0, { p: opt.closed ? 0 : 1, mm: false, lab: c.id }, [p[0], p[1]], 0)); break;
            case "dcvoltage": prims.push(makePrim(c.id, "DCVoltageElm", 16, { wf: 0, maxv: parseEng(v, 5) }, [p[0], p[1]], 0)); break;
            case "rail": prims.push(makePrim(c.id, "RailElm", 16, { wf: 0, maxv: parseEng(v, 5) }, [p[0]], 0, 0, 32)); break;
            case "ground": prims.push(makePrim(c.id, "GroundElm", 0, { sy: 0 }, ["GND"], 1, 0, 32)); break;
            case "label": prims.push(makePrim(c.id, "LabeledNodeElm", 0, { te: opt.label ?? p[0] }, [p[0]], 3, 48, 0)); break;
            case "subcircuit": {
                if (!opt.model) throw new Error(`${c.id}: subcircuit requires options.model (name defined in customChipModels)`);
                const sy = Math.max(2, Number(opt.sy ?? 4));
                prims.push(makePrim(c.id, "SubcircuitElm", 1, { mo: opt.model, hv: opt.hiV ?? 5 }, p, 2, 96, (sy + 1) * 32 + 16));
                break;
            }
            case "customlogic": {
                if (!opt.model) throw new Error(`${c.id}: customlogic requires options.model`);
                prims.push(makePrim(c.id, "CustomLogicElm", 0, { mo: opt.model }, p, 2, 96, 96));
                break;
            }
            case "npn": prims.push(makePrim(c.id, "NTransistorElm", 0, {}, [p[0], p[1], p[2]], 1)); break;
            case "pnp": prims.push(makePrim(c.id, "PTransistorElm", 0, {}, [p[0], p[1], p[2]], 1)); break;
            case "nmos": prims.push(makePrim(c.id, "NMosfetElm", 0, { vt: opt.vt ?? 2.5 }, [p[0], p[1], p[2]], 1)); break;
            default: {
                // Allow any raw CircuitJS class name if pin count matches
                if (CirSim.xmlDumpTypeMap && CirSim.constructElement) {
                    prims.push(makePrim(c.id, c.type, opt.flags ?? 0, opt.attrs ?? {}, p, opt.category ?? 2, 96, 96));
                }
            }
        }
    }

    // Layout: explicit (options.x/y) placements first reserve their REAL post bounding boxes;
    // auto-placed primitives (rails, decoupling, unpositioned parts) never overlap reserved boxes.
    type Box = { x1: number; y1: number; x2: number; y2: number };
    const reserved: Box[] = [];
    const measureBox = (pr: Primitive, px: number, py: number, w: number, h: number): Box => {
        const ce = pr.ce;
        ce.setPosition(px, py, px + w, py + Math.max(0, h - 48));
        ce.setPoints();
        let x1 = px - 16, y1 = py - 16, x2 = px + w + 16, y2 = py + h + 16;
        for (let i = 0; i < ce.getPostCount(); i++) {
            const p = ce.getPost(i);
            x1 = Math.min(x1, p.x - 32); y1 = Math.min(y1, p.y - 32);
            x2 = Math.max(x2, p.x + 32); y2 = Math.max(y2, p.y + 32);
        }
        return { x1, y1, x2, y2 };
    };
    const overlaps = (b: Box) => reserved.some(r => b.x1 < r.x2 && b.x2 > r.x1 && b.y1 < r.y2 && b.y2 > r.y1);
    const dimOf = (pr: Primitive) => ({
        w: Math.max(64, Math.ceil(pr.width / 16) * 16),
        h: Math.max(48, Math.ceil((pr.height + 32) / 16) * 16),
    });
    const placed: Array<{ prim: Primitive; x: number; y: number; w: number; h: number; box: Box }> = [];
    const autoPrims: Primitive[] = [];
    for (const pr of prims) {
        const comp = components.find(cc => cc.id === pr.ref);
        const ex = comp?.options?.x, ey = comp?.options?.y;
        if (typeof ex === "number" && typeof ey === "number" && Number.isFinite(ex) && Number.isFinite(ey)) {
            const px = Math.round(ex / 16) * 16, py = Math.round(ey / 16) * 16;
            const { w, h } = dimOf(pr);
            const box = measureBox(pr, px, py, w, h);
            reserved.push(box);
            placed.push({ prim: pr, x: px, y: py, w, h, box });
        } else autoPrims.push(pr);
    }
    let cursorX = 96;
    for (const cat of [0, 1, 2, 3]) {
        const group = autoPrims.filter(pr => pr.category === cat);
        if (!group.length) continue;
        let colY = 96, colMaxW = 0;
        for (const pr of group) {
            const { w, h } = dimOf(pr);
            let px = Math.round(cursorX / 16) * 16, py = Math.round(colY / 16) * 16;
            let box = measureBox(pr, px, py, w, h);
            let guard = 0;
            while (overlaps(box) && guard++ < 2000) {
                colY += 64;
                if (colY > 2400) { colY = 96; cursorX += Math.max(colMaxW, w) + 160; colMaxW = 0; }
                px = Math.round(cursorX / 16) * 16; py = Math.round(colY / 16) * 16;
                box = measureBox(pr, px, py, w, h);
            }
            reserved.push(box);
            placed.push({ prim: pr, x: px, y: py, w, h, box });
            colY += Math.max(h, box.y2 - py) + 48;
            colMaxW = Math.max(colMaxW, w, box.x2 - px);
            if (colY > 2400) { colY = 96; cursorX += colMaxW + 160; colMaxW = 0; }
        }
        cursorX += colMaxW + 192;
    }

    const elms: any[] = [];
    const netPoints = new Map<string, Point[]>();
    const postOwner = new Map<string, { ref: string; pin: number; net: string; ce?: any }>();
    const addNetPoint = (net: string, pt: Point, ref: string, pinIdx: number, ce?: any) => {
        if (!net) return;
        const canonical = isGroundNet(net) ? "GND" : net;
        const pk = `${pt.x},${pt.y}`;
        const owner = postOwner.get(pk);
        if (owner && owner.net !== canonical) {
            throw new Error(`PLACEMENT_PIN_OVERLAP at (${pk}): ${owner.ref} pin ${owner.pin} [${owner.net}] collides with ${ref} pin ${pinIdx} [${canonical}]`);
        }
        postOwner.set(pk, { ref, pin: pinIdx, net: canonical, ce });
        const arr = netPoints.get(canonical) ?? [];
        arr.push(new Point(pt.x, pt.y));
        netPoints.set(canonical, arr);
        pinTable.push({ ref, part: ref.split(".")[0], pin: String(pinIdx), net: canonical, x: pt.x, y: pt.y });
    };

    for (const pl of placed) {
        const ce = pl.prim.ce;
        ce.setPosition(pl.x, pl.y, pl.x + pl.w, pl.y + Math.max(0, pl.h - 48));
        ce.setPoints();
        for (let i = 0; i < pl.prim.nets.length; i++) {
            const pt = ce.getPost(i);
            addNetPoint(pl.prim.nets[i], pt, pl.prim.ref, i, ce);
        }
        elms.push(ce);
    }
    elms.push(...textAnnotations);

    // Ground symbols directly on GND posts (one per GND connection point keeps GND visually explicit & clean)
    const groundPts = netPoints.get("GND") ?? [];
    if (groundPts.length > 0) {
        // Single consolidated ground bus at bottom + ground symbols on each post
        for (const pt of groundPts) {
            const g: any = CirSim.constructElement("GroundElm", pt.x, pt.y);
            g.setPosition(pt.x, pt.y, pt.x, pt.y + 16);
            g.setPoints();
            elms.push(g);
        }
    }
    netPoints.delete("GND"); // GroundElm instances are globally node 0, no wires needed between them

    hc.app.elmList.length = 0;
    hc.app.ui.elmList = elms;
    const minBx = Math.min(0, ...placed.map(p => p.box.x1)) - 160;
    const minBy = Math.min(0, ...placed.map(p => p.box.y1)) - 160;
    const bounds = {
        x: minBx, y: minBy,
        width: Math.max(cursorX + 256, ...placed.map(p => p.box.x2 + 160)) - minBx,
        height: Math.max(600, ...placed.map(p => p.box.y2 + 160)) - minBy,
    };
    hc.app.ui.getCircuitBounds = () => bounds;

    // Route short/local nets first, high-fanout buses last (standard autorouting order)
    const netOrder = [...netPoints.entries()].map(([net, pts]) => {
        let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
        for (const p of pts) { x1 = Math.min(x1, p.x); y1 = Math.min(y1, p.y); x2 = Math.max(x2, p.x); y2 = Math.max(y2, p.y); }
        return { net, pts, fanout: new Set(pts.map(p => `${p.x},${p.y}`)).size, perim: (x2 - x1) + (y2 - y1) };
    }).sort((a, b) => (a.fanout - b.fanout) || (a.perim - b.perim));
    const wideBounds = { x: bounds.x - 1024, y: bounds.y - 1024, width: bounds.width + 2048, height: bounds.height + 2048 };
    const busLabelThreshold = spec.busLabelThreshold ?? 8;
    for (const { net, pts } of netOrder) {
        // Deduplicate identical coordinates
        const uniq: Point[] = [];
        const seen = new Set<string>();
        for (const pt of pts) {
            const k = `${pt.x},${pt.y}`;
            if (!seen.has(k)) { seen.add(k); uniq.push(pt); }
        }
        if (uniq.length === 0) continue;
        if (uniq.length > busLabelThreshold) {
            // High-fanout bus: short outward stub + LabeledNodeElm per pin (LabeledNodeElm.labelList joins same-name nets in MNA)
            for (const pt of uniq) {
                const own = postOwner.get(`${pt.x},${pt.y}`);
                const ce = own?.ce;
                let dx = -1, dy = 0;
                if (ce?.pins?.[own!.pin]) {
                    const side = ce.pins[own!.pin].side;
                    if (side === 0) { dx = 0; dy = -1; } else if (side === 1) { dx = 0; dy = 1; }
                    else if (side === 3) { dx = 1; dy = 0; } else { dx = -1; dy = 0; }
                } else if (ce) {
                    const cx = (ce.x + ce.x2) / 2, cy = (ce.y + ce.y2) / 2;
                    if (Math.abs(pt.x - cx) >= Math.abs(pt.y - cy)) dx = pt.x < cx ? -1 : 1, dy = 0;
                    else dx = 0, dy = pt.y < cy ? -1 : 1;
                }
                let tip = new Point(pt.x + dx * 32, pt.y + dy * 32);
                if (overlaps({ x1: tip.x - 4, y1: tip.y - 4, x2: tip.x + 4, y2: tip.y + 4 })) tip = new Point(pt.x, pt.y);
                if (tip.x !== pt.x || tip.y !== pt.y) {
                    const w = new WireElm(pt.x, pt.y);
                    w.setPosition(pt.x, pt.y, tip.x, tip.y);
                    w.setPoints();
                    elms.push(w);
                }
                const ln: any = CirSim.constructElement("LabeledNodeElm", tip.x, tip.y);
                ln.setPosition(tip.x, tip.y, tip.x + dx * 32, tip.y + dy * 32);
                ln.text = net;
                ln.setPoints();
                elms.push(ln);
            }
            continue;
        }
        if (uniq.length === 1) {
            // Single-point net (e.g. an output only probed by name): add a LabeledNodeElm so it is visible & probeable
            const ln: any = CirSim.constructElement("LabeledNodeElm", uniq[0].x, uniq[0].y);
            ln.setPosition(uniq[0].x, uniq[0].y, uniq[0].x + 32, uniq[0].y);
            ln.text = net;
            ln.setPoints();
            elms.push(ln);
            continue;
        }
        // Prim's MST over all already-connected vertices of THIS net (posts + routed corners),
        // emitting plain WireElm per orthogonal segment so every junction is a real electrical node.
        const connected: Point[] = [uniq[0]];
        const pending = new Set<number>(uniq.map((_, i) => i).slice(1));
        const netSegs: Array<[Point, Point]> = [];
        (UIManager as any).theUI = hc.app.ui;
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
            for (const bnds of [bounds, wideBounds]) {
                if (mid) break;
                try {
                    const router = new WireRouter();
                    router.initGrid({ x: gs.x, y: gs.y, x2: gt.x, y2: gt.y } as any, 16, elms, bnds);
                    // Allow starting/ending on our own net's existing vertices (marked as obstacle points)
                    router.clearPoint(gs.x, gs.y);
                    router.clearPoint(gt.x, gt.y);
                    if (a0.x % 16 === 0 && a0.y % 16 === 0) router.clearPoint(a0.x, a0.y);
                    if (b0.x % 16 === 0 && b0.y % 16 === 0) router.clearPoint(b0.x, b0.y);
                    const routed = router.routeWire(gs.x, gs.y, gt.x, gt.y);
                    // routeWire returns [start, ...interiorCorners, goal] already on the 16px grid
                    if (routed.length >= 2) mid = routed;
                } catch { /* try wider bounds */ }
            }
            if (!mid) {
                throw new Error(`ROUTING_FAILED on net "${net}": no collision-free 16px path from (${a0.x},${a0.y}) to (${b0.x},${b0.y}). Increase component spacing.`);
            }
            // Canonical orthogonal stubs (<=8px): ALWAYS bend at (exactPin.x, grid.y) so two routes
            // to the same off-grid native post produce identical stubs (no micro wire cycles).
            const path: Point[] = [];
            if (a0.x !== gs.x || a0.y !== gs.y) path.push(a0, new Point(a0.x, gs.y));
            path.push(...mid);
            if (b0.x !== gt.x || b0.y !== gt.y) path.push(new Point(b0.x, gt.y), b0);
            // Clean consecutive duplicates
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
        // Split every orthogonal segment at same-net vertices AND HxV interior crossings so every
        // T-junction/crossing is a real shared WireElm post in MNA; dedup + union-find prunes any cycle.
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
            for (const end of [p, q]) {
                const own = postOwner.get(vkey(end));
                if (own && own.net !== net) {
                    throw new Error(`ROUTING_PIN_SHORT on net "${net}": wire endpoint (${end.x},${end.y}) touches ${own.ref} pin ${own.pin} [${own.net}]`);
                }
            }
            const rp = find(kp), rq = find(kq);
            if (rp === rq) continue; // cycle edge -> skip (connectivity already guaranteed)
            parent.set(rp, rq);
            const w = new WireElm(p.x, p.y);
            w.setPosition(p.x, p.y, q.x, q.y);
            w.setPoints();
            elms.push(w);
        }
        // Add one net label per multi-point net at the leftmost point for readability & probing
        const anchor = [...uniq].sort((a, b) => a.x - b.x || a.y - b.y)[0];
        const ln: any = CirSim.constructElement("LabeledNodeElm", anchor.x, anchor.y);
        ln.setPosition(anchor.x, anchor.y, anchor.x, anchor.y - 16);
        ln.text = net;
        ln.setPoints();
        elms.push(ln);
    }

    // Serialize to native CircuitJS1 XML
    hc.app.elmList.push(...elms);
    hc.app.ui.elmList = hc.app.elmList;
    hc.sim.maxTimeStep = spec.timeStep ?? 5e-6;
    if (spec.view && spec.view.scale > 0) {
        const sc = spec.view.scale;
        hc.app.transform = [sc, 0, 0, sc, spec.view.x ?? 0, spec.view.y ?? 0];
    }
    const xmlText = hc.toXml();

    // Verify routed schematic in a FRESH engine instance via exact net<->node isomorphism:
    // every pin of a net must resolve to ONE CircuitNode, and distinct nets must NOT share a CircuitNode.
    const verify = await HeadlessCircuit.load(xmlText);
    // Open any initially-closed switches in the verification copy so contact state is not mistaken for a copper short.
    for (const ce of verify.app.elmList) {
        const cn = ce.getClassName?.();
        if (cn === "SwitchElm" || cn === "PushSwitchElm") ce.position = 1;
    }
    verify.analyze({ reset: true });
    const nodeAtCoord = new Map<string, any>();
    for (const ce of verify.app.elmList) {
        if (ce.getClassName?.() === "WireElm") continue;
        const nPosts = ce.getPostCount?.() ?? 0;
        for (let i = 0; i < nPosts; i++) {
            const pt = ce.getPost(i);
            const nd = ce.getNode?.(i);
            if (nd) nodeAtCoord.set(`${pt.x},${pt.y}`, nd);
        }
    }
    const netToNode = new Map<string, any>();
    const nodeToNet = new Map<any, string>();
    const mismatches: string[] = [];
    for (const entry of pinTable) {
        const nd = nodeAtCoord.get(`${entry.x},${entry.y}`);
        if (!nd) { mismatches.push(`${entry.ref} pin ${entry.pin} (${entry.net}) has no solved node at (${entry.x},${entry.y})`); continue; }
        const prev = netToNode.get(entry.net);
        if (prev && prev !== nd) mismatches.push(`Net "${entry.net}" is split across multiple electrical nodes (at ${entry.ref} pin ${entry.pin}).`);
        netToNode.set(entry.net, nd);
        const otherNet = nodeToNet.get(nd);
        if (otherNet && otherNet !== entry.net) mismatches.push(`Nets "${otherNet}" and "${entry.net}" are SHORTED together in the routed schematic.`);
        nodeToNet.set(nd, entry.net);
    }
    // Guard against subtle netlist bugs that pure net<->node isomorphism cannot see:
    // (a) invalid/generated names like "X_undefined" still form valid single electrical islands;
    // (b) an unmapped subcircuit pin name (e.g. "X0" instead of "X_0") forms a 1-pin floating net.
    const allowSingle = new Set(spec.allowSinglePinNets ?? []);
    const fanout = new Map<string, string[]>();
    for (const p of pinTable) {
        const badTok = typeof p.net === "string" && p.net.split(/[^A-Za-z0-9]+/).some(seg => /^(?:undefined|nan|null)$/i.test(seg));
        if (typeof p.net !== "string" || !/^[A-Za-z0-9_+\-.]+$/.test(p.net) || badTok)
            mismatches.push(`Invalid net name "${String(p.net)}" at ${p.ref} pin ${p.pin} (check subcircuit pin-name mapping).`);
        const arr = fanout.get(p.net) ?? [];
        arr.push(`${p.ref}.${p.pin}`);
        fanout.set(p.net, arr);
    }
    for (const [net, refs] of fanout) {
        if (refs.length < 2 && !isGroundNet(net) && railVoltage(net, supplies) === null && !allowSingle.has(net))
            mismatches.push(`Net "${net}" has only 1 connected pin (${refs[0]}) — likely unmapped pin name or missing driver/load (add to allowSinglePinNets if intentional).`);
    }
    const routingVerified = mismatches.length === 0;
    const actualNodes = netToNode.size;
    const expectedNodes = fanout.size;
    if (!routingVerified) {
        for (const msg of mismatches.slice(0, 8))
            issues.push({ severity: "error", code: "ROUTING_NET_MISMATCH", message: msg, fix: "Inspect auto-routing around this pin/net." });
    }

    const { buildRealWorldReport } = await import("./parts-db");
    const bom = buildRealWorldReport(verify.app.elmList);
    bom.issues.unshift(...issues);

    return {
        xml: xmlText,
        title: spec.title ?? "MCP Circuit",
        issues: bom.issues,
        nets: [...netPoints.keys()],
        expectedNetCount: expectedNodes,
        actualNodeCount: actualNodes,
        routingVerified,
        autoAdded,
        pinTable,
        bom,
    };
}
