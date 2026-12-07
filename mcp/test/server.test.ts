import test from "node:test";
import assert from "node:assert/strict";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createCircuitJsMcpServer } from "../src/server";

async function withClient(fn: (client: Client) => Promise<void>) {
    const server = createCircuitJsMcpServer();
    const client = new Client({ name: "test-client", version: "1.0.0" }, { capabilities: {} });
    const [ct, st] = InMemoryTransport.createLinkedPair();
    await Promise.all([server.connect(st), client.connect(ct)]);
    try { await fn(client); }
    finally { await client.close(); await server.close(); }
}

const parse = (res: any) => JSON.parse(res.content[0].text);

test("MCP server: exposes 20 tools, 4 resources, 2 prompts and reads IC resource", async () => {
    await withClient(async (client) => {
        const tools = await client.listTools();
        assert.equal(tools.tools.length, 20);
        const resources = await client.listResources();
        assert.equal(resources.resources.length, 4);
        const prompts = await client.listPrompts();
        assert.equal(prompts.prompts.length, 2);
        const icRes: any = await client.readResource({ uri: "circuitjs://parts/ics" });
        const ics = JSON.parse(icRes.contents[0].text);
        assert.ok(ics.TL074 || ics["TL074CN"] || Object.keys(ics).length >= 20);
    });
});

test("MCP server: lookup_parts, build_from_netlist, set_input, simulate, read_probe", async () => {
    await withClient(async (client) => {
        const parts: any = await client.callTool({ name: "lookup_parts", arguments: { part: "74HC00", ohms: 1032, engValue: "4.7k" } });
        assert.notEqual(parts.isError, true);
        const p = parse(parts);
        assert.equal(p.resistor.e96.ohms, 1020);
        assert.equal(p.parsedEngValue, 4700);

        const built: any = await client.callTool({
            name: "build_from_netlist",
            arguments: {
                session: "nand",
                components: [
                    { id: "A", type: "logicInput", pins: ["A"] },
                    { id: "B", type: "logicInput", pins: ["B"] },
                    { id: "U1", type: "74HC00", pins: { 1: "A", 2: "B", 3: "Y", 7: "GND", 14: "+5V" } },
                    { id: "RL", type: "resistor", value: "10k", pins: ["Y", "GND"] },
                ],
                includeXml: false,
            },
        });
        assert.notEqual(built.isError, true);
        assert.equal(parse(built).routingVerified, true);

        const setA: any = await client.callTool({ name: "set_input", arguments: { session: "nand", target: "A", value: 1 } });
        const setB: any = await client.callTool({ name: "set_input", arguments: { session: "nand", target: "B", value: 1 } });
        assert.notEqual(setA.isError, true, setA.content?.[0]?.text);
        assert.notEqual(setB.isError, true, setB.content?.[0]?.text);
        const sim: any = await client.callTool({
            name: "simulate",
            arguments: { session: "nand", duration: 5e-5, samples: 1, probes: ["Y"], reset: false },
        });
        assert.notEqual(sim.isError, true);
        const s = parse(sim);
        assert.ok(s.samples.at(-1).values.Y < 0.5, `NAND(1,1) must be LOW, got ${s.samples.at(-1).values.Y}`);

        const probe: any = await client.callTool({ name: "read_probe", arguments: { session: "nand", probes: ["Y"] } });
        assert.ok(parse(probe).values.Y < 0.5);
    });
});

test("MCP server: ttt_verify_weights, ttt_predict and isError on invalid <ccm>", async () => {
    await withClient(async (client) => {
        const audit: any = await client.callTool({ name: "ttt_verify_weights", arguments: {} });
        assert.equal(parse(audit).passed, true);

        const pred: any = await client.callTool({
            name: "ttt_predict",
            arguments: { board: [1, 0, 0, 0, 0, 0, 0, 0, 0], ai: -1, vf: 0.58 },
        });
        const pr = parse(pred);
        assert.equal(pr.prediction.selected, 4);
        assert.equal(pr.prediction.isOptimal, true);

        const bad: any = await client.callTool({
            name: "validate_chip_models",
            arguments: { modelsXml: `<ccm nm="X" sx="2" sy="2"><ext nm="A" nd="1" ps="0" sd="2"/><AnalogSwitch nn="1 2 3"/></ccm>` },
        });
        assert.equal(bad.isError, true);
        assert.match(bad.content[0].text, /unknown element tag/);
    });
});
