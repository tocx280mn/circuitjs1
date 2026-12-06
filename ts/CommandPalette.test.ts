import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { CommandPaletteRegistry, PaletteCommand } from "./CommandPaletteRegistry";
import { Locale } from "./Locale";

function checkItem() {
    let state = false;
    return {
        getState: () => state,
        setState: (v: boolean) => { state = v; },
        toggle: () => { state = !state; },
    };
}

// Minimal stand-in for CirSim/UIManager/Menus so buildStatic() runs for real.
function makeFakeApp(parts: Array<[string, string, string, string]>) {
    const elementLabels = new Map<string, string>();
    const elementCategories = new Map<string, string>();
    const mainMenuItems = parts.map(([cls, enLabel, , localizedLabel]) => {
        elementLabels.set(cls, enLabel);
        return {
            getLabel: () => Locale.LS(enLabel) || localizedLabel,
            getShortcut: () => null as string | null,
        };
    });
    for (const [cls, , category] of parts)
        elementCategories.set(cls, category);
    const menus: Record<string, unknown> = {
        elementLabels,
        elementCategories,
        ctrlMetaKey: "Ctrl-",
    };
    for (const name of [
        "dotsCheckItem", "voltsCheckItem", "powerCheckItem", "showValuesCheckItem",
        "smallGridCheckItem", "toolbarCheckItem", "crossHairCheckItem",
        "euroResistorCheckItem", "showOhmCheckItem", "euroGatesCheckItem",
        "printableCheckItem", "conventionCheckItem", "noEditCheckItem",
        "mouseWheelEditCheckItem",
    ])
        menus[name] = checkItem();
    return {
        ui: {
            mainMenuItems,
            mainMenuItemNames: parts.map(p => p[0]),
            setGrid: vi.fn(),
            setToolbar: vi.fn(),
        },
        menus,
        repaint: vi.fn(),
        setPowerBarEnable: vi.fn(),
        setOptionInStorage: vi.fn(),
    } as any;
}

const PARTS: Array<[string, string, string, string]> = [
    ["RelayElm", "Add Relay", "Passive Components", "Relé"],
    ["PotElm", "Add Potentiometer", "Passive Components", "Resistencia variable"],
    ["ResistorElm", "Add Resistor", "Passive Components", "Resistencia"],
];

describe("CommandPaletteRegistry localization and search", () => {
    const savedMap = Locale.localizationMap;
    const savedWindow = (globalThis as any).window;

    beforeEach(() => {
        (globalThis as any).window = {};
        Locale.localizationMap = new Map([
            ["Add Relay", "Relé"],
            ["Add Potentiometer", "Resistencia variable"],
            ["Add Resistor", "Resistencia"],
            ["Passive Components", "Componentes pasivos"],
            ["Undo", "Deshacer"],
            ["Edit", "Editar"],
            ["Scopes", "Osciloscopios"],
            ["Mode", "Modo"],
            ["search:PotElm", "potenciometro"],
        ]);
        CommandPaletteRegistry.buildStatic(makeFakeApp(PARTS));
    });

    afterEach(() => {
        Locale.localizationMap = savedMap;
        if (savedWindow === undefined)
            delete (globalThis as any).window;
        else
            (globalThis as any).window = savedWindow;
        CommandPaletteRegistry.clear();
    });

    it("stores English source labels for catalog-backed elements so Locale.LS() renders them", () => {
        const relay = CommandPaletteRegistry.get("main:RelayElm")!;
        expect(relay.label).toBe("Add Relay");
        expect(Locale.LS(relay.label)).toBe("Relé");
        expect(Locale.LS(relay.hint!)).toBe("Componentes pasivos");
    });

    it("finds static palette commands by their localized label", () => {
        const ids = CommandPaletteRegistry.search("deshacer", 10).map(c => c.id);
        expect(ids).toContain("edit:undo");
    });

    it("finds static palette commands by their localized category", () => {
        const ids = CommandPaletteRegistry.search("osciloscopios", 50).map(c => c.id);
        expect(ids).toContain("scopes:stackAll");
        expect(ids).toContain("scopes:combineAll");
    });

    it("still finds static commands by their English label", () => {
        const ids = CommandPaletteRegistry.search("undo", 10).map(c => c.id);
        expect(ids).toContain("edit:undo");
    });

    it("matches unaccented queries against accented labels in both palette and component search", () => {
        expect(CommandPaletteRegistry.search("rele", 10).map(c => c.id)).toContain("main:RelayElm");
        expect(CommandPaletteRegistry.searchComponents("rele", 10).map(c => c.id)).toEqual(["main:RelayElm"]);
    });

    it("matches accented queries against unaccented search terms", () => {
        expect(CommandPaletteRegistry.searchComponents("potenciómetro", 10).map(c => c.id)).toEqual(["main:PotElm"]);
        expect(CommandPaletteRegistry.searchComponents("potenciometro", 10).map(c => c.id)).toEqual(["main:PotElm"]);
    });

    it("keeps Mode commands ranked ahead of non-component actions even when localized", () => {
        const results = CommandPaletteRegistry.search("resistencia", 10);
        const firstNonMode = results.findIndex(c => c.category !== "Mode");
        const lastMode = results.map(c => c.category === "Mode").lastIndexOf(true);
        if (firstNonMode !== -1 && lastMode !== -1)
            expect(lastMode).toBeLessThan(firstNonMode);
    });

    it("foldSearchText preserves length so highlight indices stay aligned", () => {
        for (const s of ["Añadir Relé", "Línea de transmisión", "Potenciómetro", "Óhmetro", "ñandú"]) {
            expect(CommandPaletteRegistry.foldSearchText(s)).toHaveLength(s.length);
        }
    });

    it("highlights accented matches from an unaccented query while preserving original characters", () => {
        expect(CommandPaletteRegistry.highlightMatch("Añadir Relé", "rele")).toBe("Añadir <b>Relé</b>");
        expect(CommandPaletteRegistry.highlightMatch("Línea de transmisión", "linea")).toBe("<b>Línea</b> de transmisión");
    });

    it("highlights fuzzy matches using folded characters", () => {
        expect(CommandPaletteRegistry.highlightMatch("Relé", "rl")).toBe("<b>R</b>e<b>l</b>é");
    });

    it("escapes HTML in labels during highlighting", () => {
        expect(CommandPaletteRegistry.highlightMatch("<b>A&B</b>", "a&b")).toBe("&lt;b&gt;<b>A&amp;B</b>&lt;/b&gt;");
        expect(CommandPaletteRegistry.highlightMatch("<img src=x>", "   ")).toBe("&lt;img src=x&gt;");
    });

    it("searchText includes both English and localized label, category and hint", () => {
        const cmd = new PaletteCommand({
            id: "x", label: "Undo", category: "Edit", keywords: "ctrl-z", hint: "Passive Components",
        });
        const text = cmd.searchText();
        expect(text).toContain("undo");
        expect(text).toContain("deshacer");
        expect(text).toContain("editar");
        expect(text).toContain("componentes pasivos");
    });
});
