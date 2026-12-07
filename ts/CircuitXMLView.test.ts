import { describe, it, expect, vi } from "vitest";
import { makeHeadlessApp } from "./scripts/headlessApp";
import { installMiniDom } from "./scripts/minidom";
import { CircuitXMLDeserializer } from "./CircuitXMLDeserializer";
import { CircuitLoader } from "./CircuitLoader";

describe("CircuitXMLDeserializer optional vw viewport", () => {
    function load(xml: string) {
        installMiniDom();
        const app = makeHeadlessApp();
        app.ui.speedBar = { getValue: () => 117, setValue: () => {} };
        app.ui.currentBar = { getValue: () => 50, setValue: () => {} };
        app.ui.powerBar = { getValue: () => 50, setValue: () => {} };
        app.setGrid = () => {};
        app.clearCircuit = () => {};
        app.getIterCount = () => 1.03;
        const finish = vi.fn();
        app.loader = { readCircuitFlags: () => {}, finishReadCircuit: finish };
        new CircuitXMLDeserializer(app).readCircuit(xml, 0);
        return { app, finish };
    }

    it("restores vw transform and skips zoom-to-fit centering when vw is present", () => {
        const { app, finish } = load('<cir ts="0.00001" ic="1.03" mts="5e-11" vw="0.5 24 16"></cir>');
        expect(app.transform).toEqual([0.5, 0, 0, 0.5, 24, 16]);
        expect(finish).toHaveBeenCalledTimes(1);
        expect(finish.mock.calls[0][0] & CircuitLoader.RC_NO_CENTER).toBe(CircuitLoader.RC_NO_CENTER);
    });

    it("keeps legacy auto-centering when vw is absent or invalid", () => {
        for (const xml of [
            '<cir ts="0.00001" ic="1.03" mts="5e-11"></cir>',
            '<cir ts="0.00001" ic="1.03" mts="5e-11" vw="nan 0 0"></cir>',
            '<cir ts="0.00001" ic="1.03" mts="5e-11" vw="0 0 0"></cir>',
        ]) {
            const { app, finish } = load(xml);
            expect(finish.mock.calls[0][0] & CircuitLoader.RC_NO_CENTER).toBe(0);
            if (app.transform) expect(app.transform[0]).not.toBe(0);
        }
    });
});
