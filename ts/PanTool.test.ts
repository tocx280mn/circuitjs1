import { describe, it, expect, beforeAll, vi } from "vitest";
import { makeHeadlessApp } from "./scripts/headlessApp";
import { MouseManager } from "./MouseManager";
import { SwitchElm } from "./SwitchElm";
import { Rectangle } from "./Rectangle";

beforeAll(() => {
    (globalThis as any).window = { focus: () => {} };
    (globalThis as any).document = { activeElement: null };
});

function makePanHarness() {
    const app = makeHeadlessApp();
    const cursorHistory: string[] = [];
    let currentCursor = "cursorPointer";
    const pushUndo = vi.fn();
    const doEdit = vi.fn();

    const sw = new SwitchElm(64, 64);
    sw.setPosition(64, 64, 128, 64);
    sw.setPoints();
    sw.setBbox(64, 64, 128, 64);
    sw.position = 1; // open
    app.elmList.push(sw);

    const canvas = {
        getBoundingClientRect: () => ({ left: 0, top: 0, width: 800, height: 600 }),
    } as unknown as HTMLCanvasElement;

    app.transform = [1, 0, 0, 1, 0, 0];
    app.circuitArea = new Rectangle(0, 0, 800, 600);
    app.scopeManager = {
        scopeCount: 0, scopes: [], scopeSelected: -1, scopeMenuSelected: -1,
        canDelayWireProcessing: () => false,
    };
    app.commands = { enablePaste: () => {}, doEdit };
    app.undoManager = { pushUndo, writeRecoveryToStorage: () => {} };
    app.modalDialogIsShowing = () => false;
    app.showPropsOnClick = true;
    app.setCursorStyle = (s: string) => { currentCursor = s; cursorHistory.push(s); };
    app.repaint = () => {};

    const ui: any = {
        cv: canvas, elmList: app.elmList, canvasHeight: 600, mouseModeStr: "Select",
        isReadOnly: () => false, canEditProperties: () => true,
        mainMenuItems: [], mainMenuItemNames: [],
    };
    const mm = new MouseManager(app, ui);
    app.mouse = mm;

    const ev = (x: number, y: number, extra: Record<string, unknown> = {}) => ({
        preventDefault: () => {}, clientX: x, clientY: y, button: 0,
        shiftKey: false, altKey: false, ctrlKey: false, metaKey: false, ...extra,
    }) as unknown as MouseEvent;

    const down = (x: number, y: number, extra = {}) => (mm as any).onMouseDown(ev(x, y, extra));
    const move = (x: number, y: number, extra = {}) => (mm as any).onMouseMove(ev(x, y, extra));
    const up = (x: number, y: number, extra = {}) => (mm as any).onMouseUp(ev(x, y, extra));

    return { app, ui, mm, sw, down, move, up, pushUndo, doEdit, cursorHistory, getCursor: () => currentCursor };
}

describe("Hand / Pan tool (MouseManager)", () => {
    it("pans freely in DragAll mode even starting on a switch, without toggling, editing or pushing undo", () => {
        const h = makePanHarness();
        h.mm.mouseMode = MouseManager.MODE_DRAG_ALL;
        h.mm.updatePanCursor();
        expect(h.getCursor()).toBe("cursorGrab");

        // Start the drag right on top of the switch body
        h.down(96, 64);
        expect(h.getCursor()).toBe("cursorGrabbing");
        h.move(196, 114);
        h.move(216, 134);
        h.up(216, 134);

        expect(h.app.transform[4]).toBe(120);
        expect(h.app.transform[5]).toBe(70);
        expect(h.sw.position).toBe(1); // switch NOT pressed/toggled
        expect(h.pushUndo).not.toHaveBeenCalled();
        expect(h.doEdit).not.toHaveBeenCalled();
        expect(h.getCursor()).toBe("cursorGrab"); // still in hand mode after release
    });

    it("plain click on a component in DragAll mode does not open its property editor", () => {
        const h = makePanHarness();
        h.mm.mouseMode = MouseManager.MODE_DRAG_ALL;
        h.down(96, 64);
        h.up(96, 64);
        expect(h.doEdit).not.toHaveBeenCalled();
        expect(h.sw.position).toBe(1);
    });

    it("hold-Space pans temporarily from an element tool and restores the previous tool/cursor", () => {
        const h = makePanHarness();
        h.mm.mouseMode = MouseManager.MODE_ADD_ELM;
        h.ui.mouseModeStr = "WireElm";

        h.mm.beginSpacePan();
        expect(h.getCursor()).toBe("cursorGrab");
        h.down(200, 200);
        h.move(260, 180);
        h.up(260, 180);
        const panned = h.mm.endSpacePan();

        expect(panned).toBe(true);
        expect(h.app.transform[4]).toBe(60);
        expect(h.app.transform[5]).toBe(-20);
        expect(h.mm.mouseMode).toBe(MouseManager.MODE_ADD_ELM);
        expect(h.getCursor()).toBe("cursorCross");
        expect(h.app.elmList).toHaveLength(1); // no wire was drawn
    });

    it("quick Space tap reports no pan so UIManager keeps legacy tap-to-Select", () => {
        const h = makePanHarness();
        h.mm.beginSpacePan();
        expect(h.mm.endSpacePan()).toBe(false);
        expect(h.mm.spacePanHeld).toBe(false);
    });

    it("Alt+drag from Select mode pans without clearing the current selection or pushing undo", () => {
        const h = makePanHarness();
        h.mm.mouseMode = MouseManager.MODE_SELECT;
        h.sw.setSelected(true);

        h.down(300, 300, { altKey: true });
        h.move(280, 340, { altKey: true });
        h.up(280, 340, { altKey: true });

        expect(h.app.transform[4]).toBe(-20);
        expect(h.app.transform[5]).toBe(40);
        expect(h.sw.isSelected()).toBe(true);
        expect(h.pushUndo).not.toHaveBeenCalled();
        expect(h.getCursor()).toBe("cursorPointer");
    });

    it("releasing Space mid-drag ends the pan cleanly", () => {
        const h = makePanHarness();
        h.mm.mouseMode = MouseManager.MODE_SELECT;
        h.mm.beginSpacePan();
        h.down(100, 100);
        h.move(150, 120);
        expect(h.mm.endSpacePan()).toBe(true);
        expect((h.mm as any).mouseDragging).toBe(false);
        // further mouse movement without a button must not keep panning
        h.move(300, 300);
        expect(h.app.transform[4]).toBe(50);
        expect(h.app.transform[5]).toBe(20);
        expect(h.getCursor()).toBe("cursorPointer");
    });
});
