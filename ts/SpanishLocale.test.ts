/// <reference types="node" />
import { describe, it, expect, afterEach } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Project, SyntaxKind, Node } from "ts-morph";
import { Locale } from "./Locale";
import { CommandPaletteRegistry, PaletteCommand } from "./CommandPaletteRegistry";

// Keeps the Spanish catalog complete and clean as the TypeScript UI evolves:
//  - every line parses (no unclosed quotes swallowing entries),
//  - no duplicate keys or leftover translation-tool markers ("!!", trailing "~" values),
//  - every literal UI string passed to LS()/EditInfo/menu helpers has a Spanish entry,
//  - every "search:<ElmClass>" synonym actually finds that element in component search.

const here = path.dirname(fileURLToPath(import.meta.url));
const catalogPath = path.join(here, "public", "locale", "locale_es.txt");
const rawLines = fs.readFileSync(catalogPath, "utf8").split(/\r?\n/).filter(l => l.trim().length > 0);

function parseLines(lines: string[]): { map: Map<string, string>; malformed: string[]; duplicates: string[] } {
    const map = new Map<string, string>();
    const malformed: string[] = [];
    const duplicates: string[] = [];
    for (const line of lines) {
        const m = line.match(/^"((?:[^"\\]|\\.)*)"="(.*)"$/);
        if (m == null) {
            malformed.push(line);
            continue;
        }
        if (map.has(m[1]))
            duplicates.push(m[1]);
        map.set(m[1], m[2]);
    }
    return { map, malformed, duplicates };
}

function uiStrings(): Set<string> {
    const project = new Project({ tsConfigFilePath: path.join(here, "tsconfig.json") });
    const keys = new Set<string>();
    const localizingCalls: Record<string, number[]> = {
        LS: [0],
        iconHtml: [1],
        shortcutHtml: [1],
        addCheckItem: [1],
        getClassCheckItem: [0],
    };
    for (const sf of project.getSourceFiles()) {
        const p = sf.getFilePath();
        if (p.endsWith(".test.ts") || p.includes("/ui-tests/") || p.includes("/scripts/"))
            continue;
        for (const call of sf.getDescendantsOfKind(SyntaxKind.CallExpression)) {
            const name = call.getExpression().getText().split(".").pop()!;
            if (name === "makeClassCheckItems") {
                const arr = call.getArguments()[1];
                if (arr != null && Node.isArrayLiteralExpression(arr)) {
                    arr.getElements().forEach((el, i) => {
                        if (i % 2 === 0 && Node.isStringLiteral(el))
                            keys.add(el.getLiteralValue());
                    });
                }
                continue;
            }
            if (!Object.hasOwn(localizingCalls, name))
                continue;
            for (const idx of localizingCalls[name]) {
                const arg = call.getArguments()[idx];
                if (arg != null && Node.isStringLiteral(arg))
                    keys.add(arg.getLiteralValue());
            }
        }
        for (const ne of sf.getDescendantsOfKind(SyntaxKind.NewExpression)) {
            if (ne.getExpression().getText() === "EditInfo") {
                const arg = ne.getArguments()[0];
                if (arg != null && Node.isStringLiteral(arg))
                    keys.add(arg.getLiteralValue());
            }
        }
    }
    return keys;
}

describe("Spanish locale catalog (locale_es.txt)", () => {
    const { map, malformed, duplicates } = parseLines(rawLines);
    const savedMap = Locale.localizationMap;

    afterEach(() => {
        Locale.localizationMap = savedMap;
        CommandPaletteRegistry.clear();
    });

    it("has no malformed lines or duplicate keys", () => {
        expect(malformed).toEqual([]);
        expect(duplicates).toEqual([]);
    });

    it("has no leftover translation-tool markers in values", () => {
        const markers: string[] = [];
        for (const [k, v] of map) {
            if (v.endsWith("!!"))
                markers.push(`${k} -> ${v}`);
            if (k.endsWith("~") && v.endsWith("~"))
                markers.push(`${k} -> ${v}`);
        }
        expect(markers).toEqual([]);
    });

    it("does not swap SPST and SPDT analog switch labels", () => {
        expect(map.get("Add Analog Switch (SPST)")).toContain("1 posición");
        expect(map.get("Add Analog Switch (SPDT)")).toContain("2 posiciones");
        expect(map.get("Early Effect")).toBe("Efecto Early");
    });

    it("translates every literal UI string in the TypeScript sources", () => {
    const keys = uiStrings();
    const missing = [...keys].filter(k => k.length > 0 && !map.has(k) && !map.has(k.replace(/~$/, "")));
    expect(missing.sort()).toEqual([]);
    });

    it("resolves every Spanish search: synonym to its element via searchComponents()", () => {
        const base = parseLines(
            fs.readFileSync(path.join(here, "public", "locale", "locale_en.txt"), "utf8").split(/\r?\n/)
        ).map;
        Locale.localizationMap = new Map([...base, ...map]);

        const project = new Project();
        const menus = project.addSourceFileAtPath(path.join(here, "Menus.ts"));
        const labels = new Map<string, string>();
        for (const call of menus.getDescendantsOfKind(SyntaxKind.CallExpression)) {
            if (!call.getExpression().getText().endsWith("makeClassCheckItems"))
                continue;
            const arr = call.getArguments()[1];
            if (arr == null || !Node.isArrayLiteralExpression(arr))
                continue;
            const items = arr.getElements();
            for (let i = 0; i + 1 < items.length; i += 2) {
                const label = items[i].getText().replace(/^["']|["']$/g, "");
                const cls = items[i + 1].getText().replace(/^["']|["']$/g, "").split(":")[0];
                if (!labels.has(cls))
                    labels.set(cls, label);
            }
        }

        for (const [cls, englishLabel] of labels) {
            const localizedLabel = Locale.LS(englishLabel);
            const extra = Locale.lookup("search:" + cls);
            CommandPaletteRegistry.componentCommands.push(new PaletteCommand({
                id: "main:" + cls,
                label: englishLabel,
                category: "Mode",
                keywords: `${cls} ${extra ?? ""} ${englishLabel} ${localizedLabel}`,
                menu: "main",
                item: cls,
            }));
        }

        for (const [key, terms] of map) {
            if (!key.startsWith("search:"))
                continue;
            const cls = key.substring("search:".length);
            for (const term of terms.split(/\s+/).filter(Boolean)) {
                const hits = CommandPaletteRegistry.searchComponents(term, 50).map(c => c.item);
                expect(hits, `"${term}" should find ${cls}`).toContain(cls);
            }
        }
    });
});
