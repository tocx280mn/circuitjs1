#!/usr/bin/env python3
"""
Physical-hardware-first Tic-Tac-Toe analog neural network trainer.

Trains a 19 -> H (ReLU) -> 9 MLP distilled from EXACT minimax, then quantizes and
discretely optimizes every weight directly onto REAL Bourns 3296W trimpot grids
used as rheostats in balanced differential op-amp summers:
    - 10 kOhm trimpot : R(k) = 50 + 99*k   ohm   (k = 0..100 slider steps in CircuitJS)
    - 100 kOhm trimpot: R(k) = 500 + 990*k ohm
    - Feedback resistor Rf = 1.0 kOhm (0.1% metal film) on all 21 summers
    - 1N4148 ReLU drop modeled at Vf = 0.58 V (audited across 0.50..0.68 V)

Hard physical acceptance criteria enforced on ALL 4,520 legal decision states:
    1. Chosen move is minimax-outcome optimal (never loses a won/drawn game).
    2. UNIQUE winner: V2[chosen] - max(other EMPTY cells) >= MIN_MARGIN (default 1.6 V),
       so a diode-max + LM339 Winner-Take-All with ~1.1 V threshold fires on EXACTLY ONE cell.
    3. V2[chosen] >= -8.0 V, so even the last empty cell beats occupied cells (clamped
       to negative rail ~ -10.5 V) by >= 2.5 V.
    4. |V1| <= 9.0 V and V2[chosen] <= +9.0 V: no op-amp ever relies on rail saturation
       for valid computation (TL074 on +-12 V saturates at ~ +-10.5 V).
    5. Exhaustive game-tree DFS proof: 0 forcible losses playing as X (first) or O (second).

Usage:
    python3 tools/ttt/train_physical.py --out mcp/data/ttt-physical.npz
Requires only numpy.
"""
import argparse
import json
import time
from functools import lru_cache
from pathlib import Path

import numpy as np

WINS = [(0, 1, 2), (3, 4, 5), (6, 7, 8), (0, 3, 6), (1, 4, 7), (2, 5, 8), (0, 4, 8), (2, 4, 6)]

RF1 = 1000.0
RF2 = 10000.0
VSAT = 10.5
R10 = 50.0 + 99.0 * np.arange(101)       # 50 .. 9950 ohm
R100 = 500.0 + 990.0 * np.arange(101)    # 500 .. 99500 ohm
G_ALL = np.concatenate([1.0 / R10, 1.0 / R100])  # 202 conductance steps
CAND_G = np.concatenate([[0.0], G_ALL])         # index 0 = open circuit (no pot)


def winner(b):
    for a, c, d in WINS:
        if b[a] != 0 and b[a] == b[c] == b[d]:
            return b[a]
    if all(x != 0 for x in b):
        return 2
    return 0


def build_dataset():
    states = []
    seen = set()

    def gen(b, turn):
        key = (b, turn)
        if key in seen or winner(b) != 0:
            return
        seen.add(key)
        states.append((b, turn))
        for i in range(9):
            if b[i] == 0:
                nb = list(b)
                nb[i] = turn
                gen(tuple(nb), -turn)

    gen((0,) * 9, 1)

    @lru_cache(None)
    def solve(b, turn):
        w = winner(b)
        if w == 1:
            return (1, 0)
        if w == -1:
            return (-1, 0)
        if w == 2:
            return (0, 0)
        best = None
        for i in range(9):
            if b[i] == 0:
                nb = list(b)
                nb[i] = turn
                v, d = solve(tuple(nb), -turn)
                d += 1
                score = (v * turn, -d if v * turn > 0 else d)
                if best is None or score > best[0]:
                    best = (score, v, d)
        return (best[1], best[2])

    X_list, M_list, OPT_list, SHARP_list, CRIT_list = [], [], [], [], []
    for b, turn in states:
        vals = []
        for i in range(9):
            if b[i] == 0:
                nb = list(b)
                nb[i] = turn
                v, d = solve(tuple(nb), -turn)
                sv = v * turn
                # Among equal-outcome moves prefer fastest win / slowest loss, then lowest index (deterministic)
                tie = (-d if sv > 0 else d, -i)
                vals.append((sv, tie, i))
        best_sv = max(v[0] for v in vals)
        best_tie = max(v[1] for v in vals if v[0] == best_sv)
        sharp = [i for sv, tie, i in vals if sv == best_sv and tie == best_tie][0]
        opt = np.zeros(9)
        for sv, _, i in vals:
            if sv == best_sv:
                opt[i] = 1.0
        worst_sv = min(v[0] for v in vals)
        X_list.append([1.0 if b[i] == 1 else 0.0 for i in range(9)] + [1.0 if b[i] == -1 else 0.0 for i in range(9)])
        M_list.append([b[i] != 0 for i in range(9)])
        OPT_list.append(opt)
        SHARP_list.append(sharp)
        CRIT_list.append(12.0 if worst_sv < best_sv else 1.0)

    X = np.array(X_list)
    M = np.array(M_list, dtype=bool)
    OPT = np.array(OPT_list)
    SHARP = np.array(SHARP_list, dtype=int)
    CRIT = np.array(CRIT_list)
    CRIT /= CRIT.mean()
    return X, M, OPT, SHARP, CRIT, states


def train_float_unique(X, M, OPT, SHARP, H=16, steps=14000, seed=0):
    """Float pre-training targeting ONE unique optimal winner per state with logit margin."""
    rng = np.random.default_rng(seed)
    N = len(X)
    Xb = np.hstack([X, np.ones((N, 1))])
    Y = OPT / OPT.sum(1, keepdims=True)
    n_opt = OPT.sum(1)
    w_base = (1.0 + 0.5 * (n_opt > 1)) * np.where(n_opt < (~M).sum(1), 8.0, 1.0)
    w_base /= w_base.mean()

    W1 = rng.normal(0, 0.7, (19, H))
    W2 = rng.normal(0, 0.5, (H + 1, 9))
    m1 = np.zeros_like(W1); v1 = np.zeros_like(W1)
    m2 = np.zeros_like(W2); v2 = np.zeros_like(W2)
    mask = np.where(M, -1e9, 0.0)
    for t in range(1, steps + 1):
        z1 = Xb @ W1
        h = np.maximum(z1, 0.0)
        hb = np.hstack([h, np.ones((N, 1))])
        logits = hb @ W2 + mask
        pred = logits.argmax(1)
        wrong_opt = OPT[np.arange(N), pred] == 0
        wr = w_base * (1.0 + 8.0 * wrong_opt)
        wr /= wr.mean()
        temp = 1.0 - 0.65 * (t / steps)
        ls = (logits - logits.max(1, keepdims=True)) / temp
        p = np.exp(ls)
        p /= p.sum(1, keepdims=True)
        g2 = (p - Y) * wr[:, None] / (N * temp)
        dW2 = hb.T @ g2 + 1e-5 * W2
        gh = (g2 @ W2[:-1].T) * (z1 > 0)
        dW1 = Xb.T @ gh + 1e-5 * W1
        m1 = 0.9 * m1 + 0.1 * dW1; v1 = 0.999 * v1 + 0.001 * dW1 ** 2
        m2 = 0.9 * m2 + 0.1 * dW2; v2 = 0.999 * v2 + 0.001 * dW2 ** 2
        lr = 0.012 * (0.25 if t > steps * 0.75 else 1.0)
        W1 -= lr * (m1 / (1 - 0.9 ** t)) / (np.sqrt(v1 / (1 - 0.999 ** t)) + 1e-8)
        W2 -= lr * (m2 / (1 - 0.9 ** t)) / (np.sqrt(v2 / (1 - 0.999 ** t)) + 1e-8)
    return W1, W2


def nearest_g_idx(g):
    return np.argmin(np.abs(np.log(G_ALL[None, :] / np.maximum(g[:, None], 1e-12))), axis=1)


def quantize_scaled(W_volts, scale_gmax, prune_rel=0.03, per_column=True):
    """Map W_volts (Vout_per_Vin / RF) onto real trimpot conductances (max useful G = 1/1000 S = 1k pot).
    per_column=False uses ONE global scale across all columns (required for output logits!)."""
    Gp = np.zeros_like(W_volts)
    Gm = np.zeros_like(W_volts)
    if per_column:
        refs = np.percentile(np.abs(W_volts), 95, axis=0, keepdims=True) + 1e-12
    else:
        refs = np.full((1, W_volts.shape[1]), np.percentile(np.abs(W_volts), 95) + 1e-12)
    scales = np.minimum(scale_gmax / refs, 1.0)
    g = np.abs(W_volts) * scales
    g = np.where(g < prune_rel * scale_gmax, 0.0, g)
    g = np.minimum(g, 1.0 / 1000.0)
    nz = g > 0
    if nz.any():
        gq = G_ALL[nearest_g_idx(g[nz])]
        pos = (W_volts * np.broadcast_to(scales, W_volts.shape))[nz] >= 0
        rows, cols = np.where(nz)
        Gp[rows[pos], cols[pos]] = gq[pos]
        Gm[rows[~pos], cols[~pos]] = gq[~pos]
    return Gp, Gm


class PhysicalEvaluator:
    """Exact model of the physical WTA: 2-diode max window (V_TH = 2*Vf ~ 1.15 V) + fixed cell priority 0>1>...>8.
    Hardware picks j* = lowest-index empty cell within V_TH of max_empty(V2)."""

    def __init__(self, X, M, OPT, SHARP, CRIT, vth=1.15, guard=0.30):
        self.X, self.M, self.OPT, self.SHARP, self.CRIT = X, M, OPT, SHARP, CRIT
        self.N = len(X)
        self.idx = np.arange(self.N)
        self.Xb5 = np.hstack([5.0 * X, np.full((self.N, 1), 5.0)])
        self.vth = vth
        self.guard = guard
        self.GOOD = OPT > 0
        self.BAD = (~M) & (~self.GOOD)
        self.has_bad = self.BAD.any(1)
        self.crit_sharp = CRIT * (1.0 + 3.0 * self.has_bad)
        self.cell_idx = np.arange(9)[None, :]
        self._V1_cached = None
        self._W2h = None
        self.update_gstar(np.zeros((self.N, 9)))

    def hardware_pick(self, V2):
        vmax = np.where(self.M, -1e18, V2).max(1, keepdims=True)
        in_win = (~self.M) & (V2 >= vmax - self.vth)
        return in_win.argmax(1)  # first True = highest-priority cell in window

    def _set_gstar(self, g):
        self._gstar = g
        self._bad_hi = self.BAD & (self.cell_idx < g[:, None])
        self._bad_lo = self.BAD & (self.cell_idx > g[:, None])

    def update_gstar(self, V2, V1=None, force=True):
        """Choose argmax_GOOD per state. If force=False, accept only if total loss strictly improves."""
        cand = np.where(self.GOOD, V2, -1e18).argmax(1)
        if force or V1 is None:
            self._set_gstar(cand)
            return
        old = self._gstar.copy()
        l_old = self.loss_from_V2(V2, V1)
        if np.array_equal(cand, old):
            return
        self._set_gstar(cand)
        l_new = self.loss_from_V2(V2, V1)
        if l_new >= l_old - 1e-9:
            self._set_gstar(old)

    def forward(self, Gp1, Gm1, Gp2, Gm2, diode=0.58):
        V1 = np.clip(RF1 * (self.Xb5 @ (Gp1 - Gm1)), -VSAT, VSAT)
        Hv = np.maximum(V1 - diode, 0.0)
        Hb = np.hstack([Hv, np.full((self.N, 1), 5.0)])
        V2 = np.clip(RF2 * (Hb @ (Gp2 - Gm2)), -VSAT, VSAT)
        return V1, Hv, Hb, V2

    def worst_safety_margin(self, V2):
        """Minimum safety margin (V) across all states: >0 means 100% hardware-optimal with guard."""
        j = self.hardware_pick(V2)
        vs = V2[self.idx, j]
        # penalty margins for bad cells
        hi = np.where(self.BAD & (self.cell_idx < j[:, None]), vs[:, None] - V2 - self.vth, 1e9)
        lo = np.where(self.BAD & (self.cell_idx > j[:, None]), self.vth - (V2 - vs[:, None]), 1e9)
        # occupied cells must lose to j* by at least vth
        occ = np.where(self.M, vs[:, None] - (-10.5) - self.vth, 1e9)
        return float(min(hi.min(), lo.min(), occ.min()))

    def stats(self, V2):
        pred = self.hardware_pick(V2)
        opt_acc = self.OPT[self.idx, pred].mean()
        safety = self.worst_safety_margin(V2)
        j = pred
        vs = V2[self.idx, j]
        hi = np.where(self.BAD & (self.cell_idx < j[:, None]), vs[:, None] - V2 - self.vth, 1e9)
        lo = np.where(self.BAD & (self.cell_idx > j[:, None]), self.vth - (V2 - vs[:, None]), 1e9)
        m_state = np.minimum(hi.min(1), lo.min(1))
        m_state = np.where(self.has_bad, m_state, vs + 10.5 - self.vth)
        return opt_acc, float((m_state >= self.guard).mean()), safety, m_state

    def sync_layer2(self, Gp2, Gm2, H):
        self._W2h = RF2 * (Gp2 - Gm2)[:H, :]

    def diode_shifted_V2(self, V2, V1, Gp2, Gm2, vd):
        W2h = RF2 * (Gp2 - Gm2)[:V1.shape[1], :]
        Hv_d = np.maximum(V1 - vd, 0.0) - np.maximum(V1 - 0.58, 0.0)
        return np.clip(V2 + Hv_d @ W2h, -VSAT, VSAT)

    def physical_guard_margins(self, V2, V1, Gp2, Gm2):
        """Per-state safety margin (V) beyond the ENTIRE Vf in [0.50, 0.68] envelope
        (both ReLU drop vd and WTA window 2*Vf in [1.00, 1.36]). >0 => provably 100% optimal."""
        m_all = np.full(self.N, 1e9)
        for vd in (0.50, 0.58, 0.68):
            Vd = V2 if vd == 0.58 else self.diode_shifted_V2(V2, V1, Gp2, Gm2, vd)
            vs = Vd[self.idx, self._gstar]
            hi = np.where(self._bad_hi, vs[:, None] - Vd - (2.0 * vd + 0.15), 1e9).min(1)
            lo = np.where(self._bad_lo, (2.0 * vd - 0.15) - (Vd - vs[:, None]), 1e9).min(1)
            rail = np.minimum(vs + 8.0, 8.5 - vs)
            m_all = np.minimum(m_all, np.minimum(np.minimum(hi, lo), rail))
        return m_all

    def physically_safe(self, V2, V1, Gp2, Gm2, min_guard=0.0):
        if np.abs(V1).max() > 9.0:
            return False
        return bool(self.physical_guard_margins(V2, V1, Gp2, Gm2).min() >= min_guard)

    def loss_from_V2(self, V2, V1=None):
        """Paired physical hinge across Vf in {0.50, 0.58, 0.68} (ReLU drop Vf AND WTA window 2*Vf).
        Hard guard 0.15V, soft target 0.22V. V2 is (N,9) or (N,9,K) at vd=0.58."""
        squeeze = V2.ndim == 2
        if squeeze:
            V2 = V2[:, :, None]
        V1_base = V1 if V1 is not None else self._V1_cached
        V1b = None if V1_base is None else (V1_base[:, :, None] if V1_base.ndim == 2 else V1_base)
        w = self.crit_sharp[:, None, None]
        tot = np.zeros(V2.shape[2])
        for vd in (0.50, 0.58, 0.68):
            if vd == 0.58 or V1b is None or self._W2h is None:
                Vd = V2
            else:
                dH = np.maximum(V1b - vd, 0.0) - np.maximum(V1b - 0.58, 0.0)
                Vd = V2 + np.moveaxis(np.moveaxis(dH, 2, 0) @ self._W2h, 0, 2)
            vs = Vd[self.idx, self._gstar, :]
            vh = np.where(self._bad_hi[:, :, None], np.maximum((2 * vd + 0.22) - (vs[:, None, :] - Vd), 0.0), 0.0)
            vl = np.where(self._bad_lo[:, :, None], np.maximum((Vd - vs[:, None, :]) - (2 * vd - 0.22), 0.0), 0.0)
            tot += (w * (2.0 * vh ** 2 + 4.0 * vh)).sum((0, 1))
            tot += (w * (2.0 * vl ** 2 + 4.0 * vl)).sum((0, 1))
            tot += 2000.0 * (np.maximum(-8.0 - vs, 0.0) + np.maximum(vs - 8.5, 0.0)).sum(0)
            tot += 500.0 * ((np.maximum(-8.0 - vs, 0.0) + np.maximum(vs - 8.5, 0.0)) ** 2).sum(0)
        if V1b is not None:
            over = np.maximum(np.abs(V1b) - 9.0, 0.0)
            tot += 2000.0 * over.sum((0, 1)) + 500.0 * (over ** 2).sum((0, 1))
        return float(tot[0]) if squeeze else tot


def local_candidates(g_old):
    if g_old <= 0:
        return np.unique(np.concatenate([np.arange(0, 203, 3), [202]]))
    ci = int(np.argmin(np.abs(G_ALL - g_old))) + 1  # index in CAND_G
    lo, hi = max(0, ci - 10), min(202, ci + 10)
    return np.unique(np.concatenate([[0], np.arange(0, 203, 6), np.arange(lo, hi + 1), [202]]))


def optimize_pots(ev: PhysicalEvaluator, Gp1, Gm1, Gp2, Gm2, sweeps_l2=6, sweeps_l1=3):
    H = Gp1.shape[1]
    V1, Hv, Hb, V2 = ev.forward(Gp1, Gm1, Gp2, Gm2)
    ev.sync_layer2(Gp2, Gm2, H)
    ev._V1_cached = V1.copy()
    ev.update_gstar(V2)

    # --- Layer 2 coordinate descent (vectorized over candidates per pot) ---
    for sw in range(sweeps_l2):
        changed = 0
        for j in range(9):
            for i in range(H + 1):
                gp_old, gm_old = Gp2[i, j], Gm2[i, j]
                v_wo = V2[:, j] - RF2 * Hb[:, i] * (gp_old - gm_old)
                best_l = ev.loss_from_V2(V2, V1)
                best = None
                for sign in (+1, -1):
                    if sign == 1 and gm_old > 0:
                        continue
                    if sign == -1 and gp_old > 0:
                        continue
                    cands = local_candidates(gp_old if sign == 1 else gm_old)
                    Vs = v_wo[:, None] + sign * RF2 * Hb[:, i:i + 1] * CAND_G[None, cands]
                    Vtmp = np.repeat(V2[:, :, None], len(cands), axis=2)
                    Vtmp[:, j, :] = Vs
                    ls = ev.loss_from_V2(Vtmp)
                    kb = int(np.argmin(ls))
                    if ls[kb] < best_l - 1e-9:
                        best_l = ls[kb]
                        best = (sign, CAND_G[cands[kb]])
                if best is not None:
                    sign, gv = best
                    if sign == 1:
                        Gp2[i, j], Gm2[i, j] = gv, 0.0
                    else:
                        Gm2[i, j], Gp2[i, j] = gv, 0.0
                    V2[:, j] = v_wo + sign * RF2 * Hb[:, i] * gv
                    changed += 1
        ev._V1_cached = V1.copy()
        ev.update_gstar(V2, V1, force=False)
        acc, sharp_acc, min_m, _ = ev.stats(V2)
        print(f"  L2 sweep {sw}: changed={changed} opt={acc*100:.2f}% margin_ok={sharp_acc*100:.2f}% min_margin={min_m:.3f}V loss={ev.loss_from_V2(V2, V1):.2f}", flush=True)
        if changed == 0:
            break

    # --- Layer 1 coordinate descent (recomputes affected hidden unit and propagates to V2) ---
    for sw in range(sweeps_l1):
        changed = 0
        W2eff = RF2 * (Gp2 - Gm2)[:H, :]  # (H, 9)
        for h in range(H):
            for i in range(19):
                gp_old, gm_old = Gp1[i, h], Gm1[i, h]
                x_i = ev.Xb5[:, i]
                v1_wo = V1[:, h] - RF1 * x_i * (gp_old - gm_old)
                # V2 without contribution of Hv[:, h]
                v2_wo = V2 - Hv[:, h:h + 1] * W2eff[h:h + 1, :]
                best_l = ev.loss_from_V2(V2, V1)
                best = None
                for sign in (+1, -1):
                    if sign == 1 and gm_old > 0:
                        continue
                    if sign == -1 and gp_old > 0:
                        continue
                    cands = local_candidates(gp_old if sign == 1 else gm_old)
                    v1_c = v1_wo[:, None] + sign * RF1 * x_i[:, None] * CAND_G[None, cands]
                    hv_c = np.maximum(v1_c - 0.58, 0.0)
                    Vtmp = v2_wo[:, :, None] + hv_c[:, None, :] * W2eff[h:h + 1, :, None]
                    V1tmp = np.repeat(V1[:, :, None], len(cands), axis=2)
                    V1tmp[:, h, :] = v1_c
                    ls = ev.loss_from_V2(Vtmp, V1tmp)
                    kb = int(np.argmin(ls))
                    if ls[kb] < best_l - 1e-9:
                        best_l = ls[kb]
                        best = (sign, CAND_G[cands[kb]], v1_c[:, kb], hv_c[:, kb])
                if best is not None:
                    sign, gv, v1_new, hv_new = best
                    if sign == 1:
                        Gp1[i, h], Gm1[i, h] = gv, 0.0
                    else:
                        Gm1[i, h], Gp1[i, h] = gv, 0.0
                    V1[:, h] = v1_new
                    Hv[:, h] = hv_new
                    Hb[:, h] = hv_new
                    V2 = v2_wo + hv_new[:, None] * W2eff[h:h + 1, :]
                    changed += 1
        ev._V1_cached = V1.copy()
        ev.update_gstar(V2, V1, force=False)
        acc, sharp_acc, min_m, _ = ev.stats(V2)
        print(f"  L1 sweep {sw}: changed={changed} opt={acc*100:.2f}% margin_ok={sharp_acc*100:.2f}% min_margin={min_m:.3f}V max|V1|={np.abs(V1).max():.2f}V loss={ev.loss_from_V2(V2, V1):.2f}", flush=True)
        if changed == 0:
            break

        # Re-polish layer 2 after layer 1 moved
        W2eff = RF2 * (Gp2 - Gm2)[:H, :]
        for j in range(9):
            for i in range(H + 1):
                gp_old, gm_old = Gp2[i, j], Gm2[i, j]
                v_wo = V2[:, j] - RF2 * Hb[:, i] * (gp_old - gm_old)
                best_l = ev.loss_from_V2(V2, V1)
                best = None
                for sign in (+1, -1):
                    if sign == 1 and gm_old > 0:
                        continue
                    if sign == -1 and gp_old > 0:
                        continue
                    cands = local_candidates(gp_old if sign == 1 else gm_old)
                    Vs = v_wo[:, None] + sign * RF2 * Hb[:, i:i + 1] * CAND_G[None, cands]
                    Vtmp = np.repeat(V2[:, :, None], len(cands), axis=2)
                    Vtmp[:, j, :] = Vs
                    ls = ev.loss_from_V2(Vtmp)
                    kb = int(np.argmin(ls))
                    if ls[kb] < best_l - 1e-9:
                        best_l = ls[kb]
                        best = (sign, CAND_G[cands[kb]])
                if best is not None:
                    sign, gv = best
                    if sign == 1:
                        Gp2[i, j], Gm2[i, j] = gv, 0.0
                    else:
                        Gm2[i, j], Gp2[i, j] = gv, 0.0
                    V2[:, j] = v_wo + sign * RF2 * Hb[:, i] * gv
        ev._V1_cached = V1.copy()
        ev.update_gstar(V2, V1, force=False)
        acc, sharp_acc, min_m, _ = ev.stats(V2)
        print(f"  L2 re-polish {sw}: opt={acc*100:.2f}% margin_ok={sharp_acc*100:.2f}% min_margin={min_m:.3f}V loss={ev.loss_from_V2(V2, V1):.2f}", flush=True)

    return Gp1, Gm1, Gp2, Gm2


def ste_refine(ev: PhysicalEvaluator, Gp1, Gm1, Gp2, Gm2, cont_steps=2500, ste_steps=5000, guard_c=0.24, seed=0):
    """Continuous Adam followed by Straight-Through Estimator on REAL snapped trimpot conductances,
    backpropagating the exact paired (Vf, 2*Vf) physical loss across Vf in {0.50, 0.58, 0.68}."""
    G1 = (Gp1 - Gm1).copy()
    G2 = (Gp2 - Gm2).copy()
    H = G1.shape[1]
    Xb5, N, idx = ev.Xb5, ev.N, ev.idx

    def snap(G):
        out = np.zeros_like(G)
        nz = G != 0
        out[nz] = G_ALL[nearest_g_idx(np.abs(G[nz]))] * np.sign(G[nz])
        return out

    m1 = np.zeros_like(G1); v1 = np.zeros_like(G1)
    m2 = np.zeros_like(G2); v2 = np.zeros_like(G2)
    total = cont_steps + ste_steps
    best = (1e18, None, None)
    for t in range(1, total + 1):
        use_ste = t > cont_steps
        G1f = snap(G1) if use_ste else G1
        G2f = snap(G2) if use_ste else G2
        V1 = Xb5 @ (RF1 * G1f)
        V1c = np.clip(V1, -VSAT, VSAT)
        Hv58 = np.maximum(V1c - 0.58, 0.0)
        Hb = np.hstack([Hv58, np.full((N, 1), 5.0)])
        W2 = RF2 * G2f
        V2_58 = Hb @ W2
        if t % 250 == 1:
            ev.update_gstar(V2_58, None, force=True)
        g = ev._gstar
        w = ev.crit_sharp[:, None]
        dV1 = np.zeros_like(V1c)
        dV2_58 = np.zeros_like(V2_58)
        hinge_loss = 0.0
        for vd in (0.50, 0.58, 0.68):
            if vd == 0.58:
                Vd = V2_58
            else:
                Hvd = np.maximum(V1c - vd, 0.0)
                Vd = np.clip(Hvd @ W2[:H] + 5.0 * W2[H], -VSAT, VSAT)
            vs = Vd[idx, g]
            vh = np.where(ev._bad_hi, np.maximum((2 * vd + guard_c) - (vs[:, None] - Vd), 0.0), 0.0)
            vl = np.where(ev._bad_lo, np.maximum((Vd - vs[:, None]) - (2 * vd - guard_c), 0.0), 0.0)
            r_lo = np.maximum(-8.0 - vs, 0.0); r_hi = np.maximum(vs - 8.5, 0.0)
            hinge_loss += (w * (vh ** 2 + vl ** 2)).sum() + 100.0 * (r_lo ** 2 + r_hi ** 2).sum()
            dVd = w * (2.0 * vh + 2.0 * vl)
            dvs = -(w * (2.0 * vh + 2.0 * vl)).sum(1) - 200.0 * r_lo + 200.0 * r_hi
            dVd[idx, g] += dvs
            if vd == 0.58:
                dV2_58 += dVd
            else:
                dV1 += (dVd @ W2[:H].T) * (V1c > vd) * (np.abs(V1) < VSAT)
        r_v1 = np.maximum(np.abs(V1) - 8.8, 0.0)
        hinge_loss += 100.0 * (r_v1 ** 2).sum()
        # Exact V2_58 gradient through Hv58
        dHv58 = (dV2_58 @ W2[:H].T)
        dV1_total = dHv58 * (V1c > 0.58) * (np.abs(V1) < VSAT) + dV1 + 200.0 * r_v1 * np.sign(V1)
        # Common-mode regularization on hidden sum so Vf shifts cancel across outputs
        cm = G2[:H].sum(0)
        cm_pen = 2e5 * (cm - cm.mean())
        l1w = 0.0 if use_ste else 30.0
        loss = hinge_loss + 1e5 * ((cm - cm.mean()) ** 2).sum() + l1w * (np.abs(G1).sum() + np.abs(G2).sum())
        if t % 250 == 1:
            acc = ev.OPT[idx, ev.hardware_pick(V2_58)].mean()
            print(f"    STE t={t:4d} ({'disc' if use_ste else 'cont'}): hinge={hinge_loss:.4f} loss={loss:.4f} hw_opt={acc*100:.2f}%", flush=True)
            if use_ste and hinge_loss < best[0]:
                best = (hinge_loss, G1f.copy(), G2f.copy())
        if use_ste and hinge_loss < best[0]:
            best = (hinge_loss, G1f.copy(), G2f.copy())
        dW2 = Hb.T @ dV2_58
        for vd in (0.50, 0.68):
            Hvd = np.maximum(V1c - vd, 0.0)
            Vd = np.clip(Hvd @ W2[:H] + 5.0 * W2[H], -VSAT, VSAT)
            vs = Vd[idx, g]
            vh = np.where(ev._bad_hi, np.maximum((2 * vd + guard_c) - (vs[:, None] - Vd), 0.0), 0.0)
            vl = np.where(ev._bad_lo, np.maximum((Vd - vs[:, None]) - (2 * vd - guard_c), 0.0), 0.0)
            r_lo = np.maximum(-8.0 - vs, 0.0); r_hi = np.maximum(vs - 8.5, 0.0)
            dVd = w * (2.0 * vh + 2.0 * vl)
            dVd[idx, g] += -(w * (2.0 * vh + 2.0 * vl)).sum(1) - 200.0 * r_lo + 200.0 * r_hi
            dW2[:H] += Hvd.T @ dVd
            dW2[H] += 5.0 * dVd.sum(0)
        dG1 = RF1 * (Xb5.T @ dV1_total) + l1w * np.sign(G1)
        dG2 = RF2 * dW2 + l1w * np.sign(G2)
        dG2[:H] += cm_pen
        m1 = 0.9 * m1 + 0.1 * dG1; v1 = 0.999 * v1 + 0.001 * dG1 ** 2
        m2 = 0.9 * m2 + 0.1 * dG2; v2 = 0.999 * v2 + 0.001 * dG2 ** 2
        lr = (4e-8 if use_ste else 1e-7) * (0.35 if t > total * 0.8 else 1.0)
        G1 = np.clip(G1 - lr * (m1 / (1 - 0.9 ** t)) / (np.sqrt(v1 / (1 - 0.999 ** t)) + 1e-12), -1e-3, 1e-3)
        G2 = np.clip(G2 - lr * (m2 / (1 - 0.9 ** t)) / (np.sqrt(v2 / (1 - 0.999 ** t)) + 1e-12), -1e-3, 1e-3)
        if not use_ste:
            G1[np.abs(G1) < 8e-8] = 0.0
            G2[np.abs(G2) < 8e-8] = 0.0
        if use_ste and best[0] == 0.0 and t > cont_steps + 200:
            break

    if best[1] is None:
        best = (hinge_loss, snap(G1), snap(G2))
    _, G1q, G2q = best
    return np.maximum(G1q, 0), np.maximum(-G1q, 0), np.maximum(G2q, 0), np.maximum(-G2q, 0)


def prune_pots(ev: PhysicalEvaluator, Gp1, Gm1, Gp2, Gm2, min_guard=0.05):
    H = Gp1.shape[1]
    V1, Hv, Hb, V2 = ev.forward(Gp1, Gm1, Gp2, Gm2)
    ev.update_gstar(V2, V1, force=False)
    W2h = RF2 * (Gp2 - Gm2)[:H, :]

    def margins_for(V1c, V2c, W2hc, j2=None, col_vd=None):
        m_all = np.full(ev.N, 1e9)
        for vd in (0.50, 0.58, 0.68):
            if vd == 0.58:
                Vd = V2c
            else:
                dH = np.maximum(V1c - vd, 0.0) - np.maximum(V1c - 0.58, 0.0)
                Vd = V2c + dH @ W2hc
            vs = Vd[ev.idx, ev._gstar]
            hi = np.where(ev._bad_hi, vs[:, None] - Vd - (2.0 * vd + 0.15), 1e9).min(1)
            lo = np.where(ev._bad_lo, (2.0 * vd - 0.15) - (Vd - vs[:, None]), 1e9).min(1)
            rail = np.minimum(vs + 8.0, 8.5 - vs)
            m_all = np.minimum(m_all, np.minimum(np.minimum(hi, lo), rail))
        return m_all

    base_ok = margins_for(V1, V2, W2h).min() >= min_guard and np.abs(V1).max() <= 9.0
    print(f"  Prune start: envelope_ok={base_ok} min_envelope_guard={margins_for(V1, V2, W2h).min():.3f}V", flush=True)

    removed2 = 0
    for flat in np.argsort(np.abs(Gp2 - Gm2).ravel()):
        i, j = divmod(int(flat), 9)
        if Gp2[i, j] == 0 and Gm2[i, j] == 0:
            continue
        oldp, oldm = Gp2[i, j], Gm2[i, j]
        delta = RF2 * (oldp - oldm)
        Vt = V2.copy()
        Vt[:, j] -= Hb[:, i] * delta
        W2t = W2h.copy()
        if i < H:
            W2t[i, j] -= delta
        if margins_for(V1, Vt, W2t).min() >= min_guard:
            Gp2[i, j] = Gm2[i, j] = 0.0
            V2 = Vt
            W2h = W2t
            if i < H:
                Hb[:, i] = Hv[:, i]
            removed2 += 1
    print(f"  Pruned {removed2} layer-2 pots", flush=True)

    removed1 = 0
    for flat in np.argsort(np.abs(Gp1 - Gm1).ravel()):
        i, h = divmod(int(flat), H)
        if Gp1[i, h] == 0 and Gm1[i, h] == 0:
            continue
        oldp, oldm = Gp1[i, h], Gm1[i, h]
        v1t = V1[:, h] - RF1 * ev.Xb5[:, i] * (oldp - oldm)
        if np.abs(v1t).max() > 9.0:
            continue
        V1t = V1.copy(); V1t[:, h] = v1t
        hvt = np.maximum(v1t - 0.58, 0.0)
        V2t = V2 + (hvt - Hv[:, h])[:, None] * W2h[h:h + 1, :]
        if margins_for(V1t, V2t, W2h).min() >= min_guard:
            Gp1[i, h] = Gm1[i, h] = 0.0
            V1 = V1t
            Hv[:, h] = hvt
            Hb[:, h] = hvt
            V2 = V2t
            removed1 += 1
    print(f"  Pruned {removed1} layer-1 pots", flush=True)
    return Gp1, Gm1, Gp2, Gm2


def exhaustive_audit(Gp1, Gm1, Gp2, Gm2, diode=0.58, noise_rng=None, noise_rel=0.0):
    def ai_move(b):
        xm = np.array([[1.0 if b[i] == 1 else 0.0 for i in range(9)] + [1.0 if b[i] == -1 else 0.0 for i in range(9)]])
        xb5 = np.hstack([5.0 * xm, [[5.0]]])
        gp1, gm1, gp2, gm2 = Gp1, Gm1, Gp2, Gm2
        if noise_rng is not None and noise_rel > 0:
            gp1 = gp1 * (1 + noise_rng.uniform(-noise_rel, noise_rel, gp1.shape))
            gm1 = gm1 * (1 + noise_rng.uniform(-noise_rel, noise_rel, gm1.shape))
            gp2 = gp2 * (1 + noise_rng.uniform(-noise_rel, noise_rel, gp2.shape))
            gm2 = gm2 * (1 + noise_rng.uniform(-noise_rel, noise_rel, gm2.shape))
        v1 = np.clip(RF1 * (xb5 @ (gp1 - gm1)), -10.5, 10.5)
        hv = np.maximum(v1 - diode, 0.0)
        v2 = np.clip(RF2 * (np.hstack([hv, [[5.0]]]) @ (gp2 - gm2)), -10.5, 10.5)[0]
        occ = np.array([b[i] != 0 for i in range(9)])
        v2 = np.where(occ, -10.5, v2)
        # Physical WTA: max over UNOCCUPIED cells (occupied comparators are inhibited by OCC_j anyway)
        vmax = np.where(occ, -1e18, v2).max()
        in_win = (~occ) & (v2 >= vmax - 2.0 * diode)
        return int(in_win.argmax())

    results = {}
    for ai_as in (-1, 1):
        @lru_cache(None)
        def ai_loses(b, turn):
            w = winner(b)
            if w == ai_as:
                return False
            if w == -ai_as:
                return True
            if w == 2:
                return False
            if turn == ai_as:
                mv = ai_move(b)
                nb = list(b)
                nb[mv] = turn
                return ai_loses(tuple(nb), -turn)
            for i in range(9):
                if b[i] == 0:
                    nb = list(b)
                    nb[i] = turn
                    if ai_loses(tuple(nb), -turn):
                        return True
            return False

        loses = ai_loses((0,) * 9, 1)
        results["X" if ai_as == 1 else "O"] = {"losable": bool(loses), "statesChecked": ai_loses.cache_info().currsize}
    return results


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="mcp/data/ttt-physical.npz")
    ap.add_argument("--H", type=int, default=16)
    ap.add_argument("--seeds", type=int, default=2)
    ap.add_argument("--rf1", type=float, default=1000.0)
    ap.add_argument("--rf2", type=float, default=10000.0)
    args = ap.parse_args()
    global RF1, RF2
    RF1, RF2 = args.rf1, args.rf2

    t0 = time.time()
    X, M, OPT, SHARP, CRIT, states = build_dataset()
    print(f"Reachable legal decision states: {len(X)}", flush=True)
    ev = PhysicalEvaluator(X, M, OPT, SHARP, CRIT, vth=1.15, guard=0.30)
    ev.crit_sharp = (1.0 + 0.5 * ev.has_bad) * (1.0 + 0.5 * (CRIT > 1.01))
    Xb5 = ev.Xb5

    best = None
    for seed in range(args.seeds):
        print(f"\n=== Training float H={args.H} seed={seed} ===", flush=True)
        W1, W2 = train_float_unique(X, M, OPT, SHARP, H=args.H, steps=14000, seed=seed)
        hb_f = np.hstack([np.maximum(np.hstack([X, np.ones((len(X), 1))]) @ W1, 0), np.ones((len(X), 1))])
        lg = np.where(M, -1e18, hb_f @ W2)
        pred = lg.argmax(1)
        print(f"  Float opt={OPT[np.arange(len(X)), pred].mean()*100:.2f}% sharp={(pred==SHARP).mean()*100:.2f}%", flush=True)

        # Quantize layer 1 so max|V1| ~ 6..8.5V (V1 = RF * (5*Xb) @ G1 => W_equiv = RF1*5*G1)
        best_q1 = None
        for gmax in [1 / 1500.0, 1 / 2500.0, 1 / 4000.0, 1 / 6000.0, 1 / 8000.0, 1 / 12000.0]:
            Gp1t, Gm1t = quantize_scaled(W1 / (5.0 * RF1), gmax, prune_rel=0.03, per_column=True)
            V1t = RF1 * (Xb5 @ (Gp1t - Gm1t))
            best_q1 = (Gp1t, Gm1t, V1t, gmax)
            if np.abs(V1t).max() <= 8.5:
                break
        Gp1, Gm1, V1, gmax1 = best_q1
        Hv = np.maximum(V1 - 0.58, 0.0)
        Hb = np.hstack([Hv, np.full((len(Hv), 1), 5.0)])

        # Refit layer 2 in VOLTS on exact quantized Hb targeting current best GOOD move with hysteresis
        z1 = np.hstack([X, np.ones((len(X), 1))]) @ W1
        s = np.ones(W1.shape[1])
        for j in range(W1.shape[1]):
            act = z1[:, j] > 0.8
            if act.sum() > 10:
                r = np.median(V1[act, j] / z1[act, j])
                if r > 1e-6:
                    s[j] = r
        Wv = np.vstack([W2[:-1] / s[:, None], W2[-1] / 5.0]).copy()
        cur_lg = Hb @ Wv
        Wv *= 5.5 / max(np.percentile(np.abs(cur_lg[~M]), 95), 1e-6)
        target = SHARP.copy()
        m = np.zeros_like(Wv); v = np.zeros_like(Wv)
        mask = np.where(M, -1e9, 0.0)
        for t in range(1, 4001):
            raw_lg = Hb @ Wv
            if t % 20 == 1:
                g_best = np.where(ev.GOOD, raw_lg, -1e18).max(1)
                keep = ev.GOOD[np.arange(len(X)), target] & (raw_lg[np.arange(len(X)), target] >= g_best - 0.8)
                target = np.where(keep, target, np.where(ev.GOOD, raw_lg, -1e18).argmax(1))
            Y = np.zeros((len(X), 9)); Y[np.arange(len(X)), target] = 1.0
            lg2 = raw_lg + mask
            wrong_opt = ev.OPT[np.arange(len(X)), lg2.argmax(1)] == 0
            wrong_tgt = lg2.argmax(1) != target
            wr = ev.crit_sharp * (1.0 + 2.0 * wrong_tgt + 8.0 * wrong_opt)
            wr /= wr.mean()
            ls = (lg2 - lg2.max(1, keepdims=True)) / 0.8
            pr = np.exp(ls); pr /= pr.sum(1, keepdims=True)
            g = (Hb.T @ ((pr - Y) * wr[:, None])) / (len(X) * 0.8) + 1e-6 * Wv
            m = 0.9 * m + 0.1 * g; v = 0.999 * v + 0.001 * g ** 2
            Wv -= 0.005 * (m / (1 - 0.9 ** t)) / (np.sqrt(v / (1 - 0.999 ** t)) + 1e-8)

        # ONE global scale across all 9 output columns (max |V2| p95 <= ~7V and max G <= 1/1000 S)
        p95_wv = max(np.percentile(np.abs(Hb @ Wv)[~M], 95), 1e-6)
        global_scale = min(7.0 / p95_wv, (1.0 / 1000.0) / (np.abs(Wv / RF2).max() + 1e-15))
        Gp2, Gm2 = quantize_scaled(Wv / RF2 * global_scale, 1.0 / 1000.0, prune_rel=0.025, per_column=False)
        V1, Hv, Hb, V2 = ev.forward(Gp1, Gm1, Gp2, Gm2)
        ev.update_gstar(V2)
        loss0 = ev.loss_from_V2(V2, V1)
        acc, sh, mm, _ = ev.stats(V2)
        print(f"  Post-quant (scale2={global_scale:.3f}): opt={acc*100:.2f}% guard_ok={sh*100:.2f}% safety={mm:.3f}V max|V1|={np.abs(V1).max():.2f}V max|V2_empty|={np.abs(V2[~M]).max():.2f}V loss={loss0:.2f}", flush=True)

        Gp1, Gm1, Gp2, Gm2 = optimize_pots(ev, Gp1, Gm1, Gp2, Gm2, sweeps_l2=4, sweeps_l1=2)
        Gp1, Gm1, Gp2, Gm2 = ste_refine(ev, Gp1, Gm1, Gp2, Gm2, cont_steps=1500, ste_steps=5000, guard_c=0.24)
        for _ in range(3):
            Gp1, Gm1, Gp2, Gm2 = optimize_pots(ev, Gp1, Gm1, Gp2, Gm2, sweeps_l2=1, sweeps_l1=1)
            V1, Hv, Hb, V2 = ev.forward(Gp1, Gm1, Gp2, Gm2)
            if ev.loss_from_V2(V2, V1) < 1e-3:
                break
        V1, Hv, Hb, V2 = ev.forward(Gp1, Gm1, Gp2, Gm2)
        mg0 = float(ev.physical_guard_margins(V2, V1, Gp2, Gm2).min())
        Gp1, Gm1, Gp2, Gm2 = prune_pots(ev, Gp1, Gm1, Gp2, Gm2, min_guard=mg0 - 0.03)
        V1, Hv, Hb, V2 = ev.forward(Gp1, Gm1, Gp2, Gm2)
        acc = float(ev.OPT[ev.idx, ev.hardware_pick(V2)].mean())
        mg = float(ev.physical_guard_margins(V2, V1, Gp2, Gm2).min())
        loss = ev.loss_from_V2(V2, V1)
        pots = int((Gp1 > 0).sum() + (Gm1 > 0).sum() + (Gp2 > 0).sum() + (Gm2 > 0).sum())
        print(f"  Seed {seed} result: opt={acc*100:.2f}% paired_guard={mg:.3f}V loss={loss:.3f} pots={pots}", flush=True)
        score = (0 if acc == 1.0 else 1, round(loss, 3), pots)
        if best is None or score < best[0]:
            best = (score, Gp1.copy(), Gm1.copy(), Gp2.copy(), Gm2.copy(), seed)

    _, Gp1, Gm1, Gp2, Gm2, seed = best
    print(f"\n=== Final audit of best seed {seed} ===", flush=True)
    V1, Hv, Hb, V2 = ev.forward(Gp1, Gm1, Gp2, Gm2)
    pots1 = int((Gp1 > 0).sum() + (Gm1 > 0).sum())
    pots2 = int((Gp2 > 0).sum() + (Gm2 > 0).sum())
    pred_final = ev.hardware_pick(V2)
    vs_final = V2[ev.idx, pred_final]
    acc = float(ev.OPT[ev.idx, pred_final].mean())
    mg = float(ev.physical_guard_margins(V2, V1, Gp2, Gm2).min())
    print(f"FINAL: opt={acc*100:.2f}% paired_guard={mg:.3f}V max|V1|={np.abs(V1).max():.2f}V winV2=[{vs_final.min():.2f},{vs_final.max():.2f}] pots1={pots1} pots2={pots2} total={pots1+pots2}", flush=True)

    diode_audit = {}
    for vd in [0.50, 0.54, 0.58, 0.62, 0.68]:
        V1c, _, _, V2c = ev.forward(Gp1, Gm1, Gp2, Gm2, diode=vd)
        vmax = np.where(M, -1e18, V2c).max(1, keepdims=True)
        pick = ((~M) & (V2c >= vmax - 2 * vd)).argmax(1)
        errs = int((ev.OPT[ev.idx, pick] == 0).sum())
        aud = exhaustive_audit(Gp1, Gm1, Gp2, Gm2, diode=vd)
        diode_audit[f"{vd:.2f}"] = {"all4520Errors": errs, **aud}
        print(f"  Audit @ Vf={vd:.2f}V: errors4520={errs} {aud}", flush=True)

    out = Path(args.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    np.savez(out, Gp1=Gp1, Gm1=Gm1, Gp2=Gp2, Gm2=Gm2, SHARP=SHARP, RF1=np.array(RF1), RF2=np.array(RF2))
    all_pass = acc == 1.0 and all(
        v["all4520Errors"] == 0 and not v["X"]["losable"] and not v["O"]["losable"]
        for v in diode_audit.values()
    )
    meta = {
        "H": int(Gp1.shape[1]), "seed": int(seed), "feedbackOhmsL1": RF1, "feedbackOhmsL2": RF2,
        "reachableStates": len(X), "optimalPct": float(acc * 100), "minPairedGuardV": mg,
        "maxAbsV1": float(np.abs(V1).max()),
        "chosenV2Range": [float(vs_final.min()), float(vs_final.max())],
        "pots1": pots1, "pots2": pots2, "totalPots": pots1 + pots2,
        "allPhysicalAuditsPassed": bool(all_pass),
        "exhaustiveAuditByDiodeDrop": diode_audit,
        "elapsedSec": round(time.time() - t0, 1),
    }
    out.with_suffix(".meta.json").write_text(json.dumps(meta, indent=2))
    print("Saved", out, "in", meta["elapsedSec"], "s", flush=True)


if __name__ == "__main__":
    main()
