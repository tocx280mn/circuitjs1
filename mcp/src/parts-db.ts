/**
 * Real-world component catalog, DIP pinouts, BOM aggregation and buildability checks.
 *
 * Bridges CircuitJS's idealized elements to physical, purchasable parts so an AI
 * (or human) gets something that actually works on a breadboard / PCB, not just
 * on screen: quad-gate 74HC packing, open-collector pull-ups, logic-level MOSFETs,
 * op-amp supply rails, switch debouncing, decoupling caps, power dissipation, etc.
 */

export interface RealIC {
    part: string;
    description: string;
    package: string;
    supply: string;
    pins: Record<number, string>;
    notes: string[];
    datasheet?: string;
}

const dipPins = (list: string[]): Record<number, string> =>
    Object.fromEntries(list.map((name, i) => [i + 1, name]));

export const REAL_ICS: Record<string, RealIC> = {
    "74HC00": {
        part: "74HC00", description: "Quad 2-input NAND gate", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1A", "1B", "1Y", "2A", "2B", "2Y", "GND", "3Y", "3A", "3B", "4Y", "4A", "4B", "VCC"]),
        notes: ["Pin 14 = +5V, pin 7 = GND.", "Tie ALL unused inputs to GND or VCC (never leave CMOS inputs floating).", "Place 100nF ceramic between pins 14 and 7."],
    },
    "74HC04": {
        part: "74HC04", description: "Hex inverter (6x NOT)", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1A", "1Y", "2A", "2Y", "3A", "3Y", "GND", "4Y", "4A", "5Y", "5A", "6Y", "6A", "VCC"]),
        notes: ["Pin 14 = +5V, pin 7 = GND.", "Use 74HC14 instead when cleaning up slow/noisy button edges (Schmitt trigger)."],
    },
    "74HC14": {
        part: "74HC14", description: "Hex Schmitt-trigger inverter (switch debounce / RC oscillator)", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1A", "1Y", "2A", "2Y", "3A", "3Y", "GND", "4Y", "4A", "5Y", "5A", "6Y", "6A", "VCC"]),
        notes: ["Ideal for pushbutton debouncing: button + 10k pull-up + 100nF to GND into 1A gives clean clock edges."],
    },
    "74HC08": {
        part: "74HC08", description: "Quad 2-input AND gate", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1A", "1B", "1Y", "2A", "2B", "2Y", "GND", "3Y", "3A", "3B", "4Y", "4A", "4B", "VCC"]),
        notes: ["Pin 14 = +5V, pin 7 = GND."],
    },
    "74HC32": {
        part: "74HC32", description: "Quad 2-input OR gate", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1A", "1B", "1Y", "2A", "2B", "2Y", "GND", "3Y", "3A", "3B", "4Y", "4A", "4B", "VCC"]),
        notes: ["Pin 14 = +5V, pin 7 = GND."],
    },
    "74HC86": {
        part: "74HC86", description: "Quad 2-input XOR gate", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1A", "1B", "1Y", "2A", "2B", "2Y", "GND", "3Y", "3A", "3B", "4Y", "4A", "4B", "VCC"]),
        notes: ["Pin 14 = +5V, pin 7 = GND."],
    },
    "74HC74": {
        part: "74HC74", description: "Dual D flip-flop with async preset (/PRE) and clear (/CLR), rising-edge CLK", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1/CLR", "1D", "1CLK", "1/PRE", "1Q", "1/Q", "GND", "2/Q", "2Q", "2/PRE", "2CLK", "2D", "2/CLR", "VCC"]),
        notes: ["Pin 14 = +5V, pin 7 = GND.", "/PRE and /CLR are ACTIVE-LOW: tie to +5V when unused.", "CLK must be debounced (no raw pushbutton directly into CLK!)."],
    },
    "74HC595": {
        part: "74HC595", description: "8-bit serial-in parallel-out shift register with output latch & 3-state outputs", package: "DIP-16", supply: "+5V (2–6V)",
        pins: dipPins(["Q1", "Q2", "Q3", "Q4", "Q5", "Q6", "Q7", "GND", "Q7' (serial out)", "/MR (reset, active low)", "SH_CP (shift clk)", "ST_CP (latch clk)", "/OE (output enable, active low)", "SER (data in)", "Q0", "VCC"]),
        notes: ["Pin 16 = +5V, pin 8 = GND.", "Tie /OE (13) to GND for always-on outputs; /MR (10) to +5V unless clearing.", "Pulse ST_CP after shifting 8 bits to update Q0..Q7.", "Do not drive LEDs above total package current (~70mA): use >=330Ω per LED at 5V."],
    },
    "CD4017": {
        part: "CD4017B", description: "Decade counter / Johnson 10-stage decoded outputs Q0–Q9", package: "DIP-16", supply: "+5V (3–15V)",
        pins: dipPins(["Q5", "Q1", "Q0", "Q2", "Q6", "Q7", "Q3", "VSS (GND)", "Q8", "Q4", "Q9", "CO (carry out)", "CLK_INH (active high)", "CLK (rising edge)", "RESET (active high)", "VDD (+5V)"]),
        notes: ["Pin 16 = VDD, pin 8 = VSS.", "Tie CLK_INH (13) to GND and RESET (15) to GND (or to reset button with 10k pull-down).", "Not the same as a ring counter: Q0 is HIGH after reset without needing an injected 1."],
    },
    "NE555": {
        part: "NE555P", description: "Timer (astable / monostable)", package: "DIP-8", supply: "+5V to +15V",
        pins: dipPins(["GND", "TRIG", "OUT", "RESET", "CTRL", "THRES", "DISCH", "VCC"]),
        notes: ["Tie RESET (4) to VCC if unused.", "10nF from CTRL (5) to GND recommended.", "Output is not rail-to-rail (~1.2V drop sourcing at 5V); CMOS TLC555 reaches rails."],
    },
    "NE556": {
        part: "NE556N", description: "Dual 555 timer (debounce + clock in one DIP-14)", package: "DIP-14", supply: "+5V to +15V",
        pins: dipPins(["1DISCH", "1THRES", "1CTRL", "1RESET", "1OUT", "1TRIG", "GND", "2TRIG", "2OUT", "2RESET", "2CTRL", "2THRES", "2DISCH", "VCC"]),
        notes: ["Pin 14 = VCC, pin 7 = GND."],
    },
    "LM324": {
        part: "LM324N", description: "Quad single-supply op-amp (works from +5V/+12V and GND; input common-mode includes GND)", package: "DIP-14", supply: "+3V to +32V single (or ±1.5V to ±16V)",
        pins: dipPins(["1OUT", "1IN-", "1IN+", "V+", "2IN+", "2IN-", "2OUT", "3OUT", "3IN-", "3IN+", "V- (GND)", "4IN+", "4IN-", "4OUT"]),
        notes: ["Pin 4 = V+, pin 11 = V-/GND.", "Output swings to GND + ~20mV and V+ - 1.5V (NOT rail-to-rail).", "Cannot sense inputs above V+ - 1.5V."],
    },
    "TL074": {
        part: "TL074CN", description: "Quad JFET-input op-amp (low bias current; needs dual supply or mid-rail Vref)", package: "DIP-14", supply: "±5V to ±15V (recommended ±12V)",
        pins: dipPins(["1OUT", "1IN-", "1IN+", "V+", "2IN+", "2IN-", "2OUT", "3OUT", "3IN-", "3IN+", "V-", "4IN+", "4IN-", "4OUT"]),
        notes: ["Pin 4 = V+ (+12V), pin 11 = V- (-12V).", "Same pinout as LM324.", "Input common-mode must stay >= 3V above V-: with single supply use a Vref = VCC/2 virtual ground."],
    },
    "LM358": {
        part: "LM358P", description: "Dual single-supply op-amp", package: "DIP-8", supply: "+3V to +32V",
        pins: dipPins(["1OUT", "1IN-", "1IN+", "GND/V-", "2IN+", "2IN-", "2OUT", "V+"]),
        notes: ["Pin 8 = V+, pin 4 = GND/V-."],
    },
    "TL072": {
        part: "TL072CP", description: "Dual JFET-input op-amp (dual supply)", package: "DIP-8", supply: "±5V to ±15V",
        pins: dipPins(["1OUT", "1IN-", "1IN+", "V-", "2IN+", "2IN-", "2OUT", "V+"]),
        notes: ["Pin 8 = V+, pin 4 = V- (same package as LM358 but pin 4 is V-, do not mix supplies!)."],
    },
    "LM339": {
        part: "LM339N", description: "Quad voltage comparator, OPEN-COLLECTOR outputs", package: "DIP-14", supply: "+5V single or ±12V",
        pins: dipPins(["2OUT", "1OUT", "V+", "1IN-", "1IN+", "2IN-", "2IN+", "3IN-", "3IN+", "4IN-", "4IN+", "GND/V-", "4OUT", "3OUT"]),
        notes: ["Pin 3 = V+, pin 12 = GND/V-.", "CRITICAL: outputs are open-collector -> each output needs a 4.7k–10k pull-up resistor to +5V!", "Output goes LOW (sinks) when IN+ < IN-."],
    },
    "74HC02": {
        part: "74HC02", description: "Quad 2-input NOR gate (WARNING: pinout differs from 74HC00/08/32!)", package: "DIP-14", supply: "+5V (2–6V)",
        pins: dipPins(["1Y", "1A", "1B", "2Y", "2A", "2B", "GND", "3A", "3B", "3Y", "4A", "4B", "4Y", "VCC"]),
        notes: ["Pin 14 = +5V, pin 7 = GND.", "Unlike 00/08/32, OUTPUTS are on pins 1, 4, 10, 13 and inputs on 2/3, 5/6, 8/9, 11/12!"],
    },
    "74HC138": {
        part: "74HC138", description: "3-to-8 line decoder/demultiplexer, ACTIVE-LOW outputs /Y0../Y7", package: "DIP-16", supply: "+5V (2–6V)",
        pins: dipPins(["A0", "A1", "A2", "/E1", "/E2", "E3", "/Y7", "GND", "/Y6", "/Y5", "/Y4", "/Y3", "/Y2", "/Y1", "/Y0", "VCC"]),
        notes: ["Pin 16 = +5V, pin 8 = GND.", "Enable requires /E1=0, /E2=0, E3=1.", "Selected output goes LOW (0); all others stay HIGH (1)."],
    },
    "74HC151": {
        part: "74HC151", description: "8-input multiplexer with complementary Y and /W outputs", package: "DIP-16", supply: "+5V (2–6V)",
        pins: dipPins(["I3", "I2", "I1", "I0", "Y", "/W", "/E (strobe)", "GND", "S2", "S1", "S0", "I7", "I6", "I5", "I4", "VCC"]),
        notes: ["Pin 16 = +5V, pin 8 = GND.", "Tie /E (pin 7) LOW to enable.", "Can implement ANY 3-input boolean function directly from its truth table: wire I0..I7 to 0/+5V per row!"],
    },
    "74HC163": {
        part: "74HC163", description: "Synchronous 4-bit binary counter with synchronous clear & parallel load", package: "DIP-16", supply: "+5V (2–6V)",
        pins: dipPins(["/CLR", "CLK", "A (D0)", "B (D1)", "C (D2)", "D (D3)", "ENP", "GND", "/LOAD", "ENT", "QD (Q3)", "QC (Q2)", "QB (Q1)", "QA (Q0)", "RCO", "VCC"]),
        notes: ["Pin 16 = +5V, pin 8 = GND.", "Tie ENP (7) and ENT (10) HIGH to count; tie /LOAD (9) HIGH if not loading.", "Tie /CLR (1) HIGH if unused; both /CLR and /LOAD act ON THE CLOCK EDGE."],
    },
    "CD4511": {
        part: "CD4511BE", description: "BCD-to-7-segment latch/decoder/driver for COMMON-CATHODE displays", package: "DIP-16", supply: "+5V (3–15V)",
        pins: dipPins(["B (I1)", "C (I2)", "/LT (lamp test)", "/BL (blanking)", "/LE (latch enable)", "D (I3)", "A (I0)", "VSS (GND)", "e", "d", "c", "b", "a", "g", "f", "VDD (+5V)"]),
        notes: ["Pin 16 = VDD, pin 8 = VSS.", "Tie /LT (3) and /BL (4) HIGH; /LE (5) LOW for transparent BCD decoding.", "Use COMMON-CATHODE 7-segment display with 330–470Ω per segment."],
    },
    "LM741": {
        part: "LM741CN", description: "Single general-purpose op-amp (legacy; needs dual supply)", package: "DIP-8", supply: "±9V to ±15V",
        pins: dipPins(["Offset Null", "IN-", "IN+", "V-", "Offset Null", "OUT", "V+", "NC"]),
        notes: ["Pin 7 = V+, pin 4 = V-.", "Inputs cannot approach rails (needs >=2V from V+ and V-); not suitable for single 5V supply."],
    },
    "L293D": {
        part: "L293D", description: "Dual H-bridge motor driver (600mA/ch) with internal flyback diodes", package: "DIP-16", supply: "VCC1=+5V logic, VCC2=4.5–36V motor",
        pins: dipPins(["1,2EN", "1A", "1Y", "GND (heatsink)", "GND (heatsink)", "2Y", "2A", "VCC2 (motor)", "3,4EN", "3A", "3Y", "GND (heatsink)", "GND (heatsink)", "4Y", "4A", "VCC1 (logic +5V)"]),
        notes: ["Pin 16 = +5V logic, pin 8 = motor supply, pins 4,5,12,13 = GND.", "~1.8–2.6V total saturation drop at 600mA; use L298N/TB6612FNG for higher current/efficiency."],
    },
    "ULN2003A": {
        part: "ULN2003AN", description: "7-channel NPN Darlington open-collector array (500mA/ch) with flyback diodes", package: "DIP-16", supply: "COM to inductive load +V",
        pins: dipPins(["1B", "2B", "3B", "4B", "5B", "6B", "7B", "GND", "COM (flyback)", "7C", "6C", "5C", "4C", "3C", "2C", "1C"]),
        notes: ["Pin 8 = GND, pin 9 = COM (connect to relay/motor +V if driving coils).", "Great for driving bicolor LED matrices, relays and small steppers from 74HC logic."],
    },
};

// E24 preferred resistor series (decade multipliers applied at format time)
const E24 = [10, 11, 12, 13, 15, 16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75, 82, 91];

export function nearestE24(ohms: number): number {
    if (!Number.isFinite(ohms) || ohms <= 0) return ohms;
    const exp = Math.floor(Math.log10(ohms)) - 1;
    const scale = Math.pow(10, exp);
    let best = E24[0] * scale, bestErr = Infinity;
    for (const e of E24) {
        for (const mul of [1, 10]) {
            const cand = e * mul * scale;
            const err = Math.abs(cand - ohms) / ohms;
            if (err < bestErr) { bestErr = err; best = cand; }
        }
    }
    return best;
}

// E96 (1%) preferred resistor series
const E96 = [100, 102, 105, 107, 110, 113, 115, 118, 121, 124, 127, 130, 133, 137, 140, 143, 147, 150, 154, 158, 162, 165, 169, 174, 178, 182, 187, 191, 196, 200, 205, 210, 215, 221, 226, 232, 237, 243, 249, 255, 261, 267, 274, 280, 287, 294, 301, 309, 316, 324, 332, 340, 348, 357, 365, 374, 383, 392, 402, 412, 422, 432, 442, 453, 464, 475, 487, 499, 511, 523, 536, 549, 562, 576, 590, 604, 619, 634, 649, 665, 681, 698, 715, 732, 750, 768, 787, 806, 825, 845, 866, 887, 909, 931, 953, 976];

export function nearestE96(ohms: number): number {
    if (!Number.isFinite(ohms) || ohms <= 0) return ohms;
    const exp = Math.floor(Math.log10(ohms)) - 2;
    const scale = Math.pow(10, exp);
    let best = E96[0] * scale, bestErr = Infinity;
    for (const e of E96) {
        for (const mul of [1, 10]) {
            const cand = e * mul * scale;
            const err = Math.abs(cand - ohms) / ohms;
            if (err < bestErr) { bestErr = err; best = cand; }
        }
    }
    return best;
}

export function formatOhms(r: number): string {
    if (r >= 1e6) return `${+(r / 1e6).toPrecision(4)} MΩ`;
    if (r >= 1e3) return `${+(r / 1e3).toPrecision(4)} kΩ`;
    return `${+r.toPrecision(4)} Ω`;
}

export function formatFarads(c: number): string {
    if (c >= 1e-3) return `${+(c * 1e3).toPrecision(4)} mF`;
    if (c >= 1e-6) return `${+(c * 1e6).toPrecision(4)} µF`;
    if (c >= 1e-9) return `${+(c * 1e9).toPrecision(4)} nF`;
    return `${+(c * 1e12).toPrecision(4)} pF`;
}

export interface BuildIssue {
    severity: "error" | "warning" | "info";
    code: string;
    message: string;
    fix: string;
}

export interface BomResult {
    summary: {
        elementCount: number;
        physicalPartCount: number;
        estimatedIcCount: number;
        buildableAsDrawn: boolean;
        supplyVoltagesDetected: number[];
    };
    issues: BuildIssue[];
    bom: Array<{
        item: string;
        mpn?: string;
        package: string;
        qty: number;
        refs: string[];
        notes?: string;
    }>;
    potentiometerSettings?: Array<{ ref: string; label: string; part: string; targetOhms: number; turnPercent: number; wiring: string }>;
    gatePacking?: Array<{ chipRef: string; part: string; gates: string[]; powerPins: string }>;
    integrationNotes: string[];
}

const NO_BOM = new Set(["WireElm", "RoutedWireElm", "GroundElm", "LabeledNodeElm", "TextElm", "BoxElm", "LineElm", "ShapeElm", "ProbeElm", "ScopeElm", "TestPointElm"]);

export function buildRealWorldReport(elms: any[]): BomResult {
    const issues: BuildIssue[] = [];
    const buckets = new Map<string, { item: string; mpn?: string; pkg: string; refs: string[]; notes?: string }>();
    const potSettings: NonNullable<BomResult["potentiometerSettings"]> = [];
    const gateQueues: Record<string, { part: string; perChip: number; power: string; gates: string[] }> = {};
    const supplies = new Set<number>();
    let hasDecoupling = false;
    let hasOpAmp = false, hasComparator = false, hasCMOS = false, hasSwitchClock = false;
    let physicalCount = 0;
    const refCounters: Record<string, number> = {};

    const nextRef = (prefix: string) => `${prefix}${(refCounters[prefix] = (refCounters[prefix] ?? 0) + 1)}`;
    const add = (key: string, item: string, pkg: string, ref: string, mpn?: string, notes?: string) => {
        const b = buckets.get(key) ?? { item, mpn, pkg, refs: [], notes };
        b.refs.push(ref);
        if (notes && !b.notes) b.notes = notes;
        buckets.set(key, b);
        physicalCount++;
    };
    const addGate = (part: string, perChip: number, power: string, gateRef: string) => {
        const q = (gateQueues[part] ??= { part, perChip, power, gates: [] });
        q.gates.push(gateRef);
        hasCMOS = true;
    };

    // Detect resistors adjacent to LEDs for current-limiting check
    const pointKey = (x: number, y: number) => `${x},${y}`;
    const resistNodes = new Set<string>();
    const resistCircuitNodes = new Set<any>();
    const capValues: number[] = [];
    const collectResistNodes = (list: any[]) => {
        for (const e of list) {
            const cls: string = e.getClassName?.() ?? "";
            if (cls === "ResistorElm" || cls === "PotElm") {
                for (let p = 0; p < e.getPostCount(); p++) {
                    const pt = e.getPost(p);
                    resistNodes.add(pointKey(pt.x, pt.y));
                    const nd = e.getNode?.(p) ?? e.nodes?.[p];
                    if (nd) resistCircuitNodes.add(nd);
                }
            } else if (Array.isArray(e.elmList) && e.getChildElmList?.() === e.elmList) {
                collectResistNodes(e.elmList);
            }
        }
    };
    collectResistNodes(elms);

    // Expand subcircuits so the BOM counts what's inside custom chips too!
    const flat: any[] = [];
    const visit = (list: any[], prefix: string) => {
        for (const e of list) {
            const cls: string = e.getClassName?.() ?? "";
            if (cls === "SubcircuitElm" && Array.isArray(e.elmList) && e.elmList.length) {
                visit(e.elmList, `${prefix}${e.model?.name ?? "U"}_`);
            } else if (Array.isArray(e.elmList) && e.isComposite?.() !== false && e.elmList.length && cls === "OpAmpRealElm") {
                // OpAmpRealElm is a transistor-level macromodel of ONE physical op-amp: count as op-amp, not its internals.
                flat.push(e);
            } else {
                (e as any).__bomPrefix = prefix;
                flat.push(e);
            }
        }
    };
    visit(elms, "");

    for (const ce of flat) {
        const cls: string = ce.getClassName?.() ?? "";
        if (NO_BOM.has(cls)) continue;
        const pfx: string = ce.__bomPrefix ?? "";
        switch (cls) {
            case "ResistorElm": {
                const ref = pfx + nextRef("R");
                const r = ce.resistance;
                const watts = Math.abs(ce.getPower?.() ?? 0);
                const rating = watts > 0.4 ? "2W" : watts > 0.2 ? "0.5W" : watts > 0.1 ? "0.25W" : "0.25W";
                if (watts > 0.2)
                    issues.push({ severity: "warning", code: "RESISTOR_POWER", message: `${ref} (${formatOhms(r)}) dissipates ${(watts * 1000).toFixed(0)} mW in simulation.`, fix: `Use a ${watts > 0.4 ? "2W" : "0.5W"} resistor (not a standard 1/4W part).` });
                const e24 = nearestE24(r);
                add(`R:${e24}:${rating}`, `${formatOhms(e24)} ±1% ${rating} metal-film resistor`, "Axial THT", ref, undefined,
                    Math.abs(e24 - r) / r > 0.02 ? `Exact sim value ${formatOhms(r)}; use trimpot or series/parallel if precision matters.` : undefined);
                break;
            }
            case "PotElm": {
                const ref = pfx + nextRef("RV");
                const maxR = ce.maxResistance;
                const r1 = maxR * ce.position;
                const code = maxR >= 50000 ? "104" : maxR >= 5000 ? "103" : maxR >= 500 ? "102" : "101";
                const mpn = `Bourns 3296W-1-${code}LF`;
                const label = ce.sliderText && ce.sliderText !== "Resistance" ? ce.sliderText : ref;
                add(`POT:${maxR}`, `${formatOhms(maxR)} 25-turn multiturn trimpot`, "THT 3296W", ref, mpn, `Set wiper-to-end resistance to ${formatOhms(r1)} with a DMM before powering.`);
                potSettings.push({
                    ref, label, part: mpn, targetOhms: Number(r1.toFixed(2)),
                    turnPercent: Number((ce.position * 100).toFixed(2)),
                    wiring: "Rheostat mode: connect terminal 1 and wiper (terminal 2) together, or wire input to terminal 1 and take output from wiper; leave terminal 3 unconnected.",
                });
                break;
            }
            case "CapacitorElm":
            case "PolarCapacitorElm": {
                const polar = cls === "PolarCapacitorElm";
                const ref = pfx + nextRef("C");
                const c = ce.capacitance ?? ce.capacitanceValue ?? 1e-6;
                capValues.push(c);
                if (c >= 9e-8 && c <= 1.1e-7) hasDecoupling = true;
                const vd = Math.abs(ce.getVoltageDiff?.() ?? 0);
                if (polar && (ce.getVoltageDiff?.() ?? 0) < -0.5)
                    issues.push({ severity: "error", code: "CAP_REVERSE_POLARITY", message: `${ref} (${formatFarads(c)} electrolytic) has reverse voltage (${vd.toFixed(2)}V).`, fix: "Reverse the capacitor polarity or use a non-polar film/ceramic part; reversed electrolytics vent/explode." });
                const kind = polar || c >= 1e-6 ? "aluminum electrolytic (mind +/- polarity!)" : c >= 1e-9 ? "X7R ceramic" : "C0G/NP0 ceramic";
                add(`C:${c}:${kind}`, `${formatFarads(c)} ${kind}, rated >= ${Math.max(16, Math.ceil(vd * 2 / 5) * 5)}V`, "Radial THT", ref);
                break;
            }
            case "InductorElm": {
                const ref = pfx + nextRef("L");
                const l = ce.inductance ?? 1e-3;
                const sr = ce.seriesResistance ?? 0;
                add(`L:${l}`, `${l >= 1 ? `${l} H` : l >= 1e-3 ? `${+(l * 1e3).toPrecision(4)} mH` : `${+(l * 1e6).toPrecision(4)} µH`} inductor`, "Radial THT / choke", ref, undefined,
                    sr < 0.05 ? `Sim assumes near-zero DCR (${sr}Ω). Real inductors have DCR + core saturation: measure DCR and add it to 'Series Resistance' in CircuitJS.` : `Includes ${formatOhms(sr)} series resistance.`);
                break;
            }
            case "DiodeElm":
            case "ZenerElm": {
                const ref = pfx + nextRef("D");
                const zener = cls === "ZenerElm";
                const mpn = zener ? `1N473xA / BZX55 (Vz = ${ce.zv ?? ce.zenerVoltage ?? 5.1}V)` : "1N4148 (fast signal) or 1N4007 (mains/relay)";
                add(zener ? `DZ:${ce.zv ?? 5.1}` : "D:1N4148", zener ? `${ce.zv ?? 5.1}V 0.5W Zener diode` : "1N4148 small-signal switching diode (100V, 200mA)", "DO-35 THT", ref, zener ? undefined : "1N4148");
                break;
            }
            case "LEDElm": {
                const ref = pfx + nextRef("LED");
                const pts = [ce.getPost(0), ce.getPost(1)];
                const touchesR = pts.some((pt: any) => resistNodes.has(pointKey(pt.x, pt.y))) ||
                    [0, 1].some(p => {
                        const nd = ce.getNode?.(p) ?? ce.nodes?.[p];
                        return nd && resistCircuitNodes.has(nd);
                    });
                const cur = Math.abs(ce.getCurrent?.() ?? 0);
                if (!touchesR)
                    issues.push({ severity: "error", code: "LED_NO_RESISTOR", message: `${ref} at (${ce.x},${ce.y}) has no series resistor directly on its pins.`, fix: "Put a 330Ω–1kΩ resistor in series (at 5V: 470Ω gives ~6mA). A bare LED on a supply burns out instantly." });
                else if (cur > 0.02)
                    issues.push({ severity: "warning", code: "LED_OVERCURRENT", message: `${ref} carries ${(cur * 1000).toFixed(1)} mA (>20mA standard 5mm LED limit).`, fix: "Increase its series resistor." });
                add("LED:5mm", "5mm LED (red 2.0V / green 2.2V)", "5mm THT", ref, undefined, "Check forward voltage of your color: blue/white LEDs need ~3.2V.");
                break;
            }
            case "OpAmpElm":
            case "OpAmpSwapElm":
            case "OpAmpRealElm": {
                hasOpAmp = true;
                const ref = pfx + nextRef("U");
                add("IC:TL074-slot", "Op-amp slot (pack into TL074CN quad DIP-14 for dual supply, or LM324N for single supply)", "DIP-14 (4/slot)", ref, "TL074CN / LM324N",
                    "Ideal OpAmpElm in CircuitJS has implicit infinite supplies; physical op-amps need explicit V+/V- rails and respect input common-mode range.");
                break;
            }
            case "ComparatorElm": {
                hasComparator = true;
                const ref = pfx + nextRef("U");
                add("IC:LM339-slot", "Comparator slot (pack into LM339N quad DIP-14, open-collector)", "DIP-14 (4/slot)", ref, "LM339N",
                    "MANDATORY: add a 4.7kΩ–10kΩ pull-up from each LM339 output to +5V. Ideal ComparatorElm has a push-pull output; LM339 does not.");
                break;
            }
            case "AndGateElm": addGate("74HC08", 4, "pin 14=+5V, pin 7=GND", pfx + nextRef("G")); break;
            case "NandGateElm": addGate("74HC00", 4, "pin 14=+5V, pin 7=GND", pfx + nextRef("G")); break;
            case "OrGateElm": addGate("74HC32", 4, "pin 14=+5V, pin 7=GND", pfx + nextRef("G")); break;
            case "NorGateElm": addGate("74HC02", 4, "pin 14=+5V, pin 7=GND (NOTE: 74HC02 has different pinout than 00/08/32!)", pfx + nextRef("G")); break;
            case "XorGateElm":
            case "XnorGateElm": addGate("74HC86", 4, "pin 14=+5V, pin 7=GND (XNOR = XOR + 74HC04 inverter)", pfx + nextRef("G")); break;
            case "InverterElm": addGate("74HC04", 6, "pin 14=+5V, pin 7=GND", pfx + nextRef("G")); break;
            case "SchmittElm":
            case "InvertingSchmittElm": addGate("74HC14", 6, "pin 14=+5V, pin 7=GND", pfx + nextRef("G")); break;
            case "DFlipFlopElm":
            case "JKFlipFlopElm":
            case "TFlipFlopElm": {
                hasCMOS = true;
                const ref = pfx + nextRef("U");
                add("IC:74HC74-slot", "Flip-flop slot (2 per 74HC74 DIP-14; tie /PRE & /CLR high if unused)", "DIP-14", ref, "SN74HC74N");
                break;
            }
            case "TimerElm":
            case "MonostableElm": {
                const ref = pfx + nextRef("U");
                add("IC:NE555P", "NE555P timer (or TLC555 CMOS for rail-to-rail output)", "DIP-8", ref, "NE555P", "Tie pin 4 (/RESET) to VCC if unused; 10nF from pin 5 (CTRL) to GND.");
                break;
            }
            case "LogicInputElm": {
                hasCMOS = true;
                const ref = pfx + nextRef("SW");
                const hi = ce.hiV ?? 5;
                if (hi > 5.5)
                    issues.push({ severity: "warning", code: "LOGIC_HIGH_VOLTAGE", message: `${ref} outputs ${hi}V logic HIGH.`, fix: "74HC inputs at 5V VCC are NOT tolerant above VCC+0.5V. Set Logic Input high voltage to 5V (or level-shift)." });
                add("INPUT:BTN", "Tactile pushbutton 6x6mm + 10kΩ pull-down (or SPDT slide switch between +5V and GND)", "THT", ref, undefined,
                    "Never leave a CMOS input floating when the button is released: use a 10kΩ pull-down/pull-up.");
                break;
            }
            case "LogicOutputElm": {
                const ref = pfx + nextRef("TP");
                add("OUT:IND", "Test point / LED indicator (LED + 1kΩ to GND, or 74HC04 buffer)", "THT", ref, undefined, "Keep load <= 4mA if driven directly by 74HC logic.");
                break;
            }
            case "DCVoltageElm":
            case "ACVoltageElm":
            case "RailElm":
            case "VarRailElm":
            case "BatteryElm": {
                const v = Math.abs(ce.maxVoltage ?? ce.voltage ?? 0);
                if (v > 0) supplies.add(Number(v.toPrecision(4)));
                const ref = pfx + nextRef("J");
                add(`PWR:${v}`, `DC supply rail ${v > 0 ? v.toPrecision(4) + "V" : "variable"} (bench supply / buck / 78xx regulator)`, "2-pin screw terminal JST-XH", ref, undefined,
                    "CircuitJS voltage sources have 0Ω internal impedance. Real batteries/supplies have current limits & ripple; add bulk 10–100µF + 100nF at the power entry.");
                break;
            }
            case "SwitchElm":
            case "PushSwitchElm": {
                hasSwitchClock = true;
                const ref = pfx + nextRef("SW");
                add("SW:TACT", "Tactile pushbutton 6x6mm (use diagonally opposite pins!)", "4-pin THT 6x6mm", ref, "B3F-1000",
                    "Mechanical contacts bounce for 1–10ms. If this drives a clock/latch, debounce with 10kΩ + 100nF into 74HC14.");
                break;
            }
            case "NTransistorElm":
            case "PTransistorElm":
            case "NDarlingtonElm":
            case "PDarlingtonElm": {
                const npn = cls.startsWith("N");
                const ref = pfx + nextRef("Q");
                add(npn ? "Q:2N3904" : "Q:2N3906", npn ? "2N3904 NPN transistor (or 2N2222A for >100mA)" : "2N3906 PNP transistor (or 2N2907A)", "TO-92", ref, npn ? "2N3904" : "2N3906",
                    "Check pinout (E-B-C varies between 2N3904 and 2N2222 metal/plastic!). Always use a base resistor; real hFE ~60–150 vs sim default 100.");
                break;
            }
            case "NMosfetElm":
            case "PMosfetElm": {
                const nch = cls === "NMosfetElm";
                const ref = pfx + nextRef("Q");
                add(nch ? "Q:IRLZ44N" : "Q:IRF9540N",
                    nch ? "IRLZ44N logic-level N-MOSFET (fully ON at VGS=5V) / AO3400 SMD for <2A" : "IRF9540N P-MOSFET (drive gate from 12V or level-shift from 5V logic)",
                    "TO-220", ref, nch ? "IRLZ44NPBF" : "IRF9540NPBF",
                    nch
                        ? "Do NOT substitute common IRF540N when driving the gate from 5V logic: IRF540N is specified at VGS=10V and runs hot at 5V. IRLZ44N is the logic-level part. Add 100Ω gate stopper + 10k gate pull-down."
                        : "P-MOSFET needs its gate pulled up to source voltage to turn OFF; from 5V logic with 12V source use an NPN level shifter.");
                break;
            }
            case "RelayElm":
            case "RelayCoilElm": {
                const ref = pfx + nextRef("K");
                add("RLY:5V", "5V SPDT relay (e.g. Songle SRD-05VDC-SL-C) + 1N4148/1N4007 flyback diode across coil", "THT", ref, "SRD-05VDC-SL-C",
                    "A 74HC pin cannot drive a ~70mA relay coil directly: drive via 2N2222/ULN2003 and ALWAYS place a reverse-biased flyback diode across the coil.");
                break;
            }
            case "CustomLogicElm": {
                hasCMOS = true;
                const ref = pfx + nextRef("U");
                const ins = ce.inputCount ?? ce.pins?.filter((p: any) => !p.output).length ?? "?";
                issues.push({
                    severity: "warning", code: "CUSTOM_LOGIC_VIRTUAL",
                    message: `${ref} is a CustomLogicElm ('${ce.model?.name ?? "custom"}', ${ins} inputs) — a virtual truth-table chip with no single off-the-shelf MPN.`,
                    fix: "Synthesize it into 74HC00/04/08/32/86 gates (use the chip_synthesize_logic tool) or flash its truth table into an ATtiny/ATF16V8/GAL or Arduino for a single-chip build.",
                });
                add("IC:CUSTOM", `Custom logic '${ce.model?.name ?? "chip"}' (synthesize to 74HC gates or MCU/CPLD)`, "DIP-14/16/20", ref);
                break;
            }
            default: {
                if (ce.isChip?.() || ce.pins) {
                    hasCMOS = true;
                    const ref = pfx + nextRef("U");
                    add(`CHIP:${cls}`, `${cls} (${ce.getChipName?.() ?? "digital/analog chip"})`, "DIP (verify datasheet pinout)", ref, undefined,
                        "Verify supply pins, unused-input tie-offs and output drive current against the real part's datasheet.");
                } else {
                    const ref = pfx + nextRef("X");
                    add(`OTHER:${cls}`, cls, "See datasheet", ref);
                }
            }
        }
    }

    // Pack loose gates into real DIP-14 ICs
    const gatePacking: NonNullable<BomResult["gatePacking"]> = [];
    let chipSeq = 0;
    for (const q of Object.values(gateQueues)) {
        const nChips = Math.ceil(q.gates.length / q.perChip);
        for (let c = 0; c < nChips; c++) {
            const ref = `U${++chipSeq}`;
            const gates = q.gates.slice(c * q.perChip, (c + 1) * q.perChip);
            gatePacking.push({ chipRef: ref, part: q.part, gates, powerPins: q.power });
            add(`IC:${q.part}`, `${q.part} (${q.perChip}x gate DIP-14)`, "DIP-14", ref, `SN${q.part}N`, `Implements ${gates.join(", ")}. Tie unused gate inputs to GND.`);
            physicalCount -= gates.length - 1; // slots consolidated into 1 IC
        }
    }

    const opAmpSlots = buckets.get("IC:TL074-slot")?.refs.length ?? 0;
    const compSlots = buckets.get("IC:LM339-slot")?.refs.length ?? 0;
    const ffSlots = buckets.get("IC:74HC74-slot")?.refs.length ?? 0;
    const icCount =
        [...buckets.values()].filter(b => b.pkg.includes("DIP")).reduce((acc, b) => {
            if (b.item.startsWith("Op-amp slot")) return acc + Math.ceil(b.refs.length / 4);
            if (b.item.startsWith("Comparator slot")) return acc + Math.ceil(b.refs.length / 4);
            if (b.item.startsWith("Flip-flop slot")) return acc + Math.ceil(b.refs.length / 2);
            return acc + b.refs.length;
        }, 0);

    if (hasOpAmp)
        issues.push({
            severity: "warning", code: "OPAMP_SUPPLY_RAILS",
            message: `${opAmpSlots} op-amp(s) used (${Math.ceil(opAmpSlots / 4)} × TL074CN or LM324N DIP-14).`,
            fix: "Dual supply: TL074 pin 4 = +12V, pin 11 = -12V (inputs near 0V OK). Single supply: LM324 pin 4 = +5V/+12V, pin 11 = GND, bias inputs at Vref = VCC/2 and remember output only swings within ~1.5V of V+.",
        });
    if (hasComparator)
        issues.push({
            severity: "warning", code: "LM339_OPEN_COLLECTOR",
            message: `${compSlots} comparator(s) used (${Math.ceil(compSlots / 4)} × LM339N DIP-14, pin 3 = V+, pin 12 = GND/V-).`,
            fix: "Add one 10kΩ pull-up to +5V on every comparator output before feeding 74HC logic or LEDs.",
        });
    if (ffSlots > 0)
        issues.push({
            severity: "info", code: "FF_PACKING",
            message: `${ffSlots} flip-flop(s) pack into ${Math.ceil(ffSlots / 2)} × 74HC74 DIP-14.`,
            fix: "Tie unused /PRE (pins 4, 10) and /CLR (pins 1, 13) to +5V. Connect pin 14 = +5V, pin 7 = GND.",
        });
    if (!hasDecoupling && (hasCMOS || hasOpAmp || hasComparator)) {
        issues.push({
            severity: "warning", code: "MISSING_DECOUPLING",
            message: "No 100nF ceramic decoupling capacitors found in the schematic.",
            fix: `Add at least ${Math.max(1, icCount)} × 100nF X7R ceramic capacitors (one directly across VCC-GND pins of EVERY IC) plus 10µF electrolytic at power entry. Real CMOS circuits oscillate/reset randomly without them.`,
        });
        add("C:100nF-decoupling", "100nF (0.1µF) X7R ceramic decoupling capacitor, 50V", "Radial 2.54mm", `C_DEC x${Math.max(1, icCount)}`, undefined, "One per IC, as close as possible to its power pins.");
    }
    if (hasSwitchClock)
        issues.push({
            severity: "info", code: "SWITCH_DEBOUNCE",
            message: "Mechanical switches/buttons present.",
            fix: "In CircuitJS switches are bounce-free. On a breadboard, any button clocking a counter/flip-flop needs hardware debouncing (10kΩ + 100nF RC into 74HC14 Schmitt inverter) or multiple counts will trigger per press.",
        });

    const bom = [...buckets.values()]
        .map(b => ({ item: b.item, mpn: b.mpn, package: b.pkg, qty: b.refs.length, refs: b.refs, notes: b.notes }))
        .filter(b => !b.item.includes("slot (pack"))
        .sort((a, b) => a.refs[0].localeCompare(b.refs[0], undefined, { numeric: true }));

    return {
        summary: {
            elementCount: flat.length,
            physicalPartCount: bom.reduce((s, b) => s + b.qty, 0),
            estimatedIcCount: icCount,
            buildableAsDrawn: !issues.some(i => i.severity === "error"),
            supplyVoltagesDetected: [...supplies].sort((a, b) => a - b),
        },
        issues,
        bom,
        potentiometerSettings: potSettings.length ? potSettings : undefined,
        gatePacking: gatePacking.length ? gatePacking : undefined,
        integrationNotes: [
            "Common ground is mandatory: connect GND of +12V, -12V and +5V supplies together (for -12V, its '+' terminal goes to system GND and its '-' terminal is the -12V rail).",
            "Generating +5V logic from +12V: use a 78L05/LM7805 regulator (12V -> IN, GND -> GND, OUT -> +5V) with 330nF on IN and 100nF + 10µF on OUT.",
            "Verify breadboard rail continuity: many full-size breadboards split power rails in the middle.",
        ],
    };
}
