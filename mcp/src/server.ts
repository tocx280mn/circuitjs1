/**
 * CircuitJS1 MCP server (stdio).
 *
 * Exposes the REAL CircuitJS1 MNA / Newton-Raphson engine, auto-placing/routing
 * schematic builder, Boolean -> 74HC chip synthesizer, real-world parts/BOM auditor,
 * and the invincible 100% analog neural Tic-Tac-Toe generator & verifier.
 *
 * IMPORTANT: stdout carries JSON-RPC only. All diagnostics go to stderr.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { readFileSync, existsSync } from "node:fs";

import { HeadlessCircuit, validateCompositeModelsXml } from "./engine";
import { REAL_ICS, nearestE24, nearestE96, formatOhms, buildRealWorldReport } from "./parts-db";
import { buildFromNetlist, parseEng, normalizeIC } from "./circuit-builder";
import { synthesizeChip } from "./logic-synth";
import {
    verifyTttWeights, predictTtt, optimalMoves, generateTttAnalogCore,
    generateTttPlayable, buildTttHardwareTables, verifyTttCoreInEngine, loadTttWeights,
    type Board,
} from "./ttt";
import { exportTttDocs } from "./ttt-docs";

const MAX_SESSIONS = 12;
const MAX_RETURN_CHARS = 240_000;

function ok(data: unknown) {
    let text = JSON.stringify(data, null, 2) ?? "null";
    let truncated = false;
    if (text.length > MAX_RETURN_CHARS) {
        text = text.slice(0, MAX_RETURN_CHARS);
        truncated = true;
    }
    return {
        content: [{ type: "text" as const, text: truncated ? text + `\n...[truncated at ${MAX_RETURN_CHARS} chars; narrow probes/output options]` : text }],
    };
}

function fail(err: unknown) {
    const msg = err instanceof Error ? `${err.message}` : String(err);
    return { isError: true as const, content: [{ type: "text" as const, text: msg }] };
}

const boardSchema = z.array(z.union([z.literal(-1), z.literal(0), z.literal(1)]))
    .length(9)
    .describe("9 cells in reading order [0..8]: 0=empty, 1=X, -1=O");

const actionSchema = z.object({
    at: z.number().nonnegative().describe("Simulation time in seconds when the action fires"),
    type: z.enum(["setInput", "setSwitch", "toggleSwitch", "pulse"]),
    target: z.string().min(1).describe("Control name (label/net), 'logicInput:0', 'pushSwitch:0', 'switch:0'"),
    value: z.union([z.boolean(), z.number()]).optional().describe("setInput: 0/1 or bool; setSwitch: true=closed; pulse: hold seconds (default 1e-4)"),
});

export function createCircuitJsMcpServer() {
    const sessions = new Map<string, HeadlessCircuit>();
    const getSession = async (id = "default", xml?: string): Promise<HeadlessCircuit> => {
        if (xml !== undefined) {
            const hc = await HeadlessCircuit.load(xml);
            if (sessions.has(id)) sessions.delete(id);
            sessions.set(id, hc);
            while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
            return hc;
        }
        const hc = sessions.get(id);
        if (!hc) throw new Error(`No circuit in session "${id}". Load one first (load_circuit / build_from_netlist / ttt_generate_*) or pass "xml".`);
        sessions.delete(id); sessions.set(id, hc); // LRU touch
        hc.activate();
        return hc;
    };

    const server = new McpServer(
        { name: "circuitjs1-mcp", version: "1.0.0" },
        {
            capabilities: { tools: {}, resources: {}, prompts: {} },
            instructions:
                "Real CircuitJS1 SPICE/digital engine + schematic auto-builder + 74HC logic synthesizer + invincible analog neural Tic-Tac-Toe toolkit. " +
                "Workflow: build_from_netlist (or load_circuit) -> analyze_circuit -> set_input/set_switch -> simulate with probes -> export_xml. " +
                "Always check routingVerified, diagnostics.stopMessage and issues before claiming a circuit works on real hardware.",
        },
    );

    const sessionArg = { session: z.string().default("default").describe("Named circuit session (default: 'default')") };

    // ---------------------------------------------------------------- Engine
    server.registerTool("load_circuit", {
        title: "Load CircuitJS1 circuit",
        description: "Load a CircuitJS1 circuit (native XML <cir> or legacy text '$ 1 ...' dump) into a named simulation session.",
        inputSchema: {
            ...sessionArg,
            xml: z.string().min(3).describe("CircuitJS1 XML (<cir>...</cir>) or legacy text dump"),
            analyze: z.boolean().default(true).describe("Run MNA analysis immediately (default true)"),
        },
    }, async ({ session, xml, analyze }) => {
        try {
            const hc = await getSession(session, xml);
            if (analyze) hc.analyze({ reset: true });
            return ok({
                session, timeStep: hc.timeStep,
                controls: hc.listControls(), labels: hc.listLabels(),
                diagnostics: hc.diagnostics(),
            });
        } catch (e) { return fail(e); }
    });

    server.registerTool("list_controls", {
        title: "List interactive controls",
        description: "List logic inputs, switches, momentary pushbuttons and potentiometers with their resolved node labels and current states.",
        inputSchema: sessionArg,
    }, async ({ session }) => {
        try { const hc = await getSession(session); return ok({ controls: hc.listControls(), labels: hc.listLabels() }); }
        catch (e) { return fail(e); }
    });

    server.registerTool("set_input", {
        title: "Set digital logic input",
        description: "Set a LogicInputElm LOW (0) or HIGH (1). Call simulate afterwards (analysis is re-run automatically when needed).",
        inputSchema: { ...sessionArg, target: z.string().min(1), value: z.union([z.boolean(), z.number().int().min(0).max(1)]) },
    }, async ({ session, target, value }) => {
        try {
            const hc = await getSession(session);
            hc.setInput(target, value);
            hc.analyze({ reset: false });
            return ok({ target, value, controls: hc.listControls().filter(c => c.name === target || c.id === target) });
        } catch (e) { return fail(e); }
    });

    server.registerTool("set_switch", {
        title: "Open/close switch or pushbutton",
        description: "Set a switch or momentary pushbutton: closed=true (pressed / position 0) or closed=false (open / position 1).",
        inputSchema: { ...sessionArg, target: z.string().min(1), closed: z.boolean() },
    }, async ({ session, target, closed }) => {
        try {
            const hc = await getSession(session);
            hc.setSwitch(target, closed);
            hc.analyze({ reset: false });
            return ok({ target, closed, controls: hc.listControls().filter(c => c.name === target || c.id === target) });
        } catch (e) { return fail(e); }
    });

    server.registerTool("set_pot", {
        title: "Set potentiometer position",
        description: "Set a PotElm slider in [0,1]: R1 = maxR * position (between post 0 and wiper post 2), R2 = maxR * (1 - position).",
        inputSchema: { ...sessionArg, target: z.string().min(1), position: z.number().min(0).max(1) },
    }, async ({ session, target, position }) => {
        try {
            const hc = await getSession(session);
            hc.setPot(target, position);
            hc.analyze({ reset: false });
            return ok({ target, position, resistanceOhms: hc.readProbe(`pot:${target}`) });
        } catch (e) { return fail(e); }
    });

    server.registerTool("simulate", {
        title: "Run deterministic SPICE/digital transient",
        description: "Advance the real CircuitJS1 MNA + Newton-Raphson engine deterministically with optional timed actions and labeled-node probes.",
        inputSchema: {
            ...sessionArg,
            duration: z.number().positive().max(60).optional().describe("Stop time in seconds (default 2000 * timeStep)"),
            samples: z.number().int().min(1).max(500).default(20),
            probes: z.array(z.string()).max(80).optional().describe("Node labels (e.g. 'OUT', 'V2_4'), 'node:3', 'pot:R1', 'led:0'. Default: all labeled nodes."),
            actions: z.array(actionSchema).max(200).optional(),
            reset: z.boolean().default(false).describe("Reset voltages/state to t=0 before running (default false: continue from current state)"),
            timeStep: z.number().positive().max(1e-2).optional(),
        },
    }, async (args) => {
        try {
            const hc = await getSession(args.session);
            if (args.reset || args.timeStep) hc.analyze({ reset: args.reset, timeStep: args.timeStep });
            else hc.analyze({ reset: false });
            const r = hc.simulate({
                duration: args.duration, samples: args.samples, probes: args.probes,
                actions: args.actions as any, reset: args.reset, timeStep: args.timeStep,
            });
            return ok(r);
        } catch (e) { return fail(e); }
    });

    server.registerTool("read_probe", {
        title: "Read instantaneous probe values",
        description: "Read current voltage at node labels / 'node:N', resistance at 'pot:NAME', or LED current (mA) at 'led:N' without advancing time.",
        inputSchema: { ...sessionArg, probes: z.array(z.string().min(1)).min(1).max(80) },
    }, async ({ session, probes }) => {
        try {
            const hc = await getSession(session);
            const values: Record<string, number> = {};
            for (const p of probes) values[p] = hc.readProbe(p);
            return ok({ simTime: hc.diagnostics().simTime, values });
        } catch (e) { return fail(e); }
    });

    server.registerTool("analyze_circuit", {
        title: "Analyze circuit & real-world buildability",
        description: "Run MNA analysis, open-pin/bad-connection diagnostics and a real-world BOM/buildability audit (missing decoupling, CMOS floating inputs, supply checks).",
        inputSchema: { ...sessionArg, reset: z.boolean().default(false), timeStep: z.number().positive().optional() },
    }, async ({ session, reset, timeStep }) => {
        try {
            const hc = await getSession(session);
            hc.analyze({ reset, timeStep });
            const bom = buildRealWorldReport(hc.app.elmList);
            return ok({ diagnostics: hc.diagnostics(), realWorld: bom });
        } catch (e) { return fail(e); }
    });

    server.registerTool("export_xml", {
        title: "Export CircuitJS1 XML",
        description: "Serialize the current session circuit to native CircuitJS1 XML (openable directly in CircuitJS1 / circuitjs.com).",
        inputSchema: sessionArg,
    }, async ({ session }) => {
        try { const hc = await getSession(session); return ok({ xml: hc.toXml() }); }
        catch (e) { return fail(e); }
    });

    // ------------------------------------------------------- Builder & Synth
    server.registerTool("build_from_netlist", {
        title: "Build routed schematic from netlist",
        description: "Auto-place and auto-route a collision-free CircuitJS1 schematic from a structured netlist (passives, 24 real DIP ICs, op-amps, logic inputs/outputs, custom <ccm> subcircuits). Verifies net<->node isomorphism in a fresh engine instance.",
        inputSchema: {
            ...sessionArg,
            title: z.string().optional(),
            timeStep: z.number().positive().default(5e-6),
            supplies: z.record(z.string(), z.number()).optional().describe("e.g. { '+5V': 5, '+12V': 12, '-12V': -12 }"),
            decoupling: z.boolean().default(true),
            busLabelThreshold: z.number().int().min(2).max(1000).default(8),
            customChipModels: z.string().optional().describe("Embedded <ccm>/<clm> XML model definitions"),
            allowSinglePinNets: z.array(z.string()).optional(),
            components: z.array(z.object({
                id: z.string().min(1),
                type: z.string().min(1).describe("'resistor','capacitor','inductor','led','diode','zener','pot','rheostat','opamp','switch','pushswitch','logicInput','logicOutput','rail','subcircuit' or DIP part ('74HC00','TL074','LM339','NE555',...)"),
                value: z.union([z.string(), z.number()]).optional(),
                pins: z.union([z.array(z.string()), z.record(z.string(), z.string())]),
                options: z.record(z.string(), z.any()).optional(),
            })).min(1),
            loadIntoSession: z.boolean().default(true),
            includeXml: z.boolean().default(true),
        },
    }, async (args) => {
        try {
            const built = await buildFromNetlist({
                title: args.title, timeStep: args.timeStep, supplies: args.supplies,
                decoupling: args.decoupling, busLabelThreshold: args.busLabelThreshold,
                customChipModels: args.customChipModels, allowSinglePinNets: args.allowSinglePinNets,
                components: args.components as any,
            });
            if (args.loadIntoSession) await getSession(args.session, built.xml);
            const errorCount = built.issues.filter(i => i.severity === "error").length;
            return ok({
                session: args.loadIntoSession ? args.session : undefined,
                routingVerified: built.routingVerified,
                expectedNetCount: built.expectedNetCount, actualNodeCount: built.actualNodeCount,
                errorCount, issues: built.issues,
                bom: built.bom,
                pinTableCount: built.pinTable.length,
                xml: args.includeXml ? built.xml : undefined,
            });
        } catch (e) { return fail(e); }
    });

    server.registerTool("validate_chip_models", {
        title: "Validate <ccm> composite chip models",
        description: "Strictly validate embedded <ccm> XML against the engine registry: unknown tags, display-only labels inside <ccm>, nn node-count mismatches, duplicate/unused <ext> pins, undersized sx/sy.",
        inputSchema: { modelsXml: z.string().min(4) },
    }, async ({ modelsXml }) => {
        try { await validateCompositeModelsXml(modelsXml); return ok({ valid: true }); }
        catch (e) { return fail(e); }
    });

    server.registerTool("synthesize_logic_chip", {
        title: "Synthesize Boolean logic into 74HC chip",
        description: "Minimize Boolean SOP (Quine-McCluskey + exact Petrick) from expressions or truth table with don't-cares, synthesize NAND2/NOT gates, pack into 74HC00/74HC04 DIP-14 pinouts, emit <ccm>+<clm> models and exhaustively verify all 2^N vectors (N<=10) in the real engine.",
        inputSchema: {
            name: z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/),
            inputs: z.array(z.string().min(1)).max(12).optional(),
            expressions: z.union([z.record(z.string(), z.string()), z.array(z.string())]).optional()
                .describe("e.g. { SUM: 'A ^ B ^ CIN', COUT: '(A & B) | (CIN & (A ^ B))' }. Operators: ! ~ NOT, & * AND, | + OR, ^ XOR; parentheses supported."),
            truthTable: z.array(z.object({
                in: z.union([z.string(), z.array(z.number().int().min(0).max(1))]),
                out: z.record(z.string(), z.union([z.literal(0), z.literal(1), z.enum(["-", "x", "X", "?"]), z.number()])),
            })).optional(),
            verify: z.boolean().default(true),
            includeFlatSchematic: z.boolean().default(false),
        },
    }, async (args) => {
        try {
            if (!args.expressions && !args.truthTable) throw new Error("Provide either expressions or truthTable");
            const r = await synthesizeChip({
                name: args.name, inputs: args.inputs, expressions: args.expressions as any,
                truthTable: args.truthTable as any, verify: args.verify, includeFlatSchematic: args.includeFlatSchematic,
            });
            return ok({
                name: r.name, inputs: r.inputs, outputs: r.outputs, externalPinOrder: r.externalPinOrder,
                minimizedSOP: r.minimizedSOP, stats: r.stats, dipPinout: r.dipPinout,
                verification: r.verification, modelsXml: r.modelsXml,
                flatSchematicXml: r.flatSchematicXml,
            });
        } catch (e) { return fail(e); }
    });

    server.registerTool("lookup_parts", {
        title: "Look up real ICs & E24/E96 values",
        description: "Query the real DIP IC database (pinouts, supply pins, MPNs, notes) and snap resistor/engineering values to nearest E24 (5%) or E96 (1%).",
        inputSchema: {
            part: z.string().optional().describe("Part number e.g. 'TL074', 'LM339', '74HC74' (omit to list all supported parts)"),
            ohms: z.number().positive().optional().describe("Target resistance in ohms to snap to E24/E96"),
            engValue: z.string().optional().describe("Engineering string to parse, e.g. '4.7k', '100n', '2.2M'"),
        },
    }, async ({ part, ohms, engValue }) => {
        try {
            const out: any = {};
            if (part) {
                const key = normalizeIC(part);
                const ic = REAL_ICS[key] ?? REAL_ICS[part.toUpperCase()];
                if (!ic) return fail(`Unknown part "${part}". Supported: ${Object.keys(REAL_ICS).join(", ")}`);
                out.ic = { key, ...ic };
            } else out.supportedParts = Object.keys(REAL_ICS);
            if (ohms !== undefined) {
                const e24 = nearestE24(ohms), e96 = nearestE96(ohms);
                out.resistor = {
                    targetOhms: ohms,
                    e24: { ohms: e24, formatted: formatOhms(e24), errorPct: +((e24 - ohms) / ohms * 100).toFixed(3) },
                    e96: { ohms: e96, formatted: formatOhms(e96), errorPct: +((e96 - ohms) / ohms * 100).toFixed(3) },
                };
            }
            if (engValue !== undefined) out.parsedEngValue = parseEng(engValue, NaN);
            return ok(out);
        } catch (e) { return fail(e); }
    });

    // --------------------------------------------------- Analog Neural TTT
    server.registerTool("ttt_verify_weights", {
        title: "Audit invincible TTT weights",
        description: "Exhaustively verify all 4,520 reachable decision states at Vf in {0.50,0.54,0.58,0.62,0.68}V with physical E96 Rbal KCL, plus full minimax DFS proof that neither X nor O can ever be beaten.",
        inputSchema: {},
    }, async () => {
        try { return ok(verifyTttWeights()); } catch (e) { return fail(e); }
    });

    server.registerTool("ttt_predict", {
        title: "Predict analog TTT move",
        description: "Evaluate the quantized physical-weight network (layer 1 -> ReLU -> layer 2 -> WTA window -> fixed priority) on a board and compare against exact minimax optimal moves.",
        inputSchema: {
            board: boardSchema,
            ai: z.union([z.literal(1), z.literal(-1)]).describe("Side to move: 1 = X, -1 = O"),
            vf: z.number().min(0.4).max(0.8).default(0.58).describe("1N4148 forward drop in volts (default 0.58; SPICE measures ~0.58-0.60)"),
        },
    }, async ({ board, ai, vf }) => {
        try {
            if (board.some((c, j) => c !== 0 && board.indexOf(c) !== j)) { /* values only */ }
            const b = [...board] as Board;
            const opt = optimalMoves([...b], ai);
            if (!opt.length) return fail("Board is already terminal (win or full); no moves available.");
            return ok({ board: b, ai: ai === 1 ? "X" : "O", optimalMoves: opt, prediction: predictTtt(b, ai, { vf }) });
        } catch (e) { return fail(e); }
    });

    server.registerTool("ttt_generate_core", {
        title: "Generate analog TTT core schematic",
        description: "Generate the complete routed analog neural core testbench (X/O logic inputs -> 20 TL074+ReLU+buffer neurons -> 9 TL074 output summers -> 1N4148 WTA + LM339 -> 74HC candidate + priority -> SEL_0..8). Loads into session.",
        inputSchema: { ...sessionArg, includeXml: z.boolean().default(true) },
    }, async ({ session, includeXml }) => {
        try {
            const core = await generateTttAnalogCore();
            await getSession(session, core.xml);
            return ok({
                session, routingVerified: core.routingVerified,
                expectedNetCount: core.expectedNetCount, actualNodeCount: core.actualNodeCount,
                issues: core.issues.filter(i => i.severity !== "info"),
                priorityChip: core.priorityChip,
                xml: includeXml ? core.xml : undefined,
            });
        } catch (e) { return fail(e); }
    });

    server.registerTool("ttt_generate_playable", {
        title: "Generate full playable TTT board schematic",
        description: "Generate the complete playable board: 9 debounced buttons, power-on + manual RESET, synchronous MCLK 74HC74 cells, win/draw LOCK detector + LEDs, full analog neural core, WTA, LM339 interface and priority encoder. Loads into session.",
        inputSchema: { ...sessionArg, includeXml: z.boolean().default(true) },
    }, async ({ session, includeXml }) => {
        try {
            const p = await generateTttPlayable();
            await getSession(session, p.xml);
            return ok({
                session, routingVerified: p.routingVerified,
                expectedNetCount: p.expectedNetCount, actualNodeCount: p.actualNodeCount,
                issues: p.issues.filter(i => i.severity !== "info"),
                controlsHint: "Buttons: BTN_0..BTN_8 (set_switch closed=true/false); RST_SW; logic inputs AI_IS_X (0=AI plays O, 1=AI plays X) and AI_PULSE.",
                xml: includeXml ? p.xml : undefined,
            });
        } catch (e) { return fail(e); }
    });

    server.registerTool("ttt_hardware_tables", {
        title: "Get exact TTT BOM, DIP pinouts & trimpot tables",
        description: "Derive the exact physical hardware tables from the netlist: 84-chip DIP-14 pin-by-pin packing (TL074, LM339, 74HC), BOM, 545 trimpot targets with IC/pin, 29 E96 Rbal values, and passive/diode wiring.",
        inputSchema: {
            section: z.enum(["summary", "bom", "chips", "pots", "rbal", "passives", "all"]).default("summary"),
            layer: z.union([z.literal(1), z.literal(2)]).optional(),
        },
    }, async ({ section, layer }) => {
        try {
            const t = await buildTttHardwareTables();
            if (section === "summary") return ok({ totals: t.totals, stats: t.stats, hardware: t.hardware, buildNotes: t.buildNotes });
            if (section === "bom") return ok({ totals: t.totals, bomSummary: t.bomSummary });
            if (section === "chips") return ok({ chips: t.chips });
            if (section === "pots") return ok({ pots: layer ? (layer === 1 ? t.potsByLayer.layer1 : t.potsByLayer.layer2) : t.pots });
            if (section === "rbal") return ok({ balanceResistors: t.balanceResistors });
            if (section === "passives") return ok({ resistors: t.resistors, capacitors: t.capacitors, diodes: t.diodes, leds: t.leds });
            return ok(t);
        } catch (e) { return fail(e); }
    });

    server.registerTool("ttt_verify_spice", {
        title: "Verify TTT core in real SPICE engine",
        description: "Generate (or load provided XML) analog TTT core and play N curated+random boards through the real CircuitJS1 nonlinear SPICE engine, comparing SEL_* against exact minimax optimal moves using each board's measured WTA diode drop.",
        inputSchema: {
            count: z.number().int().min(7).max(128).default(24),
            xml: z.string().optional().describe("Optional pre-generated core XML (skips regeneration)"),
        },
    }, async ({ count, xml }) => {
        try {
            const r = await verifyTttCoreInEngine(xml, count);
            return ok({ ...r, results: r.results.filter(x => !x.optimal).length ? r.results.filter(x => !x.optimal) : r.results.slice(0, 7) });
        } catch (e) { return fail(e); }
    });

    server.registerTool("ttt_export_docs", {
        title: "Export TTT build guide & tables to disk",
        description: "Write Spanish/English build guides, BOM (MD/CSV), 545-trimpot calibration tables (MD/CSV), Rbal CSV, 84-chip DIP pinout wiring guide, passives CSV and ready-to-open CircuitJS1 XML schematics.",
        inputSchema: { outDir: z.string().optional().describe("Target directory (default: <repo>/docs/ttt)") },
    }, async ({ outDir }) => {
        try {
            const defaultDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../docs/ttt");
            return ok(await exportTttDocs(outDir ? resolve(outDir) : defaultDir));
        } catch (e) { return fail(e); }
    });

    // ------------------------------------------------------------- Resources
    const resourceText = (uri: string, text: string, mimeType = "text/markdown") => ({
        contents: [{ uri, mimeType, text }],
    });
    const docsDir = resolve(fileURLToPath(new URL(".", import.meta.url)), "../../docs/ttt");

    server.registerResource("real-ics", "circuitjs://parts/ics", {
        title: "Real DIP IC catalog",
        description: "24 real DIP integrated circuits with datasheet pinouts, supply pins, MPNs and hardware notes",
        mimeType: "application/json",
    }, async (uri) => resourceText(uri.href, JSON.stringify(REAL_ICS, null, 2), "application/json"));

    server.registerResource("ttt-audit", "circuitjs://ttt/audit", {
        title: "TTT physical weights & invincibility audit",
        description: "Summary of H=20 physical weights, E96 Rbal audit across 5 diode drops and minimax DFS proof",
        mimeType: "application/json",
    }, async (uri) => {
        const w = loadTttWeights();
        return resourceText(uri.href, JSON.stringify({ hardware: w.hardware, H: w.H, rf1Ohms: w.rf1Ohms, rf2Ohms: w.rf2Ohms, stats: w.stats, allPhysicalAuditsPassed: w.allPhysicalAuditsPassed }, null, 2), "application/json");
    });

    for (const [name, file, title] of [
        ["ttt-guide-es", "guia-construccion.es.md", "Guía de construcción (Español) — TTT neuronal analógico"],
        ["ttt-guide-en", "build-guide.en.md", "Build Guide (English) — Analog Neural Tic-Tac-Toe"],
    ] as const) {
        server.registerResource(name, `circuitjs://ttt/${file}`, {
            title, description: title, mimeType: "text/markdown",
        }, async (uri) => {
            const p = resolve(docsDir, file);
            if (!existsSync(p)) await exportTttDocs(docsDir);
            return resourceText(uri.href, readFileSync(p, "utf8"));
        });
    }

    // --------------------------------------------------------------- Prompts
    server.registerPrompt("design-verified-circuit", {
        title: "Design & verify a real-world circuit",
        description: "Guide the agent to build, route, simulate and audit a buildable CircuitJS1 schematic",
        argsSchema: { goal: z.string().min(1).describe("What the circuit should do") },
    }, ({ goal }) => ({
        messages: [{
            role: "user",
            content: {
                type: "text",
                text:
                    `Design a physically buildable CircuitJS1 circuit for: ${goal}\n\n` +
                    "Steps:\n1. Check lookup_parts for real DIP pinouts and E96/E24 values.\n" +
                    "2. Use build_from_netlist with real part numbers and explicit supplies. Confirm routingVerified=true and errorCount=0.\n" +
                    "3. Run analyze_circuit and resolve every error/warning that affects real hardware (decoupling, floating CMOS inputs, supply rails).\n" +
                    "4. Run simulate with timed actions and probes covering normal AND edge cases; check diagnostics.stopMessage is null.\n" +
                    "5. Deliver export_xml plus a concise wiring/BOM summary and measured simulation results.",
            },
        }],
    }));

    server.registerPrompt("build-analog-ttt", {
        title: "Build & verify the analog neural Tic-Tac-Toe",
        description: "Generate, SPICE-verify and export physical build docs for the invincible analog Tic-Tac-Toe",
        argsSchema: { boards: z.string().optional().describe("Number of SPICE boards to verify (default 24)") },
    }, ({ boards }) => ({
        messages: [{
            role: "user",
            content: {
                type: "text",
                text:
                    "Generate and verify the invincible 100% analog neural Tic-Tac-Toe:\n" +
                    "1. Run ttt_verify_weights (must pass 4,520 states x 5 Vf + X/O DFS).\n" +
                    `2. Run ttt_verify_spice with count=${boards ?? "24"} (all boards must be optimal).\n` +
                    "3. Run ttt_generate_playable and confirm routingVerified=true.\n" +
                    "4. Run ttt_export_docs and summarize the BOM totals, power-on self-test voltages and file paths for the user.",
            },
        }],
    }));

    return server;
}

export async function startStdioServer() {
    const server = createCircuitJsMcpServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("[circuitjs1-mcp] MCP stdio server ready (20 tools, 4 resources, 2 prompts).");
    return server;
}

const isMain = process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));
if (isMain) {
    startStdioServer().catch(err => {
        console.error("[circuitjs1-mcp] Fatal error:", err);
        process.exit(1);
    });
}
