import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildTttHardwareTables } from "../src/ttt";
import { exportTttDocs } from "../src/ttt-docs";

test("TTT hardware tables: exact physical inventory & every DIP pin resolves to a real net", async () => {
    const t = await buildTttHardwareTables();
    assert.equal(t.totals.dipIcs, 84);
    assert.equal(t.totals.tl074, 13);
    assert.equal(t.totals.lm339, 3);
    assert.equal(t.totals.logicDips, 68);
    assert.equal(t.totals.trimpots, 545);
    assert.equal(t.totals.diodes1N4148, 30);
    assert.equal(t.totals.diodesBAT85, 45);
    assert.equal(t.totals.resistors, 149);
    assert.equal(t.totals.leds, 20);

    const refs = new Set<string>();
    for (const ch of t.chips) {
        assert.ok(!refs.has(ch.ref), `duplicate chip ref ${ch.ref}`);
        refs.add(ch.ref);
        for (let pin = 1; pin <= 14; pin++) {
            const net = ch.pinout[pin];
            assert.equal(typeof net, "string", `${ch.ref} pin ${pin} missing`);
            assert.ok(net.length > 0 && !/undefined|NaN/.test(net), `${ch.ref} pin ${pin} bad net "${net}"`);
        }
        if (ch.part.startsWith("74HC")) {
            assert.equal(ch.pinout[7], "GND", `${ch.ref} pin 7 must be GND`);
            assert.equal(ch.pinout[14], "+5V", `${ch.ref} pin 14 must be +5V`);
        } else if (ch.part === "TL074CN") {
            assert.equal(ch.pinout[4], "+12V");
            assert.equal(ch.pinout[11], "-12V");
        } else if (ch.part === "LM339N") {
            assert.equal(ch.pinout[3], "+12V");
            assert.equal(ch.pinout[12], "-12V");
        }
    }
    for (const p of t.pots) {
        assert.ok(Number.isInteger(p.summerInputPin) && p.summerInputPin! >= 1 && p.summerInputPin! <= 14, `${p.id} bad summerInputPin`);
        assert.ok(p.ohms > 0 && Number.isFinite(p.ohms));
    }
    assert.equal(t.balanceResistors.length, 29);
});

test("TTT docs export: writes all 11 artifacts with clean Markdown & CSV", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ttt-docs-"));
    try {
        const r = await exportTttDocs(dir);
        assert.equal(r.files.length, 11);
        assert.equal(r.weightsAuditPassed, true);
        assert.equal(r.playableRoutingVerified, true);
        assert.equal(r.coreRoutingVerified, true);
        const potCsv = readFileSync(join(dir, "trimpots.csv"), "utf8").trim().split("\n");
        assert.equal(potCsv.length, 546); // header + 545
        const dipMd = readFileSync(join(dir, "dip-pinout.md"), "utf8");
        const esMd = readFileSync(join(dir, "guia-construccion.es.md"), "utf8");
        const enMd = readFileSync(join(dir, "build-guide.en.md"), "utf8");
        for (const md of [dipMd, esMd, enMd]) {
            assert.ok(!md.includes("undefined") && !md.includes("NaN") && !md.includes("\\`"));
        }
        assert.match(esMd, /Prueba de aceptación completa/);
        assert.match(enMd, /Power-on acceptance test/);
        const hcXml = readFileSync(join(dir, "ttt-playable.cir.xml"), "utf8");
        assert.ok(hcXml.startsWith("<cir") && hcXml.includes("TTT_Priority9"));
    } finally {
        rmSync(dir, { recursive: true, force: true });
    }
});
