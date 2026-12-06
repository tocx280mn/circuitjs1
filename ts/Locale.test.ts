import { describe, it, expect, afterEach } from "vitest";
import { Locale } from "./Locale";

describe("Locale.processLocale / LS", () => {
    const savedMap = Locale.localizationMap;

    afterEach(() => {
        Locale.localizationMap = savedMap;
    });

    it("never leaks the trailing '~' disambiguator from catalog values into UI text", () => {
        Locale.localizationMap = Locale.processLocale([
            '"Full Adder~"="Sumador total~"',
            '"Half Adder~"="Semisumador~"',
            '"Schmitt Trigger~"="Disparador Schmitt"',
        ].join("\n"));
        expect(Locale.LS("Full Adder~")).toBe("Sumador total");
        expect(Locale.LS("Half Adder~")).toBe("Semisumador");
        expect(Locale.LS("Schmitt Trigger~")).toBe("Disparador Schmitt");
    });

    it("falls back from a '~'-suffixed key to the plain key", () => {
        Locale.localizationMap = Locale.processLocale('"Resistor"="Resistencia"\n');
        expect(Locale.LS("Resistor~")).toBe("Resistencia");
        expect(Locale.LS("Unknown~")).toBe("Unknown");
    });

    it("does not strip '~' inside a key or from plain keys", () => {
        Locale.localizationMap = Locale.processLocale('"a~b"="x~"\n');
        expect(Locale.LS("a~b")).toBe("x~");
    });

    it("ignores malformed lines without throwing", () => {
        Locale.localizationMap = Locale.processLocale([
            "",
            "not a quoted line",
            '"broken"="missing end quote',
            '"Valid"="Válido"',
        ].join("\n"));
        expect(Locale.LS("Valid")).toBe("Válido");
        expect(Locale.LS("broken")).toBe("broken");
    });

    it("converts unicode escapes", () => {
        Locale.localizationMap = Locale.processLocale('"Ohm"="\\u03a9"\n');
        expect(Locale.LS("Ohm")).toBe("Ω");
    });
});
