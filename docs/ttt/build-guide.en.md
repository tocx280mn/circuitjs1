# Build Guide — Invincible **100% Analog** Neural Tic-Tac-Toe

> No MCU, no FPGA, no lookup ROM: the neural network is **physical weights** (545 multi-turn trimpots) summed by TL074 JFET op-amps. Decisions come from a 1N4148 diode winner-take-all network plus ±12 V LM339 comparators; board state lives in synchronous 74HC74 flip-flops.

**Verification status (reproducible):**
- Exhaustive math/KCL audit: **4,520 reachable decision states × 5 diode drops** (`Vf = 0.50..0.68 V`) → **0 suboptimal moves**.
- Full minimax game-tree DFS: **0 losable lines** as X (first) and as O (second) at every audited `Vf`.
- Monte Carlo (±1% trimpots, Rbal, R_OCC; `Vf ~ U[0.50, 0.68] V`): worst trial **99.934%** optimal decisions.
- Real CircuitJS1 SPICE engine (nonlinear 1N4148/BAT85/TL074/LM339 MNA): **64/64 boards optimal** on the analog core, plus a **full playable-board game** (double-corner trap defended, AI wins, `LOCK` asserted, POR and manual RESET verified).

---

## 1. Architecture

1. **Inputs**: `X_0..8`, `O_0..8` (0 V / +5 V from 9× 74HC74 dual DFFs).
2. **Layer 1 (20 hidden neurons)**: TL074 differential summer (`Rf1 = 1 kΩ`) → 1N4148 ReLU with 4.7 kΩ pull-down → **TL074 unity-gain follower per neuron** (10× TL074 total, 2 neurons per IC).
   - `V1_h = clip(Rf1·(ΣG⁺v − ΣG⁻v), ±10.5 V)`; `H_h = max(V1_h − Vf, 0)`.
   - The follower presents **0 Ω output impedance** to layer 2, eliminating back-feed from saturated layer-2 summers (critical when 3–4 cells are occupied).
3. **Layer 2 (9 output logits)**: TL074 differential summer (`Rf2 = 10 kΩ`) + `OCC_j` (+5 V via 1 kΩ into IN− when occupied) + **4× BAT85 antiparallel input clamps** (`IN+↔GND`, `IN−↔GND`).
4. **Rbal gain balance (mandatory E96 1%)**: `G_T+ = G_T− + G_extra + 1/Rf`, with `G_extra = 1 mS` on layer 2 (from `OCC` via 1 kΩ) and `0` on layer 1. Place `Rbal = nearestE96(1/|ΔG|)` to GND on the lighter-conductance input (`rbal.csv`).
5. **Winner-Take-All**: 9× 1N4148 diode-OR (`VMAX_RAW`, 22 kΩ to −12 V) → `VMAX` follower → 1N4148 drop → `VTH_RAW` (22 kΩ to −12 V) → `VTH` follower → 9× **LM339 powered at ±12 V** → 10 kΩ OC isolation + 10 kΩ pull-up to +5 V + BAT85 GND clamp (`WIN_j`).
6. **Candidate + priority**: `OCC_j = X_j | O_j`, `CAND_j = WIN_j & !OCC_j`, `TTT_Priority9` (4× 74HC00 + 4× 74HC04) → one-hot `SEL_0..8`.
7. **Synchronous board**: global `MCLK = 4-inverter-delay(OR(AI_PULSE, BTN_0..8))`; each DFF uses `D_X = X | (SET_X & /Q_O & /LOCK)`. One rising edge per press → impossible to double-latch when `SEL` changes after the move.
8. **Reset & debounce**: POR on `RESET_BAR` (10 kΩ to +5 V, 100 nF to GND, 1 kΩ series to RESET button). Each button: 4.7 kΩ pull-down + 1 kΩ series + 1 µF + two 74HC14 Schmitt inverters.

---

## 2. Power & grounding

- Regulated **+12 V / −12 V** dual supply (≥ 500 mA/rail) with **star GND**. **NEVER short −12 V to GND.**
- **L7805CV** from +12 V for +5 V logic (~120–180 mA), with heatsink and 100 nF + 10 µF.
- Decoupling: **2× 100 nF per TL074/LM339** (`V+`→GND and `V−`→GND) and **1× 100 nF per 74HC** (pin 14→7), <2 cm from pins; 2× 10 µF bulk per rail.
- **Smoke test 1** (no ICs inserted): TL074 pin 4 = +12 V, pin 11 = −12 V; LM339 pin 3 = +12 V, pin 12 = −12 V; 74HC pin 14 = +5 V, pin 7 = 0 V.

---

## 3. Construction order (use DIP-14 sockets everywhere)

With **84 DIP-14 ICs and 545 trimpots**, build and test stage by stage:
1. **Buttons & RESET** (`BTN_0..8`, `AI_MOVE`, POR) — verify clean 0↔5 V pulses and `RESET_BAR` rising to 5 V after ~1 ms at power-up.
2. **Cells (`CELL_0..8`) + `CTRL` + `WINDET`** — with `SEL=0`, buttons latch only their own cell; 3-in-a-row or full board asserts `LOCK` until `RESET`.
3. **Layer 1 (`U1..U10`)** — install `Rbal` (`rbal.csv`), adjust trimpots (`trimpots.csv`), check `|V1_h| ≤ 10.4 V`, active `V1−H ≈ 0.56–0.60 V`, inactive `H < 5 mV`.
4. **Layer 2 (`U11..U13`)** — verify 4× BAT85 clamps per summer and `OCC_j` 1 kΩ resistors.
5. **WTA + LM339 (`U14..U16`)** — verify `WIN_j ≈ +5 V` inside window and `≈ −0.25 V` outside.
6. **Priority encoder** + full integration.

---

## 4. Trimpot calibration (power OFF, op-amps removed)

- Wire each Bourns 3296W as a **fail-safe rheostat**: jumper wiper (pin 2) to end pin 3.
- Measure between input net and TL074 input pin listed in `trimpots.csv` with a 4½-digit DMM; adjust to **±1%** of target (297× 10 kΩ, 248× 100 kΩ).
- Solder all 29 **E96 1% `Rbal`** resistors first (`rbal.csv`); E24 5% resistors break differential gain accuracy.

---

## 5. Power-on acceptance test (empty board)

| Measurement | Expected (SPICE nominal) |
|---|---|
| All cell LEDs | OFF (`X_j = O_j = 0 V`) |
| `V2_8` (highest logit) | **≈ +1.19 V** |
| `V2_4 / V2_6 / V2_2` | +1.08 V / +0.58 V / +0.33 V |
| `VMAX` / `VTH` | **≈ +0.62 V / +0.04 V** |
| `WIN_2,4,6,8` / `WIN_0,1,3,5,7` | +5 V / ≈ −0.21 V |
| **`SEL_2`** | **+5 V**, all other `SEL_j = 0 V` (strict one-hot) |

If AI plays O and human opens in corner **0**, AI must latch **center 4** on `AI_MOVE`.

---

## 6. Troubleshooting

- **`WIN_j` stuck near +2.5 V**: LM339 powered to GND instead of −12 V, or missing BAT85 clamp.
- **Multiple cells latch on one `AI_MOVE` press**: gated combinational clock used instead of synchronous `MCLK` + `D=Q|EN`.
- **Errors only late in the game (many occupied cells)**: missing `H` followers or layer-2 `Rbal` missing the 1 mS `OCC` term.
- **Proportional offset on positive inputs**: 5% E24 `Rbal` or wrong `Rbal` side.
- **Random cells lit at power-up**: missing `CRST` 100 nF power-on-reset capacitor.

See `guia-construccion.es.md` for the full Spanish guide, `BOM.md`, `trimpots.md`, `rbal.csv`, `dip-pinout.md`, `passives-wiring.csv`, and the ready-to-open `ttt-playable.cir.xml` / `ttt-analog-core.cir.xml` schematics. Math audit passed: `true`.
