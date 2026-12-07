/**
 * Self-contained MCP client demo over InMemoryTransport:
 * builds & simulates a 74HC logic circuit, audits the TTT weights, predicts a move,
 * and summarizes the physical hardware tables — exactly as an MCP host (Claude/Cursor/VS Code) would.
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCircuitJsMcpServer } from "../src/server";

const server = createCircuitJsMcpServer();
const client = new Client({ name: "demo-agent", version: "1.0.0" }, { capabilities: {} });
const [ct, st] = InMemoryTransport.createLinkedPair();
await Promise.all([server.connect(st), client.connect(ct)]);

const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res: any = await client.callTool({ name, arguments: args });
    if (res.isError) throw new Error(`${name} failed: ${res.content[0].text}`);
    return JSON.parse(res.content[0].text);
};

try {
    const { tools } = await client.listTools();
    console.error(`Connected to circuitjs1-mcp: ${tools.length} tools available.`);

    const built = await call("build_from_netlist", {
        session: "demo",
        title: "74HC00 NAND + 74HC04 AND",
        components: [
            { id: "A", type: "logicInput", pins: ["A"] },
            { id: "B", type: "logicInput", pins: ["B"] },
            { id: "U1", type: "74HC00", pins: { 1: "A", 2: "B", 3: "NAB", 7: "GND", 14: "+5V" } },
            { id: "U2", type: "74HC04", pins: { 1: "NAB", 2: "Y", 7: "GND", 14: "+5V" } },
            { id: "R1", type: "resistor", value: "330", pins: ["Y", "LA"] },
            { id: "D1", type: "led", pins: ["LA", "GND"] },
        ],
    });
    console.error(`Builder: routingVerified=${built.routingVerified}, nodes=${built.actualNodeCount}/${built.expectedNetCount}`);

    for (const [a, b] of [[0, 0], [0, 1], [1, 0], [1, 1]]) {
        await call("set_input", { session: "demo", target: "A", value: a });
        await call("set_input", { session: "demo", target: "B", value: b });
        const sim = await call("simulate", { session: "demo", duration: 5e-5, samples: 1, probes: ["Y"] });
        console.error(`A=${a} B=${b} -> Y=${sim.samples.at(-1).values.Y.toFixed(3)} V`);
    }

    const audit = await call("ttt_verify_weights");
    console.error(`TTT audit: passed=${audit.passed}, states=${audit.reachableDecisionStates}, max|V1|=${audit.maxAbsV1V} V`);
    const pred = await call("ttt_predict", { board: [1, 0, 0, 0, 0, 0, 0, 0, 0], ai: -1, vf: 0.58 });
    console.error(`TTT human corner opening -> AI(O) plays cell ${pred.prediction.selected} (optimal=${pred.prediction.isOptimal})`);
    const hw = await call("ttt_hardware_tables", { section: "summary" });
    console.error("TTT hardware totals:", JSON.stringify(hw.totals));
} finally {
    await client.close();
    await server.close();
}
