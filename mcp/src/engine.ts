/**
 * Headless, deterministic CircuitJS1 simulation engine for Node / MCP.
 *
 * Runs the REAL CircuitJS1 SimulationManager (MNA + Newton-Raphson + adaptive
 * time step) without a browser, using SimulationManager.testHooks so results
 * never depend on wall-clock timing. Multiple circuits can coexist; each call
 * re-activates its own CirSim/CircuitElm context before touching the engine.
 */
import { CirSim } from "../../ts/CirSim";
import { CircuitElm } from "../../ts/CircuitElm";
import { SimulationManager } from "../../ts/SimulationManager";
import { StringTokenizer } from "../../ts/StringTokenizer";
import { CustomLogicModel } from "../../ts/CustomLogicModel";
import { DiodeModel } from "../../ts/DiodeModel";
import { TransistorModel } from "../../ts/TransistorModel";
import { MosfetModel } from "../../ts/MosfetModel";
import { SubcircuitModel } from "../../ts/SubcircuitModel";
import { RelayModel } from "../../ts/RelayModel";
import { ModelRegistry } from "../../ts/ModelRegistry";
import { CircuitXMLDeserializer } from "../../ts/CircuitXMLDeserializer";
import { CircuitXMLSerializer } from "../../ts/CircuitXMLSerializer";
import { registerElements, registerLastElements } from "../../ts/registerElements";
import { ElementFactory } from "../../ts/ElementFactory";
import { makeHeadlessApp } from "../../ts/scripts/headlessApp";
import { UIManager } from "../../ts/UIManager";
import { Rectangle } from "../../ts/Rectangle";

export interface SimAction {
    /** Simulation time in seconds at which to apply the action. */
    at: number;
    type: "setInput" | "setSwitch" | "toggleSwitch" | "pulse";
    /** Control name: nearby node label (e.g. "BTN0", "IN_A") or "index:2". */
    target: string;
    /** For setInput: boolean or 0/1. For setSwitch: true=closed, false=open. For pulse: hold time in seconds. */
    value?: boolean | number;
}

export interface SimulateOptions {
    /** Stop time in seconds (default: 2000 * timeStep). */
    duration?: number;
    /** Number of evenly spaced samples (default: 20, max: 500). */
    samples?: number;
    /** Probe names: node label ("S0"), "label:S0", "node:3", "pot:R1", "led:0". Default: all labeled nodes. */
    probes?: string[];
    /** Timed input/switch actions applied deterministically during the run. */
    actions?: SimAction[];
    /** Override time step in seconds before analyzing. */
    timeStep?: number;
    /** Start from reset() (default true). */
    reset?: boolean;
}

export interface SampleRow {
    t: number;
    values: Record<string, number>;
}

let registered = false;
let savedTestHooks: any = null;

async function ensureRegistered(): Promise<void> {
    if (registered) return;
    // Never pollute stdout: MCP stdio transport requires stdout to carry JSON-RPC only.
    (SimulationManager as any).console = (...args: unknown[]) => console.error("[circuitjs]", ...args);
    (CirSim as any).console = (...args: unknown[]) => console.error("[circuitjs]", ...args);
    const bootstrap = makeHeadlessApp();
    try { registerElements(); } catch { /* elements needing canvas fail only on draw */ }
    await ElementFactory.ensureLoaded(ElementFactory.lazyClassNames());
    try { registerLastElements(); } catch { /* ignore */ }
    for (const [name, ctor] of (ElementFactory as any).classMap as Map<string, any>) {
        try { bootstrap.register(name, new ctor(0, 0)); } catch { /* skip UI-only ctor */ }
    }
    savedTestHooks = (SimulationManager as any).testHooks;
    registered = true;
}

export class HeadlessCircuit {
    app: any;
    sim: any;
    timeStep = 5e-6;
    /** Browser Simulation Speed scrollbar value written to exported XML (117 = CircuitJS1 default). */
    speedBar = 117;
    sourceFormat: "xml" | "text" = "text";
    analyzed = false;
    loadWarnings: string[] = [];

    private constructor(app: any) {
        this.app = app;
        this.sim = app.sim;
    }

    static async load(text: string): Promise<HeadlessCircuit> {
        await ensureRegistered();
        // Isolate per-circuit models (<ccm>, <clm>, diode/transistor models) from other circuits.
        ModelRegistry.clearAllLocal();
        const app = makeHeadlessApp();
        app.ui.currentBar = { getValue: () => 50 };
        app.ui.powerBar = { getValue: () => 50 };
        app.ui.getCircuitBounds = () => HeadlessCircuit.computeBounds(app.elmList);
        app.autoDCOnReset = false;
        app.hintType = -1;
        app.scopeManager.scopeCount = 0;
        app.scopeManager.scopes = [];
        (UIManager as any).theUI = app.ui;

        const hc = new HeadlessCircuit(app);
        hc.activate();
        const trimmed = text.trimStart();
        if (trimmed.startsWith("<")) {
            hc.sourceFormat = "xml";
            hc.timeStep = hc.loadXml(text);
        } else {
            hc.sourceFormat = "text";
            hc.timeStep = hc.loadText(text);
        }
        hc.sim.maxTimeStep = hc.timeStep;
        return hc;
    }

    private static computeBounds(elms: any[]): Rectangle {
        if (elms.length === 0) return new Rectangle(0, 0, 512, 512);
        let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
        for (const e of elms) {
            minX = Math.min(minX, e.x ?? 0, e.x2 ?? 0);
            minY = Math.min(minY, e.y ?? 0, e.y2 ?? 0);
            maxX = Math.max(maxX, e.x ?? 0, e.x2 ?? 0);
            maxY = Math.max(maxY, e.y ?? 0, e.y2 ?? 0);
        }
        return new Rectangle(minX - 64, minY - 64, Math.max(64, maxX - minX + 128), Math.max(64, maxY - minY + 128));
    }

    /** Rebind CircuitJS's module-level singletons to this circuit. */
    activate(): void {
        (CircuitElm as any).app = this.app;
        (CircuitElm as any).sim = this.sim;
        (CirSim as any).theApp = this.app;
        (SimulationManager as any).theSim = this.sim;
        (UIManager as any).theUI = this.app.ui;
    }

    private loadXml(text: string): number {
        const root = new DOMParser().parseFromString(text, "text/xml").documentElement as any;
        if (!root || root.tagName !== "cir")
            throw new Error("XML circuit must have a <cir> root element");
        const xml = new CircuitXMLDeserializer(this.app);
        xml.parseChildElement(root);
        const timeStep = xml.parseDoubleAttr("ts", 5e-6);
        const modelLoaders: Record<string, (x: CircuitXMLDeserializer) => unknown> = {
            dm: x => DiodeModel.undumpModelXml(x),
            tm: x => TransistorModel.undumpModelXml(x),
            mm: x => MosfetModel.undumpModelXml(x),
            rlm: x => RelayModel.undumpModelXml(x),
            clm: x => CustomLogicModel.undumpModelXml(x),
            ccm: x => SubcircuitModel.undumpModelXml(x),
        };
        for (const elem of [...root.children] as any[]) {
            const tag: string = elem.tagName;
            xml.parseChildElement(elem);
            if (modelLoaders[tag]) {
                modelLoaders[tag](xml);
                continue;
            }
            if (tag === "Scope" || tag === "o" || tag === "h" || tag === "adj") continue;
            const className = CirSim.xmlDumpTypeMap.get(tag);
            if (!className) {
                this.loadWarnings.push(`Unknown XML element <${tag}> skipped`);
                continue;
            }
            if (elem.getAttribute("x") == null) continue;
            try {
                const ce = CirSim.constructElement(className, 0, 0);
                (xml as any).currentElm = ce;
                ce.undumpXml(xml);
                ce.setPositionFromXml(elem);
                this.app.elmList.push(ce);
            } catch (e: any) {
                this.loadWarnings.push(`Failed loading <${tag}>: ${e?.message ?? e}`);
            }
        }
        return timeStep;
    }

    private loadText(text: string): number {
        let timeStep = 5e-6;
        let lineNo = 0;
        for (const line of text.split(/\r?\n/)) {
            lineNo++;
            if (!line.trim() || line.trimStart().startsWith("#")) continue;
            const st = new StringTokenizer(line, " +\t\n\r\f");
            const type = st.nextToken();
            if (type === "$") {
                st.nextToken();
                timeStep = parseFloat(st.nextToken());
                continue;
            }
            if (type === "!") { CustomLogicModel.undumpModel(st); continue; }
            if (type === "34") { DiodeModel.undumpModel(st); continue; }
            if (type === "32") { TransistorModel.undumpModel(st); continue; }
            if (type === "38") { MosfetModel.undumpModel(st); continue; }
            if (type === ".") { SubcircuitModel.undumpModel(st); continue; }
            if ("o h % ? B & 403".split(" ").includes(type)) continue;
            if (!(/^\d+$/.test(type) || type.length === 1)) {
                this.loadWarnings.push(`Line ${lineNo}: skipped non-element record "${type}"`);
                continue;
            }
            const tint = /^\d+$/.test(type) ? parseInt(type) : type.charCodeAt(0);
            const [x1, y1, x2, y2, f] = [0, 0, 0, 0, 0].map(() => parseInt(st.nextToken()));
            const ce = CirSim.createCe(tint, x1, y1, x2, y2, f, st);
            if (!ce) {
                this.loadWarnings.push(`Line ${lineNo}: unknown dump type "${type}"`);
                continue;
            }
            ce.setPoints();
            this.app.elmList.push(ce);
        }
        return timeStep;
    }

    /** Build node graph and stamp the MNA matrix. Throws if the circuit cannot be solved. */
    analyze(opts: { reset?: boolean; timeStep?: number } = {}): void {
        this.activate();
        this.app.stopMessage = null;
        if (opts.timeStep && opts.timeStep > 0) {
            this.timeStep = opts.timeStep;
            this.sim.maxTimeStep = this.timeStep;
        }
        if (opts.reset !== false) {
            for (const ce of this.app.elmList) ce.reset();
            this.sim.t = 0;
            this.sim.stepsSinceReset = 0;
        }
        this.app.ui.getCircuitBounds = () => HeadlessCircuit.computeBounds(this.app.elmList);
        this.sim.analyzeCircuit();
        this.sim.preStampAndStampCircuit();
        this.app.analyzeFlag = false;
        this.analyzed = true;
        if (this.app.stopMessage)
            throw new Error(`Simulation stopped during analysis: ${this.app.stopMessage}`);
    }

    /** All interactive controls with nearby labels so an AI can address them by name. */
    listControls(): Array<{ id: string; kind: string; name: string; state: string; x: number; y: number }> {
        this.activate();
        const result: Array<{ id: string; kind: string; name: string; state: string; x: number; y: number }> = [];
        if (!this.analyzed || !this.sim.nodeList || this.app.analyzeFlag) {
            try { this.analyze({ reset: false }); } catch { /* caller will surface sim errors */ }
        }
        const labels: any[] = this.app.elmList.filter((e: any) => e.getClassName() === "LabeledNodeElm");
        const nodeLabel = new Map<any, string>();
        for (const l of labels) {
            if (l.isInternal?.()) continue;
            const nd = l.getNode?.(0);
            if (nd && l.text && !nodeLabel.has(nd)) nodeLabel.set(nd, l.text);
        }
        const electricalLabel = (ce: any, preferPost: number): string | null => {
            if (ce.label && typeof ce.label === "string" && ce.label.trim()) return ce.label.trim();
            const nPosts = ce.getPostCount?.() ?? 0;
            const order = [preferPost, ...Array.from({ length: nPosts }, (_, i) => i).filter(i => i !== preferPost)];
            for (const i of order) {
                const nd = ce.getNode?.(i);
                const nm = nd ? nodeLabel.get(nd) : undefined;
                if (nm) return nm;
            }
            return null;
        };
        const nearestLabel = (x: number, y: number): string | null => {
            let best: string | null = null, bestD = 48;
            for (const l of labels) {
                const d = Math.hypot(l.x - x, l.y - y);
                if (d <= bestD) { bestD = d; best = l.text; }
            }
            return best;
        };
        const counts: Record<string, number> = {};
        this.app.elmList.forEach((ce: any, idx: number) => {
            const cls: string = ce.getClassName();
            let kind: string | null = null;
            let state = "";
            if (cls === "LogicInputElm") { kind = "logicInput"; state = ce.position === 0 ? "LOW (0V)" : `HIGH (${ce.hiV}V)`; }
            else if (cls === "SwitchElm" || cls === "PushSwitchElm") {
                kind = cls === "PushSwitchElm" || ce.momentary ? "pushSwitch" : "switch";
                state = ce.position === 0 ? "CLOSED" : "OPEN";
            } else if (cls === "PotElm") {
                kind = "pot";
                state = `R1=${(ce.maxResistance * ce.position).toFixed(1)}Ω R2=${(ce.maxResistance * (1 - ce.position)).toFixed(1)}Ω`;
            }
            if (!kind) return;
            const n = (counts[kind] = (counts[kind] ?? 0) + 1) - 1;
            const label = (kind === "pot" && ce.sliderText && ce.sliderText !== "Resistance")
                ? ce.sliderText
                : electricalLabel(ce, cls === "LogicInputElm" ? 0 : 1) ?? nearestLabel(ce.x, ce.y) ?? nearestLabel(ce.x2, ce.y2);
            const name = label ? `${label}` : `${kind}:${n}`;
            result.push({ id: `${kind}:${n}`, kind, name, state, x: ce.x, y: ce.y });
            (ce as any).__mcpControlName = name;
            (ce as any).__mcpIndex = idx;
        });
        return result;
    }

    listLabels(): string[] {
        const out = new Set<string>();
        for (const ce of this.app.elmList)
            if (ce.getClassName() === "LabeledNodeElm" && !ce.isInternal?.() && ce.text)
                out.add(ce.text);
        return [...out];
    }

    private findControl(target: string): any {
        if (typeof target !== "string" || !target.trim()) throw new Error("Control target must be a non-empty string");
        this.listControls();
        const elms = this.app.elmList;
        const byName = elms.find((e: any) => e.__mcpControlName === target || e.__mcpControlId === target);
        if (byName) return byName;
        const m = target.match(/^(logicInput|pushSwitch|switch|pot):(\d+)$/);
        if (m) {
            let n = 0;
            for (const e of elms) {
                const cls = e.getClassName();
                const k = cls === "LogicInputElm" ? "logicInput"
                    : cls === "PushSwitchElm" || (cls === "SwitchElm" && e.momentary) ? "pushSwitch"
                    : cls === "SwitchElm" ? "switch"
                    : cls === "PotElm" ? "pot" : null;
                if (k === m[1] && n++ === parseInt(m[2])) return e;
            }
        }
        const idx = target.match(/^index:(\d+)$/);
        if (idx) return elms[parseInt(idx[1])];
        throw new Error(`Control "${target}" not found. Available: ${this.listControls().map(c => c.name).join(", ")}`);
    }

    setInput(target: string, value: boolean | number): void {
        this.activate();
        const ce = this.findControl(target);
        if (ce.getClassName() !== "LogicInputElm")
            throw new Error(`"${target}" is not a LogicInputElm`);
        const pos = typeof value === "number" ? value : (value ? 1 : 0);
        if (ce.position !== pos) {
            ce.position = pos;
            this.app.analyzeFlag = true;
        }
    }

    setSwitch(target: string, closed: boolean): void {
        this.activate();
        const ce = this.findControl(target);
        const pos = closed ? 0 : 1;
        if (ce.position !== pos) {
            ce.position = pos;
            this.app.analyzeFlag = true;
        }
    }

    /** Set a PotElm slider position in [0, 1] (R1 = maxR * position between post 0 and wiper post 2). */
    setPot(target: string, position01: number): void {
        this.activate();
        if (!Number.isFinite(position01) || position01 < 0 || position01 > 1)
            throw new Error("Pot position must be a number in [0, 1]");
        const ce = this.findControl(target);
        if (ce.getClassName() !== "PotElm") throw new Error(`"${target}" is not a PotElm`);
        // PotElm.setPoints() re-derives position from slider detents k in [0..100]: position = 0.005 + 0.0099*k
        const k = Math.max(0, Math.min(100, Math.round((position01 - 0.005) / 0.0099)));
        const snapped = +(0.005 + 0.0099 * k).toFixed(5);
        ce.slider?.setValue?.(k);
        ce.position = snapped;
        ce.setPoints?.();
        ce.position = snapped;
        this.app.analyzeFlag = true;
    }

    readProbe(probe: string): number {
        const elms = this.app.elmList;
        if (probe.startsWith("node:")) {
            const n = this.sim.nodeList[parseInt(probe.slice(5))];
            return n ? n.v : NaN;
        }
        if (probe.startsWith("pot:")) {
            const ce = this.findControl(probe.slice(4));
            return ce.maxResistance * ce.position;
        }
        if (probe.startsWith("led:")) {
            const name = probe.slice(4);
            const leds = elms.filter((e: any) => e.getClassName() === "LEDElm");
            if (/^\d+$/.test(name)) return (leds[parseInt(name)]?.getCurrent?.() ?? 0) * 1000; // mA
            const ctrl = leds.find((e: any) => e.__mcpControlName === name);
            return (ctrl?.getCurrent?.() ?? 0) * 1000;
        }
        const label = probe.startsWith("label:") ? probe.slice(6) : probe;
        for (const ce of elms) {
            if (ce.getClassName() === "LabeledNodeElm" && ce.text === label) {
                const node = ce.getNode(0);
                return node ? node.v : NaN;
            }
        }
        // Fall back to a control's output post voltage (e.g. logic input name)
        try {
            const ctrl = this.findControl(label);
            const nd = ctrl.getNode?.(0);
            if (nd) return nd.v;
        } catch { /* not a control */ }
        throw new Error(`Probe "${probe}" not found. Labeled nodes: ${this.listLabels().join(", ") || "(none)"}`);
    }

    /** Deterministic transient simulation landing exactly on action and sample times. */
    simulate(opts: SimulateOptions = {}): {
        timeStep: number;
        startTime: number;
        endTime: number;
        steps: number;
        probes: string[];
        samples: SampleRow[];
        diagnostics: ReturnType<HeadlessCircuit["diagnostics"]>;
    } {
        this.activate();
        const needAnalyze = !this.analyzed || opts.reset !== false || !!opts.timeStep || !!this.app.analyzeFlag;
        if (needAnalyze) this.analyze({ reset: opts.reset !== false, timeStep: opts.timeStep });

        const startTime = this.sim.t;
        const duration = opts.duration ?? Math.max(2000 * this.sim.maxTimeStep, 1e-3);
        const endTime = startTime + duration;
        const sampleCount = Math.min(Math.max(opts.samples ?? 20, 1), 500);
        const probes = opts.probes?.length ? opts.probes : this.listLabels();

        const events: Array<{ t: number; kind: "sample" | "action" | "pulseEnd"; action?: SimAction; sampleIdx?: number }> = [];
        for (let s = 0; s < sampleCount; s++) {
            const t = sampleCount === 1 ? endTime : startTime + (duration * (s + 1)) / sampleCount;
            events.push({ t, kind: "sample", sampleIdx: s });
        }
        for (const a of opts.actions ?? []) {
            if (a.at < startTime - 1e-12 || a.at > endTime + 1e-12)
                throw new Error(`Action at t=${a.at}s is outside [${startTime}, ${endTime}]`);
            events.push({ t: Math.max(startTime, a.at), kind: "action", action: a });
            if (a.type === "pulse") {
                const hold = typeof a.value === "number" && a.value > 0 ? a.value : Math.min(duration / 10, 5e-3);
                const tEnd = Math.min(endTime, a.at + hold);
                events.push({ t: tEnd, kind: "pulseEnd", action: a });
            }
        }
        // Actions before samples at identical timestamps so samples see the settled action.
        const rank = (k: string) => (k === "action" ? 0 : k === "pulseEnd" ? 1 : 2);
        events.sort((a, b) => (Math.abs(a.t - b.t) > 1e-15 ? a.t - b.t : rank(a.kind) - rank(b.kind)));

        const rows: SampleRow[] = [];
        const pendingSamples = new Map<number, number>();
        const applyAction = (a: SimAction, release: boolean) => {
            if (a.type === "setInput") this.setInput(a.target, a.value ?? true);
            else if (a.type === "setSwitch") this.setSwitch(a.target, Boolean(a.value));
            else if (a.type === "toggleSwitch") {
                const ce = this.findControl(a.target);
                this.setSwitch(a.target, ce.position !== 0);
            } else if (a.type === "pulse") {
                this.setSwitch(a.target, release ? false : true);
            }
        };

        let ei = 0;
        let targetStop = events.length ? Math.min(endTime, events[0].t) : endTime;
        const prevHooks = (SimulationManager as any).testHooks;
        const stepsAtStart = this.sim.stepsSinceReset;
        let guard = 0;
        (SimulationManager as any).testHooks = {
            fixedStepsPerFrame: () => 1_000_000,
            batchesPerFrame: () => 1,
            clampTimeStep: (t: number, ts: number) => {
                const rem = targetStop - t;
                return rem > 1e-15 && rem < ts ? rem : ts;
            },
            checkTime: () => this.sim.t >= targetStop - 1e-15 || ++guard > 2_000_000,
            recordSwitchToggle: () => {},
        };
        try {
            this.sim.lastIterTime = 1; // non-zero so runCircuit runs immediately
            while (true) {
                if (this.sim.t < targetStop - 1e-15) {
                    this.sim.runCircuit(ei === 0 && needAnalyze);
                }
                if (this.app.stopMessage)
                    throw new Error(`Simulation stopped at t=${this.sim.t.toExponential(4)}s: ${this.app.stopMessage}`);
                // 1) Apply all actions scheduled at targetStop FIRST (so samples see settled actions)
                let acted = false;
                while (ei < events.length && Math.abs(events[ei].t - targetStop) <= 1e-12 && events[ei].kind !== "sample") {
                    const ev = events[ei++];
                    applyAction(ev.action!, ev.kind === "pulseEnd");
                    acted = true;
                }
                if (acted && this.app.analyzeFlag) this.analyze({ reset: false });
                // 2) Record all samples scheduled at targetStop
                while (ei < events.length && Math.abs(events[ei].t - targetStop) <= 1e-12 && events[ei].kind === "sample") {
                    const ev = events[ei++];
                    const values: Record<string, number> = {};
                    for (const p of probes) {
                        const v = this.readProbe(p);
                        values[p] = Number.isFinite(v) ? Number(v.toPrecision(7)) : v;
                    }
                    rows.push({ t: Number(this.sim.t.toPrecision(10)), values });
                }
                if (guard > 2_000_000)
                    throw new Error("Simulation exceeded 2,000,000 steps; try a larger timeStep or shorter duration.");
                if (this.sim.t >= endTime - 1e-15 && ei >= events.length) break;
                targetStop = ei < events.length ? Math.min(endTime, events[ei].t) : endTime;
            }
        } finally {
            (SimulationManager as any).testHooks = prevHooks;
        }
        return {
            timeStep: this.sim.maxTimeStep,
            startTime,
            endTime: this.sim.t,
            steps: this.sim.stepsSinceReset - stepsAtStart,
            probes,
            samples: rows,
            diagnostics: this.diagnostics(),
        };
    }

    diagnostics() {
        const bad: string[] = [];
        for (const pt of this.app.badConnectionList ?? [])
            bad.push(`Terminal at (${pt.x},${pt.y}) is unconnected while touching another element's body`);
        // postDrawList holds every post whose degree !== 2; intersect with exact degree-1 posts
        const degree = new Map<string, { x: number; y: number; n: number; owner: string }>();
        for (const ce of this.app.elmList) {
            const nPosts = ce.getPostCount?.() ?? 0;
            for (let i = 0; i < nPosts; i++) {
                const pt = ce.getPost(i);
                const key = `${pt.x},${pt.y}`;
                const d = degree.get(key);
                if (d) d.n++;
                else degree.set(key, { x: pt.x, y: pt.y, n: 1, owner: `${ce.getClassName?.() ?? "?"}#pin${i}` });
            }
        }
        const openPins: Array<{ x: number; y: number; owner: string }> = [];
        for (const d of degree.values()) if (d.n === 1) openPins.push({ x: d.x, y: d.y, owner: d.owner });
        const hasGround = this.app.elmList.some((e: any) => e.getClassName?.() === "GroundElm");
        return {
            ok: !this.app.stopMessage,
            stopMessage: this.app.stopMessage ?? null,
            elementCount: this.app.elmList.length,
            nodeCount: this.sim.nodeList?.length ?? 0,
            matrixSize: this.sim.matrices?.map((m: any) => m.size) ?? [],
            hasGround,
            openPinCount: openPins.length,
            openPins: openPins.slice(0, 50),
            badConnections: bad,
            loadWarnings: [...this.loadWarnings],
            simTime: this.sim.t,
        };
    }

    toXml(): string {
        this.activate();
        ModelRegistry.clearAllDumpedFlags();
        // makeHeadlessApp() stubs getIterCount()=1e4 for fast batch runs; never export that as
        // browser speed (ic=10000 pins the browser speed bar at max) or minTimeStep=0.
        const prevGetIter = this.app.getIterCount;
        this.app.getIterCount = () => 0.1 * Math.exp((this.speedBar - 61) / 24);
        if (!(this.sim.minTimeStep > 0)) this.sim.minTimeStep = 50e-12;
        try {
            const ser = new CircuitXMLSerializer(this.app);
            ser.saveState = false;
            return ser.dumpCircuit();
        } finally {
            this.app.getIterCount = prevGetIter;
        }
    }
}

/**
 * Strictly validate embedded <ccm> composite-chip models against the real engine registry.
 * CompositeElm.loadCompositeXml() SILENTLY DROPS unknown tags and display-only elements
 * (e.g. "AnalogSwitch" instead of "as", or LabeledNodeElm which does NOT connect inside <ccm>),
 * so we reject them up front with actionable errors instead of producing floating subcircuits.
 */
export async function validateCompositeModelsXml(modelsXml: string): Promise<void> {
    if (!modelsXml || !modelsXml.includes("<ccm")) return;
    await ensureRegistered();
    ModelRegistry.clearAllLocal();
    const app = makeHeadlessApp();
    (CircuitElm as any).app = app;
    (CircuitElm as any).sim = app.sim;
    (CirSim as any).theApp = app;
    (SimulationManager as any).theSim = app.sim;
    (UIManager as any).theUI = app.ui;

    const root = new DOMParser().parseFromString(`<models>\n${modelsXml}\n</models>`, "text/xml").documentElement as any;
    if (!root || root.tagName !== "models") throw new Error("customChipModels: invalid XML fragment");
    const seenNames = new Set<string>();
    const skippedClasses = new Set(["WireElm", "RoutedWireElm", "LabeledNodeElm", "ScopeElm", "GraphicElm"]);

    for (const ccm of [...root.children] as any[]) {
        if (ccm.tagName !== "ccm") continue;
        const name = ccm.getAttribute("nm") ?? "(unnamed)";
        if (seenNames.has(name)) throw new Error(`<ccm nm="${name}">: duplicate model name`);
        seenNames.add(name);
        const sx = parseInt(ccm.getAttribute("sx") ?? "2", 10);
        const sy = parseInt(ccm.getAttribute("sy") ?? "2", 10);

        const exts = [...ccm.children].filter((e: any) => e.tagName === "ext");
        const children = [...ccm.children].filter((e: any) => e.tagName !== "ext");
        const usedNodes = new Set<number>();
        const pinCounts: { tag: string; nn: string; posts: number }[] = [];

        for (const ch of children) {
            const tag: string = ch.tagName;
            if (tag === "ccm" || tag === "clm" || tag === "elm") continue;
            const className = CirSim.xmlDumpTypeMap.get(tag);
            if (!className)
                throw new Error(`<ccm nm="${name}">: unknown element tag <${tag}> (CompositeElm silently ignores unknown XML dump tags; e.g. AnalogSwitchElm is "as", not "AnalogSwitch")`);
            if (skippedClasses.has(className) || (className === "GroundElm" && ch.getAttribute("x") != null)) {
                // Visual-only children (wires, pin terminals, ground symbols): skipped by MNA
                // (which uses nn), rendered by SubcircuitElm.buildDisplayElmList().
                const xv = (ch.getAttribute("x") ?? "").trim().split(/\s+/).map(Number);
                if (xv.length !== 4 || xv.some((v: number) => !Number.isInteger(v)))
                    throw new Error(`<ccm nm="${name}">: visual <${tag}> requires integer x="x1 y1 x2 y2"`);
                if (className === "ScopeElm" || className === "GraphicElm")
                    throw new Error(`<ccm nm="${name}">: <${tag}> is not allowed inside generated <ccm>`);
                if (ch.getAttribute("nn") != null)
                    throw new Error(`<ccm nm="${name}">: visual <${tag}> must not carry nn (connectivity comes from real components)`);
                if (className === "LabeledNodeElm" && !(ch.getAttribute("te") ?? "").trim())
                    throw new Error(`<ccm nm="${name}">: <ln> visual child requires non-empty te`);
                if (className === "WireElm" && xv[0] !== xv[2] && xv[1] !== xv[3])
                    throw new Error(`<ccm nm="${name}">: <w> must be horizontal or vertical, got x="${xv.join(" ")}"`);
                continue;
            }
            const ce: any = CirSim.constructElement(className, 0, 0);
            if (!ce) throw new Error(`<ccm nm="${name}">: cannot construct ${className} for <${tag}>`);
            if (!ch.getAttribute("x")) ch.setAttribute("x", "0 0 64 0");
            const xml = new CircuitXMLDeserializer(app);
            xml.parseChildElement(ch);
            (xml as any).currentElm = ce;
            ce.undumpXml(xml);
            const nn = (ch.getAttribute("nn") ?? "").trim();
            const toks = nn ? nn.split(/\s+/).map((t: string) => parseInt(t, 10)) : [];
            if (toks.some((n: number) => !Number.isInteger(n) || n < 0))
                throw new Error(`<ccm nm="${name}">: <${tag}> has invalid nn="${nn}" (must be non-negative integers)`);
            if (toks.length !== ce.getPostCount())
                throw new Error(`<ccm nm="${name}">: <${tag}> (${className}) expects ${ce.getPostCount()} nodes in nn, got ${toks.length} ("${nn}")`);
            for (const n of toks) usedNodes.add(n);
            pinCounts.push({ tag, nn, posts: toks.length });
        }

        const extIds = new Set<number>();
        const sidePos = new Set<string>();
        let needX = sx, needY = sy;
        for (const e of exts) {
            const nm = e.getAttribute("nm");
            const nd = parseInt(e.getAttribute("nd") ?? "", 10);
            const ps = parseInt(e.getAttribute("ps") ?? "", 10);
            const sd = parseInt(e.getAttribute("sd") ?? "", 10);
            if (!Number.isInteger(nd) || !Number.isInteger(ps) || ps < 0 || !(sd >= 0 && sd <= 3))
                throw new Error(`<ccm nm="${name}">: <ext nm="${nm}"> has invalid nd/ps/sd`);
            if (extIds.has(nd))
                throw new Error(`<ccm nm="${name}">: duplicate external node nd=${nd} on pin "${nm}" (CompositeElm requires unique <ext nd>)`);
            extIds.add(nd);
            const sp = `${sd}:${ps}`;
            if (sidePos.has(sp))
                throw new Error(`<ccm nm="${name}">: two external pins overlap at side=${sd} pos=${ps} (pin "${nm}")`);
            sidePos.add(sp);
            if (!usedNodes.has(nd))
                throw new Error(`<ccm nm="${name}">: external pin "${nm}" (nd=${nd}) is never referenced by any child nn (causes "missing external node" / null compNodeList)`);
            if (sd === 0 || sd === 1) needX = Math.max(needX, ps + 1);
            else needY = Math.max(needY, ps + 1);
        }
        if (needX > sx || needY > sy)
            throw new Error(`<ccm nm="${name}">: declared sx=${sx} sy=${sy} too small for pin positions (need sx>=${needX}, sy>=${needY})`);
    }
}
