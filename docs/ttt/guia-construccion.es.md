# Guía de construcción — Tres en Raya (Gato) Neuronal **100% Analógico** Invencible

> Sin microcontrolador, sin FPGA, sin memoria ROM: la "red neuronal" son **pesos físicos** (545 trimpots multivuelta) sumados por amplificadores operacionales TL074. La decisión la toma una red *winner-take-all* de diodos 1N4148 y comparadores LM339, y el tablero se guarda en flip-flops 74HC74.

**Estado de verificación (reproducible):**
- Auditoría exhaustiva matemática/KCL: **4,520 posiciones legales × 5 caídas de diodo** (`Vf = 0.50, 0.54, 0.58, 0.62, 0.68 V`) → **0 jugadas subóptimas**.
- Árbol completo de juego (DFS minimax): **0 líneas perdedoras** jugando como X (primero) y como O (segundo) en todos los `Vf`.
- Monte Carlo con tolerancias reales (±1% en trimpots, Rbal y R_OCC; `Vf ~ U[0.50, 0.68]`): peor corrida **99.934%** de decisiones óptimas.
- Motor SPICE real de CircuitJS1 (MNA + Newton-Raphson con modelos no lineales de 1N4148, BAT85, TL074 y LM339): **64/64 tableros óptimos** en el núcleo y **partida completa jugada** con defensa de doble trampa de esquina, victoria de la IA (`WIN_O=1`), bloqueo (`LOCK=1`) y reset de encendido/manual.

---

## 1. Arquitectura del circuito

| Etapa | Señal | Implementación física |
|---|---|---|
| **Entrada** | `X_0..X_8`, `O_0..O_8` | 0 V = ausente, +5 V = presente (salidas `Q` de 9× 74HC74 dobles) |
| **Capa oculta (L1)** | `V1_0..V1_19` → `H_0..H_19` | 20 sumadores diferenciales TL074 (`Rf1 = 1 kΩ`) + ReLU con 1N4148 y 4.7 kΩ a GND + **seguidor TL074 por neurona** |
| **Capa de salida (L2)** | `V2_0..V2_8` | 9 sumadores diferenciales TL074 (`Rf2 = 10 kΩ`) + entrada `OCC_j` (+5 V vía 1 kΩ a IN−) que fuerza las casillas ocupadas a saturación negativa |
| **Anti-retroinyección** | `IN+`, `IN−` de L2 | 4× BAT85 por sumador L2 (pares antiparalelos a GND) + buffers JFET en `H` |
| **Winner-Take-All (WTA)** | `VMAX`, `VTH`, `WIN_0..8` | OR de 9× 1N4148 con pull-down **22 kΩ a −12 V** → buffer `VMAX` → 1N4148 de desplazamiento → buffer `VTH = VMAX − Vf` → 9× LM339 alimentados a **±12 V** |
| **Interfaz LM339 → 74HC** | `WIN_j` | Colector abierto vía 10 kΩ + pull-up 10 kΩ a +5 V + BAT85 a GND (ánodo=GND, cátodo=`WIN_j`) |
| **Candidatos y prioridad** | `CAND_j`, `SEL_j` | `OCC_j = X_j OR O_j`; `CAND_j = WIN_j AND NOT OCC_j`; `TTT_Priority9` (74HC00/74HC04) elige el menor índice candidato (one-hot) |
| **Tablero y control** | `MCLK`, `SET_X/O_j` | Reloj maestro síncrono `MCLK` (OR de botones + `AI_PULSE` + retardo de 4 inversores); enclavamiento en `D = Q OR (SET & /Q_op & /LOCK)` |
| **Fin de partida** | `WIN_X`, `WIN_O`, `FULL`, `LOCK` | 8 líneas ganadoras por jugador (74HC11 + 74HC32) + tablero lleno → `LOCK` congela el tablero |
| **Reset** | `RESET_BAR` | Power-on-reset RC (10 kΩ a +5 V, 100 nF a GND) + pulsador con 1 kΩ limitador |

### Ecuaciones exactas de cada neurona
- Capa 1: `V1_h = clip(Rf1 · (Σ G⁺·v − Σ G⁻·v), ±10.5 V)`, con `Rf1 = 1 kΩ`.
- ReLU descargada: `HRAW_h = max(V1_h − Vf, 0)` (solo carga: 4.7 kΩ a GND y entrada JFET ~pA). El seguidor entrega `H_h = HRAW_h` con **0 Ω** de impedancia de salida, inmune a corrientes de retorno desde sumadores L2 saturados.
- Capa 2: `V2_j = clip(Rf2 · (Σ G⁺·h − Σ G⁻·h − OCC_j/1kΩ), ±10.5 V)`, con `Rf2 = 10 kΩ`.
- **Resistencia de balance `Rbal` (crítica)**: para que `V− = V+` produzca exactamente la diferencia ponderada sin ganancia extra en IN+, se cumple KCL:
  `G_T+ = G_T− + G_extra + 1/Rf`, donde `G_extra = 0` en L1 y `G_extra = 1/1 kΩ = 1 mS` en L2 (por `OCC_j`). Se añade `Rbal = 1/|ΔG|` a GND en el lado con menor conductancia total (valores E96 en `rbal.csv`).
- Ventana WTA: gana la casilla vacía de menor índice con `V2_j ≥ VMAX − Vf`. Como el entrenamiento empareja `(Vf_ReLU, 2·Vf_WTA)`, la ventana tolera todas las jugadas empatadas dentro de `2·Vf` y el codificador de prioridad elige de forma determinista.

---

## 2. Alimentación (haz esto primero)

1. **Fuente dual regulada `+12 V / GND / −12 V`** (≥ 500 mA por riel). **NUNCA unas `−12 V` a `GND`.**
2. **Regulador +5 V**: L7805CV desde `+12 V` con disipador, 100 nF a la entrada y 10 µF + 100 nF a la salida. Consumo estimado de +5 V: ~120–180 mA (68 CI 74HC + 20 LEDs + pots de polarización).
3. **Tierra en estrella**: une GND analógico y GND digital en un único punto grueso en la entrada de la fuente. Lleva retornos de LEDs/botones por un lado y retornos de sumadores TL074 por otro.
4. **Desacoplo obligatorio**:
   - Cada TL074 y LM339: **2× 100 nF** cerámicos (uno de `V+` a GND y otro de `V−` a GND), a menos de 2 cm de los pines.
   - Cada 74HC: **1× 100 nF** entre pin 14 y pin 7.
   - Entrada de fuente: 2× 10 µF/25 V por riel (+12 V, −12 V, +5 V).
5. **Prueba de humo 1**: sin ningún CI insertado, enciende y mide en los zócalos: TL074 pin 4 = +12 V, pin 11 = −12 V; LM339 pin 3 = +12 V, pin 12 = −12 V; 74HC pin 14 = +5 V, pin 7 = 0 V.

---

## 3. Orden de montaje recomendado (modular)

Con **84 CI DIP-14 y 545 trimpots**, no intentes cablearlo todo antes de encender. Usa **zócalos torneados DIP-14** en todos los CI y construye/verifica por bloques (ver `dip-pinout.md` y `passives-wiring.csv`):

1. **Bloque de botones y reset (`BTN_0..8`, `AI_MOVE`, `RESET`)**
   - Cada botón: `+5V → pulsador → RAW`; `RAW → 4.7 kΩ → GND`; `RAW → 1 kΩ → DB`; `DB → 1 µF → GND`; `DB → 74HC14 → 74HC14 → BTN_j`.
   - Reset: `+5V → 10 kΩ → RESET_BAR`; `RESET_BAR → 100 nF → GND`; `RESET_BAR → 1 kΩ → pulsador RESET → GND`.
   - *Prueba*: al encender, `RESET_BAR` empieza en 0 V (<1 ms) y sube a 5 V. Cada `BTN_j` da un pulso limpio 0↔5 V sin rebotes.
2. **Bloque de celdas (`CELL_0..8`) + control (`CTRL`) + detector de victoria (`WINDET`)**
   - Respeta **`MCLK` global**: `MCLK = delay4NOR(OR(AI_PULSE, BTN_0..8))`. **No** uses compuertas combinacionales sobre el reloj de los flip-flops: la selección va en `D`.
   - *Prueba*: con `SEL_0..8 = 0`, pulsa botones y verifica que solo esa celda enciende su LED verde/rojo; al completar 3 en raya o 9 casillas, `LOCK = 5 V` y los botones ya no modifican nada hasta `RESET`.
3. **Bloque Capa 1 (`U1..U10`: `HN0..HN19`)**
   - Cada TL074 aloja **2 neuronas completas** (sumador + seguidor ReLU de `H_2k` y `H_2k+1`).
   - Ajusta primero sus trimpots y `Rbal` (ver §4).
   - *Prueba*: tablero vacío (`X=O=0`), todos los `V1_h` dentro de ±10.4 V; en `H_h` activas, `V1_h − H_h ≈ 0.56–0.60 V`; en inactivas (`V1_h < 0`), `H_h ≈ 0 V` (<5 mV).
4. **Bloque Capa 2 (`U11..U13`: `OUT0..8`)**
   - No olvides los **4 BAT85 por sumador** (`INP↔GND`, `INM↔GND` antiparalelos) ni la resistencia de `OCC_j` (+5 V cuando ocupada → 1 kΩ → IN−).
   - *Prueba*: con `OCC = 0` y `H = 0` (entradas a GND temporalmente), cada `V2_j = Rf2·G_sesgo·5 V` sin oscilar.
5. **Bloque WTA + LM339 (`U13` unidades C/D + `U14..U16`)**
   - 9× 1N4148 con ánodos en `V2_j` y cátodos unidos en `VMAX_RAW`; `VMAX_RAW → 22 kΩ → −12 V`.
   - `VMAX_RAW` → seguidor `VMAX` → 1N4148 → `VTH_RAW`; `VTH_RAW → 22 kΩ → −12 V` → seguidor `VTH`.
   - LM339: `IN+ = VTH`, `IN− = V2_j` (en `ttt.ts` el modelo usa `[V2_j, VTH]`, salida activa en bajo hacia −12 V cuando `V2_j < VTH`). Salida OC → 10 kΩ → `WIN_j`; `+5V → 10 kΩ → WIN_j`; BAT85 ánodo=GND, cátodo=`WIN_j`.
   - *Prueba*: si una `V2_j` es alta, `WIN_j ≈ +5 V`; si está por debajo de `VTH`, `WIN_j ≈ −0.25..−0.30 V` (seguro para 74HC gracias al BAT85).
6. **Codificador de prioridad (`TTT_Priority9`, 4× 74HC00 + 4× 74HC04)** e integración final.

---

## 4. Calibración de los 545 trimpots y 29 `Rbal`

1. **`Rbal` fijos primero**: suelda las 29 resistencias E96 1% de `rbal.csv` entre el pin indicado (`IN+` o `IN−`) y `GND`.
2. **Trimpots como reóstatos**: une cursor (2) con extremo (3). El extremo (1) va a la señal de entrada (`X_j`, `O_j`, `H_h` o `+5V`); el cursor unido (2+3) va al pin del TL074 listado en `trimpots.csv`.
3. **Ajuste sin CI insertados** (o en zócalo de prueba antes de soldar al bus de entrada): mide entre entrada y pin del TL074 con un multímetro de 4½ dígitos y ajusta al valor en Ω de `trimpots.csv` (±1% es suficiente).
   - Distribución: **297× 10 kΩ** (Bourns 3296W-1-103) y **248× 100 kΩ** (Bourns 3296W-1-104).
   - Rango útil de ajuste en el modelo: `R(k) = R_min + (R_max − R_min)·(0.005 + 0.0099·k)` (`50 Ω..10 kΩ` y `500 Ω..100 kΩ`).

---

## 5. Prueba de aceptación completa (tablero vacío tras encendido)

Valores medidos en el motor SPICE real con tolerancias nominales (tolerancia práctica en mesa: ±0.15 V en analógico):

| Medición | Valor esperado (tablero vacío) |
|---|---|
| `X_0..8`, `O_0..8` | 0 V (todos los LEDs apagados) |
| `V2_8` (máximo logit) | **≈ +1.19 V** |
| `V2_4` / `V2_6` / `V2_2` | +1.08 V / +0.58 V / +0.33 V |
| `VMAX` | **≈ +0.62 V** |
| `VTH` | **≈ +0.04 V** |
| `WIN_2, WIN_4, WIN_6, WIN_8` | ≈ +5 V (dentro de ventana) |
| `WIN_0,1,3,5,7` | ≈ −0.21 V a −0.30 V |
| `CAND_2,4,6,8` | +5 V |
| **`SEL_2`** | **+5 V**; `SEL_0,1,3,4,5,6,7,8` = **0 V** (one-hot estricto) |

Al pulsar **`AI_MOVE`** con `AI_IS_X = +5 V`: la IA coloca X en la **casilla 2** (esquina superior derecha, índices 0-based: `0 1 2 / 3 4 5 / 6 7 8`). Si el humano (O) abre en esquina 0 cuando la IA es O, la IA **debe** responder en el **centro (4)**.

---

## 6. Cómo se juega

- **Selector `AI_IS_X`** (SPDT): `+5 V` = la IA juega con **X** (verde); `GND` = la IA juega con **O** (rojo). Mantén fijo el lado durante una partida.
- **Turno del humano**: pulsa el botón de una casilla vacía. Solo se registrará para el color contrario a la IA y si `LOCK = 0`.
- **Turno de la IA**: pulsa **`AI_MOVE`**. La red analógica ya tiene calculada su jugada continuamente; el flanco de `MCLK` enclava únicamente la casilla `SEL_j` activa.
- **Fin**: LED `WIN_X` o `WIN_O`, o tablero lleno (`FULL`) → `LOCK = 1`. Pulsa **`RESET`** para nueva partida.

---

## 7. Diagnóstico de fallas

| Síntoma | Causa probable | Corrección |
|---|---|---|
| `WIN_j` se queda en ~2.5 V y la prioridad falla | LM339 alimentado a GND en vez de −12 V, o falta BAT85 | Alimenta LM339 pin 3 = +12 V, pin 12 = −12 V; verifica BAT85 (ánodo=GND) |
| En un pulso de `AI_MOVE` se marcan varias O/X seguidas | Reloj con compuerta combinacional o `MCLK` sin retardo | Usa la topología síncrona `D = Q OR EN` y `MCLK` global con 4 inversores de retardo |
| Jugadas casi siempre buenas pero falla con 4+ casillas ocupadas | `H_h` sin buffer (retroinyección desde L2 saturada) o falta `G_OCC` en `Rbal` de L2 | Verifica los 20 seguidores TL074 de `H` y los valores `Rbal` de `rbal.csv` |
| Error sistemático proporcional a la suma de entradas positivas | `Rbal` de 5% E24 o en el lado equivocado | Usa E96 1% exacto en el lado indicado en `rbal.csv` |
| Al encender quedan LEDs de celdas encendidos al azar | Falta el capacitor `CRST` de 100 nF en `RESET_BAR` | Añade `CRST` (100 nF a GND) + `RST_PU` (10 kΩ a +5 V) |
| Un botón registra doble o dispara al soltar | Antirrebote insuficiente | Verifica 1 µF + 1 kΩ + 4.7 kΩ y los **dos** inversores 74HC14 en cascada |
| TL074 caliente o salida clavada en riel opuesto | Inversión de fase por entrada fuera de rango común o `V+`/`V−` invertidos | Verifica clamps BAT85 en L2, continuidad de `Rf` y pines 4/11 |

---

## 8. Archivos incluidos en este paquete

- `BOM.md` / `BOM.csv` — lista de compra exacta (84 CI, 545 trimpots, 149 resistencias, etc.).
- `trimpots.md` / `trimpots.csv` — los 545 ajustes agrupados por CI y pin.
- `rbal.csv` — las 29 resistencias de balance E96 con pin exacto.
- `dip-pinout.md` — cableado pin por pin de los **84** encapsulados DIP-14 (`U1..U84`).
- `passives-wiring.csv` — conexión nodo a nodo de todas las R, C, diodos y LEDs.
- `ttt-playable.cir.xml` — esquemático completo jugable para CircuitJS1 (`routingVerified=true`).
- `ttt-analog-core.cir.xml` — banco de pruebas del núcleo analógico con entradas lógicas `X_j`/`O_j`.

*English version: see `build-guide.en.md`. Auditoría matemática: `passed=true`, estados=4520.*
