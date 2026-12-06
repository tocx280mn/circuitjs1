/// <reference types="node" />
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Guards the page shell: offline/firewalled startup must not block on third-party
// scripts, and the PWA manifest + icons must resolve inside the versioned assets
// directory in both dev (public/) and production (dist/<assetsDir>/).

const here = path.dirname(fileURLToPath(import.meta.url));
const html = fs.readFileSync(path.join(here, "circuitjs.html"), "utf8");

describe("circuitjs.html shell and PWA manifest", () => {
    it("has no stale absolute /circuit/ asset URLs", () => {
        expect(html).not.toContain("/circuit/");
    });

    it("loads the Dropbox dropins script asynchronously so it cannot block startup", () => {
        const m = html.match(/<script\b[^>]*dropins\.js[^>]*>/);
        expect(m).not.toBeNull();
        expect(m![0]).toMatch(/\basync\b/);
    });

    it("loads the app entry module before anything can depend on DOMContentLoaded", () => {
        expect(html).toMatch(/<script\s+type="module"\s+src="\/main\.ts"><\/script>/);
    });

    it("links a manifest whose start_url, scope and icons exist relative to it", () => {
        const href = html.match(/<link\s+rel="manifest"\s+href="([^"]+)"/)?.[1];
        expect(href).toBe("circuitjs/manifest.json");
        const manifestPath = path.join(here, "public", href!);
        const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
        expect(manifest.start_url).toBe("../circuitjs.html");
        expect(manifest.scope).toBe("../");
        expect(manifest.display).toBe("standalone");

        for (const icon of manifest.icons) {
            const iconPath = path.resolve(path.dirname(manifestPath), icon.src);
            const buf = fs.readFileSync(iconPath);
            expect(buf.subarray(1, 4).toString("ascii")).toBe("PNG");
            const width = buf.readUInt32BE(16);
            const height = buf.readUInt32BE(20);
            expect(icon.sizes, `${icon.src} declared sizes must match the PNG`).toBe(`${width}x${height}`);
        }
    });
});
