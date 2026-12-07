import test from "node:test";
import assert from "node:assert/strict";
import { buildFromNetlist } from "../src/circuit-builder";
import { HeadlessCircuit } from "../src/engine";

test("builder LOGIC: 74HC00 + 74HC04 = AND driving LED (4/4 vectors)", async () => {
    const logic = await buildFromNetlist({
        title: "NAND+NOT=AND",
        components: [
            { id: "SW_A", type: "logicInput", pins: ["A"] },
            { id: "SW_B", type: "logicInput", pins: ["B"] },
            { id: "U1", type: "74HC00", pins: { 1: "A", 2: "B", 3: "NAND_AB", 7: "GND", 14: "+5V" } },
            { id: "U2", type: "74HC04", pins: { 1: "NAND_AB", 2: "AND_AB", 7: "GND", 14: "+5V" } },
            { id: "R1", type: "resistor", value: "330", pins: ["AND_AB", "LED_A"] },
            { id: "D1", type: "led", pins: ["LED_A", "GND"] },
        ],
    });
    assert.equal(logic.routingVerified, true);
    assert.equal(logic.actualNodeCount, logic.expectedNetCount);
    assert.equal(logic.issues.filter(i => i.severity === "error").length, 0);

    const hc = await HeadlessCircuit.load(logic.xml);
    hc.analyze({ reset: true });
    for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        hc.setInput("A", a); hc.setInput("B", b);
        hc.analyze({ reset: false });
        const r = hc.simulate({ reset: false, duration: 5e-5, samples: 1, probes: ["NAND_AB", "AND_AB"] });
        const v = r.samples.at(-1)!.values;
        assert.equal(v.NAND_AB > 2.5 ? 1 : 0, a & b ? 0 : 1);
        assert.equal(v.AND_AB > 2.5 ? 1 : 0, a & b);
    }
});

test("builder ANALOG: TL074 inverting amp (gain -2 on ±12V) + LM339 threshold", async () => {
    const analog = await buildFromNetlist({
        title: "Inverter + Comparator",
        supplies: { "+12V": 12, "-12V": -12, "+5V": 5 },
        components: [
            { id: "VIN", type: "dcVoltage", value: 1.5, pins: ["GND", "VIN"] },
            { id: "R1", type: "resistor", value: "10k", pins: ["VIN", "SUM"] },
            { id: "R2", type: "resistor", value: "20k", pins: ["SUM", "VAMP"] },
            { id: "U1", type: "TL074", pins: { 2: "SUM", 3: "GND", 1: "VAMP", 4: "+12V", 11: "-12V" } },
            { id: "R3", type: "resistor", value: "10k", pins: ["+5V", "VREF"] },
            { id: "R4", type: "resistor", value: "10k", pins: ["VREF", "GND"] },
            { id: "U2", type: "LM339", pins: { 5: "VAMP", 4: "VREF", 2: "CMP", 3: "+5V", 12: "GND" } },
            { id: "RPU", type: "resistor", value: "10k", pins: ["+5V", "CMP"] },
        ],
    });
    assert.equal(analog.routingVerified, true);
    const hc = await HeadlessCircuit.load(analog.xml);
    hc.analyze({ reset: true });
    const r = hc.simulate({ duration: 1e-3, samples: 1, probes: ["VIN", "SUM", "VAMP", "VREF", "CMP"] });
    const v = r.samples.at(-1)!.values;
    assert.equal(r.diagnostics.stopMessage, null);
    assert.ok(Math.abs(v.VAMP - -3.0) < 0.02, `VAMP=${v.VAMP}`);
    assert.ok(Math.abs(v.VREF - 2.5) < 0.01, `VREF=${v.VREF}`);
    assert.ok(Math.abs(v.SUM) < 0.01, `virtual GND SUM=${v.SUM}`);
});

test("builder ANALOG: rheostat pot divider + op-amp follower + debounced pushbutton + initially-closed switch", async () => {
    const built = await buildFromNetlist({
        title: "Follower + Debounce + Closed SW",
        supplies: { "+12V": 12, "-12V": -12, "+5V": 5 },
        components: [
            { id: "P1", type: "rheostat", value: "10k", pins: ["+5V", "VWIP"], options: { position: 0.4, label: "GAIN" } },
            { id: "RL", type: "resistor", value: "10k", pins: ["VWIP", "GND"] },
            { id: "U1", type: "TL074", pins: { 3: "VWIP", 2: "VBUF", 1: "VBUF", 4: "+12V", 11: "-12V" } },
            { id: "SW0", type: "pushswitch", pins: ["+5V", "RAW"], options: { closed: false } },
            { id: "RPD", type: "resistor", value: "4.7k", pins: ["RAW", "GND"] },
            { id: "RS", type: "resistor", value: "1k", pins: ["RAW", "DB"] },
            { id: "CD", type: "capacitor", value: "1u", pins: ["DB", "GND"] },
            { id: "INV1", type: "InvertingSchmittElm", pins: ["DB", "NDB"] },
            { id: "INV2", type: "InvertingSchmittElm", pins: ["NDB", "BTN"] },
            { id: "LO_BTN", type: "logicOutput", pins: ["BTN"] },
            { id: "SW_INIT", type: "switch", pins: ["VBUF", "TAPPED"], options: { closed: true } },
            { id: "RTAP", type: "resistor", value: "10k", pins: ["TAPPED", "GND"] },
        ],
    });
    // Initially-closed SW_INIT must NOT be reported as a copper short
    assert.equal(built.routingVerified, true, JSON.stringify(built.issues.filter(i => i.severity === "error")));
    const hc = await HeadlessCircuit.load(built.xml);
    hc.analyze({ reset: true });
    hc.simulate({ duration: 1e-3, samples: 1, reset: false, probes: ["VBUF", "VWIP", "BTN"] });
    // R_top = 10k*0.401 = 4.01k, RL = 10k -> VWIP = 5*10/14.01 = 3.56888 V.
    // Closed SW_INIT + RTAP=10k load the BUFFERED output VBUF, NOT VWIP (35.7 uV finite-gain droop only).
    const vwip = hc.readProbe("VWIP"), vbuf = hc.readProbe("VBUF");
    assert.ok(Math.abs(vwip - 3.56888) < 0.002, `VWIP=${vwip}`);
    assert.ok(Math.abs(vbuf - 3.56884) < 0.002, `VBUF=${vbuf}`);
    assert.ok(vwip - vbuf > 20e-6 && vwip - vbuf < 60e-6, `buffer droop=${vwip - vbuf}`);
    assert.ok(hc.readProbe("BTN") < 0.5);
    hc.setSwitch("SW0", true);
    hc.analyze({ reset: false });
    hc.simulate({ duration: 5e-3, samples: 1, reset: false, probes: ["BTN"] });
    assert.ok(hc.readProbe("BTN") > 4.0, `BTN after press=${hc.readProbe("BTN")}`);
});

test("builder guards: invalid generated net names and unmapped 1-pin nets are rejected", async () => {
    const badName = await buildFromNetlist({
        components: [
            { id: "A", type: "logicInput", pins: ["X_undefined"] },
            { id: "R1", type: "resistor", value: "1k", pins: ["X_undefined", "GND"] },
        ],
    });
    assert.equal(badName.routingVerified, false);
    assert.ok(badName.issues.some(i => /Invalid net name "X_undefined"/.test(i.message)));

    const singlePin = await buildFromNetlist({
        components: [
            { id: "A", type: "logicInput", pins: ["X_0"] },
            { id: "R1", type: "resistor", value: "1k", pins: ["X_0", "GND"] },
            { id: "R2", type: "resistor", value: "1k", pins: ["X0", "GND"] }, // typo: X0 has only 1 pin
        ],
    });
    assert.equal(singlePin.routingVerified, false);
    assert.ok(singlePin.issues.some(i => /Net "X0" has only 1 connected pin/.test(i.message)));

    const allowed = await buildFromNetlist({
        allowSinglePinNets: ["TP0"],
        components: [
            { id: "A", type: "logicInput", pins: ["X_0"] },
            { id: "R1", type: "resistor", value: "1k", pins: ["X_0", "GND"] },
            { id: "R2", type: "resistor", value: "1k", pins: ["TP0", "GND"] },
        ],
    });
    assert.equal(allowed.routingVerified, true);
});

test("builder: PLACEMENT_PIN_OVERLAP rejects two explicit parts sharing a post coordinate", async () => {
    await assert.rejects(
        buildFromNetlist({
            components: [
                { id: "R1", type: "resistor", value: "1k", pins: ["A", "GND"], options: { x: 128, y: 128 } },
                { id: "R2", type: "resistor", value: "1k", pins: ["B", "GND"], options: { x: 128, y: 128 } },
            ],
        }),
        /PLACEMENT_PIN_OVERLAP/,
    );
});
