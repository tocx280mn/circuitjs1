#!/usr/bin/env python3
"""Export a verified physical TTT .npz checkpoint to mcp/data/ttt-weights.json.

Computes exact E96 (1%) KCL balance resistors Rbal for every differential TL074 summer so that
    Vout = Rf * sum_i (Gp_i - Gm_i) * v_i
holds on real single-op-amp hardware (gain of IN+ inputs is (1 + Rf*Gm_tot)/Gp_tot = Rf
iff Gp_tot = Gm_tot + 1/Rf), then re-verifies all 4,520 legal states AND the full game tree
WITH the rounded E96 Rbal values across Vf in {0.50, 0.54, 0.58, 0.62, 0.68} V.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
import train_physical as tp  # noqa: E402

E96 = np.array(sorted({round(10 ** (i / 96), 2) * 10 ** dec for dec in range(1, 8) for i in range(96)}))
L1_NAMES = [f"X{i}" for i in range(9)] + [f"O{i}" for i in range(9)] + ["+5V"]


def nearest_e96(r: float) -> float:
    if not np.isfinite(r) or r >= 1e7:
        return 0.0  # open / omit
    return float(E96[np.argmin(np.abs(np.log(E96 / r)))])


def balance_summer(Gp_col: np.ndarray, Gm_col: np.ndarray, rf: float, extra_gm: float = 0.0):
    gt_p = float(Gp_col.sum())
    gt_m = float(Gm_col.sum()) + extra_gm
    diff = gt_p - (gt_m + 1.0 / rf)
    side = "IN+" if diff < 0 else "IN-"
    r_exact = 1.0 / abs(diff) if abs(diff) > 1e-12 else 0.0
    r_e96 = nearest_e96(r_exact)
    g_bal = (1.0 / r_e96) if r_e96 > 0 else 0.0
    if side == "IN+":
        gt_p += g_bal
    else:
        gt_m += g_bal
    gain_plus = (1.0 + rf * gt_m) / gt_p if gt_p > 0 else 0.0
    return {
        "rbalSide": side,
        "rbalExactOhms": round(r_exact, 2) if r_exact > 0 else None,
        "rbalE96Ohms": r_e96,
        "gainPlus": float(gain_plus),
        "gainErrorPct": float((gain_plus / rf - 1.0) * 100.0),
    }


def g_to_pot(g: float):
    """Map a quantized conductance back to exact 3296W series, step k (0..100) and ohms."""
    best = None
    for series, max_ohms, table in (("10k", 10_000, tp.R10), ("100k", 100_000, tp.R100)):
        for k in range(0, 101):
            r = float(table[k])
            err = abs(1.0 / r - g)
            if best is None or err < best[0]:
                best = (err, series, max_ohms, k, r)
    err, series, max_ohms, k, r = best
    assert err < 1e-10, f"Conductance {g} not in trimpot table (err={err})"
    return series, max_ohms, k, r


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("npz", help="Input .npz from train_physical.py")
    ap.add_argument("--out", default="mcp/data/ttt-weights.json")
    args = ap.parse_args()

    d = np.load(args.npz)
    Gp1, Gm1, Gp2, Gm2 = d["Gp1"], d["Gm1"], d["Gp2"], d["Gm2"]
    rf1 = float(d["RF1"]) if "RF1" in d else 1000.0
    rf2 = float(d["RF2"]) if "RF2" in d else 10000.0
    occ_r = float(d["OCC_R"]) if "OCC_R" in d else 1000.0
    tp.RF1, tp.RF2 = rf1, rf2
    H = Gp1.shape[1]

    X, M, OPT, SHARP, CRIT, _ = tp.build_dataset()
    Xb5 = np.hstack([5.0 * X, np.full((len(X), 1), 5.0)])

    summers = []
    for h in range(H):
        b = balance_summer(Gp1[:, h], Gm1[:, h], rf1)
        summers.append({"name": f"U1_{h}", "layer": 1, "neuron": h, "rfOhms": rf1, **b})
    for j in range(9):
        b = balance_summer(Gp2[:, j], Gm2[:, j], rf2, extra_gm=1.0 / occ_r)
        summers.append({"name": f"U2_{j}", "layer": 2, "neuron": j, "rfOhms": rf2, "occupiedClampOhms": occ_r, **b})

    kp1 = np.array([s["gainPlus"] for s in summers[:H]])
    kp2 = np.array([s["gainPlus"] for s in summers[H:]])

    pots = []
    for h in range(H):
        for i in range(19):
            for pol, G in (("+", Gp1), ("-", Gm1)):
                g = float(G[i, h])
                if g <= 0:
                    continue
                series, max_ohms, k, r = g_to_pot(g)
                pots.append({
                    "id": f"P1_{h}_{L1_NAMES[i].replace('+', 'B')}_{'p' if pol == '+' else 'm'}",
                    "layer": 1, "neuron": h, "summer": f"U1_{h}", "pin": "IN+" if pol == "+" else "IN-",
                    "inputIndex": i, "input": L1_NAMES[i], "polarity": pol,
                    "series": series, "maxOhms": max_ohms, "k": k,
                    "positionPct": k, "ohms": round(r, 2),
                })
    l2_names = [f"H{h}" for h in range(H)] + ["+5V"]
    for j in range(9):
        for i in range(H + 1):
            for pol, G in (("+", Gp2), ("-", Gm2)):
                g = float(G[i, j])
                if g <= 0:
                    continue
                series, max_ohms, k, r = g_to_pot(g)
                pots.append({
                    "id": f"P2_{j}_{l2_names[i].replace('+', 'B')}_{'p' if pol == '+' else 'm'}",
                    "layer": 2, "neuron": j, "summer": f"U2_{j}", "pin": "IN+" if pol == "+" else "IN-",
                    "inputIndex": i, "input": l2_names[i], "polarity": pol,
                    "series": series, "maxOhms": max_ohms, "k": k,
                    "positionPct": k, "ohms": round(r, 2),
                })

    # Verify WITH E96 Rbal across all Vf
    audit = {}
    all_ok = True
    for vd in (0.50, 0.54, 0.58, 0.62, 0.68):
        V1 = np.clip(Xb5 @ (Gp1 * kp1[None, :] - rf1 * Gm1), -10.5, 10.5)
        Hb = np.hstack([np.maximum(V1 - vd, 0.0), np.full((len(X), 1), 5.0)])
        V2 = np.clip(Hb @ (Gp2 * kp2[None, :] - rf2 * Gm2), -10.5, 10.5)
        vmax = np.where(M, -1e18, V2).max(1, keepdims=True)
        pick = ((~M) & (V2 >= vmax - 2 * vd)).argmax(1)
        errs = int((OPT[np.arange(len(X)), pick] == 0).sum())
        dfs = tp.exhaustive_audit(Gp1 * (kp1 / rf1)[None, :], Gm1, Gp2 * (kp2 / rf2)[None, :], Gm2, diode=vd)
        ok = errs == 0 and not dfs["X"]["losable"] and not dfs["O"]["losable"]
        all_ok = all_ok and ok
        audit[f"{vd:.2f}"] = {"all4520Errors": errs, "passed": ok, **dfs}
        print(f"Vf={vd:.2f}V (E96 Rbal): errors={errs} X_losable={dfs['X']['losable']} O_losable={dfs['O']['losable']}")

    V1 = np.clip(Xb5 @ (Gp1 * kp1[None, :] - rf1 * Gm1), -10.5, 10.5)
    Hb = np.hstack([np.maximum(V1 - 0.58, 0.0), np.full((len(X), 1), 5.0)])
    V2 = np.clip(Hb @ (Gp2 * kp2[None, :] - rf2 * Gm2), -10.5, 10.5)
    vmax = np.where(M, -1e18, V2).max(1, keepdims=True)
    pick58 = ((~M) & (V2 >= vmax - 1.16)).argmax(1)
    vs = V2[np.arange(len(X)), pick58]

    # Monte Carlo tolerance audit: pots +/-1% (multimeter set), Rbal +/-1%, Vf uniform [0.50, 0.68]
    rng = np.random.default_rng(2026)
    s1 = np.array([s["rbalSide"] for s in summers[:H]])
    s2 = np.array([s["rbalSide"] for s in summers[H:]])
    rb1 = np.array([s["rbalE96Ohms"] or 1e9 for s in summers[:H]])
    rb2 = np.array([s["rbalE96Ohms"] or 1e9 for s in summers[H:]])
    mc_worst = 100.0
    mc_errors = 0
    for _ in range(40):
        gp1 = Gp1 * rng.uniform(0.99, 1.01, Gp1.shape); gm1 = Gm1 * rng.uniform(0.99, 1.01, Gm1.shape)
        gp2 = Gp2 * rng.uniform(0.99, 1.01, Gp2.shape); gm2 = Gm2 * rng.uniform(0.99, 1.01, Gm2.shape)
        b1 = rb1 * rng.uniform(0.99, 1.01, rb1.shape); b2 = rb2 * rng.uniform(0.99, 1.01, rb2.shape)
        k1 = (1 + rf1 * (gm1.sum(0) + np.where(s1 == "IN-", 1 / b1, 0))) / np.maximum(gp1.sum(0) + np.where(s1 == "IN+", 1 / b1, 0), 1e-12)
        occ_g_mc = 1.0 / (occ_r * rng.uniform(0.99, 1.01))
        k2 = (1 + rf2 * (gm2.sum(0) + occ_g_mc + np.where(s2 == "IN-", 1 / b2, 0))) / np.maximum(gp2.sum(0) + np.where(s2 == "IN+", 1 / b2, 0), 1e-12)
        vd = float(rng.uniform(0.50, 0.68))
        v1 = np.clip(Xb5 @ (gp1 * k1[None, :] - rf1 * gm1), -10.5, 10.5)
        hb = np.hstack([np.maximum(v1 - vd, 0.0), np.full((len(X), 1), 5.0)])
        v2 = np.clip(hb @ (gp2 * k2[None, :] - rf2 * gm2), -10.5, 10.5)
        vm = np.where(M, -1e18, v2).max(1, keepdims=True)
        pk = ((~M) & (v2 >= vm - 2 * vd)).argmax(1)
        e = int((OPT[np.arange(len(X)), pk] == 0).sum())
        mc_errors += e
        mc_worst = min(mc_worst, 100.0 * (1.0 - e / len(X)))

    doc = {
        "format": "circuitjs1-physical-ttt-v2",
        "description": "Physically clipped, trimpot-quantized analog ReLU network + 2-diode WTA window with fixed cell priority 0>1>...>8. Verified unbeatable as X and O.",
        "hardware": {
            "supplyV": {"pos": 12, "neg": -12, "logic": 5},
            "opAmpSaturationV": 10.5,
            "occupiedClampResistorOhms": occ_r,
            "opAmpPart": "TL074 (quad JFET op-amp)",
            "comparatorPart": "LM339 (quad open-collector comparator)",
            "diodePart": "1N4148 (matched batch)",
            "diodeDropNominalV": 0.58,
            "diodeDropVerifiedRangeV": [0.50, 0.68],
            "wtaWindowNominalV": 1.16,
            "cellPriority": [0, 1, 2, 3, 4, 5, 6, 7, 8],
            "occupiedClampResistorOhms": 1000,
            "wtaPullDownOhms": 10000,
            "comparatorPullUpOhms": 10000,
            "trimpotPart": "Bourns 3296W 25-turn, rheostat mode (wiper tied to one end)",
            "trimpotFormulas": {"10k": "R(k) = 50 + 99*k ohms, k=0..100 (50..9950 ohm)", "100k": "R(k) = 500 + 990*k ohms, k=0..100 (500..99500 ohm)"},
            "rbalTolerance": "1% metal-film E96 (do NOT substitute 5% E24)",
        },
        "H": H,
        "rf1Ohms": rf1,
        "rf2Ohms": rf2,
        "l1Inputs": L1_NAMES,
        "l2Inputs": l2_names,
        "stats": {
            "reachableStates": int(len(X)),
            "optimalPct": 100.0 if all_ok else None,
            "totalPots": len(pots),
            "potsLayer1": sum(1 for p in pots if p["layer"] == 1),
            "potsLayer2": sum(1 for p in pots if p["layer"] == 2),
            "pots10k": sum(1 for p in pots if p["series"] == "10k"),
            "pots100k": sum(1 for p in pots if p["series"] == "100k"),
            "maxAbsV1V": float(np.abs(V1).max()),
            "winningV2RangeV": [float(vs.min()), float(vs.max())],
            "maxAbsRbalGainErrorPct": float(max(abs(s["gainErrorPct"]) for s in summers)),
            "monteCarlo1Pct": {"trials": 40, "worstOptimalPct": round(mc_worst, 4), "totalErrors": mc_errors},
        },
        "allPhysicalAuditsPassed": bool(all_ok),
        "auditByDiodeDropV": audit,
        "summers": summers,
        "pots": pots,
    }
    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(doc, indent=2) + "\n")
    print(f"Wrote {out}: {len(pots)} pots ({doc['stats']['pots10k']}x10k, {doc['stats']['pots100k']}x100k), all_passed={all_ok}, MC worst={mc_worst:.3f}%")
    if not all_ok:
        sys.exit(2)


if __name__ == "__main__":
    main()
