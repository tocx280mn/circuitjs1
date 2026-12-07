# circuitjs1-mcp — Servidor MCP para CircuitJS1 + Tres en Raya Neuronal Analógico

[English below](#english) · **Guía de construcción del hardware**: [`../docs/ttt/guia-construccion.es.md`](../docs/ttt/guia-construccion.es.md)

Servidor **Model Context Protocol (MCP)** por stdio que ejecuta el **motor real de CircuitJS1** (MNA + Newton-Raphson con paso de tiempo adaptativo y modelos no lineales de diodos, op-amps, comparadores y lógica 74HC) en Node.js sin navegador. Permite a un agente (Claude Desktop, VS Code/Copilot, Cursor, etc.):

1. **Construir esquemáticos auto-colocados y auto-ruteados** desde un netlist con CI DIP reales, verificando isomorfismo red↔nodo en una instancia limpia del motor.
2. **Simular y sondear** circuitos analógicos/digitales con acciones temporizadas deterministas.
3. **Sintetizar chips lógicos personalizados** (expresiones booleanas o tablas de verdad con *don't-cares* → Quine-McCluskey + Petrick exacto → NAND2/NOT en 74HC00/74HC04, `<ccm>` + `<clm>`, verificación exhaustiva de los $2^N$ vectores en el motor y pinout DIP-14).
4. **Auditar constructibilidad real**: BOM, desacoplo, entradas CMOS flotantes, rieles de alimentación, valores E24/E96.
5. **Generar, verificar en SPICE y documentar** un **Tres en Raya (Gato) neuronal 100% analógico invencible** (545 trimpots, 13× TL074CN, 3× LM339N, 68× 74HC, 30× 1N4148, 45× BAT85 — sin MCU/FPGA/ROM).

---

## Instalación y configuración

Requisitos: **Node.js ≥ 20** (probado en Node 22).

```bash
cd mcp
npm install
npm run build      # typecheck estricto (tsc --noEmit)
npm test           # 22 pruebas (~75 s, incluye 24 tableros SPICE + partida completa jugable)
npm run test:full  # igual pero con 64 tableros SPICE en el núcleo
npm run demo       # demo cliente MCP en memoria
npm run docs:ttt   # regenera ../docs/ttt/ (guías ES/EN, BOM, 545 trimpots, 84 DIP pinouts, XML)
```

### Claude Desktop / Cursor (`mcp.json`)

Usa rutas **absolutas** al repo clonado:

```json
{
  "mcpServers": {
    "circuitjs1": {
      "command": "node",
      "args": ["/ruta/absoluta/circuitjs1/mcp/bin/circuitjs1-mcp.mjs"]
    }
  }
}
```

Alternativa sin el shim `bin`:
`"command": "npx"`, `"args": ["--prefix", "/ruta/absoluta/circuitjs1/mcp", "tsx", "/ruta/absoluta/circuitjs1/mcp/src/server.ts"]`

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "circuitjs1": {
      "type": "stdio",
      "command": "node",
      "args": ["${workspaceFolder}/mcp/bin/circuitjs1-mcp.mjs"]
    }
  }
}
```

> **Nota stdio**: `stdout` transporta exclusivamente JSON-RPC. Todo diagnóstico del motor va a `stderr`.

---

## Herramientas MCP (20)

### Motor de simulación (sesiones con LRU de 12 circuitos)
| Herramienta | Propósito |
|---|---|
| `load_circuit` | Carga XML nativo `<cir>` o dump de texto legado `$ 1 ...` en una sesión (`default` por omisión). |
| `list_controls` | Lista entradas lógicas, interruptores, pulsadores y pots con su etiqueta eléctrica resuelta por `CircuitNode`. |
| `set_input` | Fija un `LogicInputElm` en `0`/`1` (`false`/`true`). |
| `set_switch` | `closed: true` = cerrado/pulsado (`position=0`); `closed: false` = abierto (`position=1`). |
| `set_pot` | Ajusta un `PotElm` en `[0,1]` al detente del slider (`R1 = maxR·po`). |
| `simulate` | Transitorio determinista con `duration`, `samples`, `probes` (`"OUT"`, `"node:3"`, `"pot:P1"`, `"led:0"`) y `actions` (`setInput`, `setSwitch`, `toggleSwitch`, `pulse`). |
| `read_probe` | Lee valores instantáneos sin avanzar el tiempo. |
| `analyze_circuit` | Diagnóstico MNA (pines abiertos, malas conexiones, `stopMessage`) + auditoría `buildRealWorldReport` (BOM e issues de hardware). |
| `export_xml` | Serializa la sesión actual a XML nativo abrible en CircuitJS1. |

### Constructor, validador, sintetizador y partes
| Herramienta | Propósito |
|---|---|
| `build_from_netlist` | Coloca y rutea esquemáticos (Prim-MST por fanout ascendente + A* 16 px con reintento `wideBounds` + `LabeledNodeElm` para buses >8 pines). Rechaza solapes de pines (`PLACEMENT_PIN_OVERLAP`), cortos de cobre (`ROUTING_PIN_SHORT`), nombres inválidos (`X_undefined`) y redes de 1 pin salvo `allowSinglePinNets`. |
| `validate_chip_models` | Valida `<ccm>` contra `CirSim.xmlDumpTypeMap`: tags desconocidos (p. ej. `AnalogSwitch` en vez de `as`), `LabeledNodeElm` dentro de `<ccm>`, aridad de `nn`, `<ext>` duplicados/sin usar y `sx`/`sy` insuficientes. |
| `synthesize_logic_chip` | Sintetiza SOP mínima en 74HC00/74HC04, verifica todos los vectores en el motor y devuelve pinout DIP-14 + `<ccm>`/`<clm>` (+ esquema plano opcional). |
| `lookup_parts` | Consulta los 24 CI DIP reales, redondea Ω a E24/E96 y parsea valores ingenieriles (`"4.7k"`, `"100n"`). |

### Tres en Raya neuronal analógico (TTT)
| Herramienta | Propósito |
|---|---|
| `ttt_verify_weights` | Auditoría exhaustiva: 4,520 estados legales × 5 `Vf` (`0.50..0.68 V`) con KCL E96 + DFS minimax completo como X y como O. |
| `ttt_predict` | Evalúa la red física cuantizada en un tablero (`0`=vacío, `1`=X, `-1`=O) y la compara con minimax exacto. |
| `ttt_generate_core` | Genera y carga en sesión el banco de pruebas del núcleo analógico (`routingVerified=true`). |
| `ttt_generate_playable` | Genera y carga la placa jugable completa (botones antirrebote 74HC14, POR+RESET, celdas 74HC74 síncronas `MCLK`, `LOCK` por victoria/empate, núcleo analógico + WTA + prioridad). |
| `ttt_hardware_tables` | Tablas exactas derivadas del netlist: BOM, 84 DIP-14 pin a pin, 545 trimpots con IC/pin, 29 `Rbal` E96, cableado de pasivos/diodos. |
| `ttt_verify_spice` | Juega N tableros (7–128) en el motor SPICE no lineal real usando el `Vf` medido del WTA en cada tablero. |
| `ttt_export_docs` | Escribe los 11 artefactos de documentación y esquemáticos en `docs/ttt/`. |

**Recursos (4)**: `circuitjs://parts/ics`, `circuitjs://ttt/audit`, `circuitjs://ttt/guia-construccion.es.md`, `circuitjs://ttt/build-guide.en.md`.
**Prompts (2)**: `design-verified-circuit`, `build-analog-ttt`.

---

## Jugar en el navegador (sin MCP)

- Menú **Circuits → Tres en Raya (IA Analógica) → Tres en Raya — Jugar contra la IA** en la app (`ts/`), o abre `/?startCircuit=ttt-playable.xml`.
- O bien **File → Open File...** y selecciona `docs/ttt/ttt-playable.cir.xml`.
- El panel superior izquierdo incluye el teclado 3×3, el tablero de LEDs (verde=X, rojo=O, azul=jugada IA), `AI_IS_X`, `AI_MOVE`, `RST_SW` y LEDs de victoria/empate.

## Cómo jugar en la sesión `ttt_generate_playable`

1. `ttt_generate_playable` (sesión `default`) → `simulate` con `duration: 0.008, samples: 1, reset: true` (el RC `CRST` limpia todas las celdas al encender).
2. `set_input` `AI_IS_X = 0` (la IA juega **O**, el humano **X**; `1` = la IA juega **X**).
3. Turno humano en casilla `j`: `set_switch` `BTN_j` `closed: true` → `simulate` `5 ms` → `set_switch` `BTN_j` `closed: false` → `simulate` `15 ms` (descarga del antirrebote de 1 µF).
4. Lee `SEL_0..8` con `read_probe` (exactamente una en +5 V).
5. Turno IA: `set_switch` `AI_MOVE` `closed: true` → `simulate` `5 ms` → `AI_MOVE` `closed: false` → `simulate` `15 ms` (mismo pulsador antirrebote del hardware). El reloj síncrono `MCLK` enclava **una sola** casilla.
6. `RST_SW` (`closed: true` 3 ms, luego `false`) reinicia la partida.

---

## Reentrenamiento y exportación de pesos físicos (Python)

Los pesos entrenados viven en `mcp/data/ttt-physical-H20-backup.npz` (+ `.meta.json`) y se exportan a `mcp/data/ttt-weights.json`:

```bash
python3 -m venv /tmp/ttt-venv && /tmp/ttt-venv/bin/pip install numpy
/tmp/ttt-venv/bin/python tools/ttt/export_weights.py mcp/data/ttt-physical-H20-backup.npz
# (opcional, reentrenar desde cero; H=20 es necesario para invencibilidad)
/tmp/ttt-venv/bin/python tools/ttt/train_physical.py --H 20 --out mcp/data/ttt-physical-H20.npz
```

`export_weights.py` calcula `Rbal` E96 incluyendo la conductancia `G_OCC = 1/1kΩ` en capa 2, audita los 4,520 estados × 5 `Vf` + DFS + Monte Carlo y **sale con código 2** si alguna auditoría falla.

---

<a id="english"></a>
## English

**CircuitJS1 MCP server (stdio)** running the actual CircuitJS1 MNA + Newton-Raphson engine headlessly in Node.js, plus an exact schematic auto-builder/router, a Boolean → 74HC00/74HC04 chip synthesizer, real-world BOM/buildability auditing, and an **invincible 100% analog neural Tic-Tac-Toe** generator/verifier (no MCU/FPGA/ROM — 545 physical trimpot weights).

- **Full hardware build guide**: [`../docs/ttt/build-guide.en.md`](../docs/ttt/build-guide.en.md) · **Guía en español**: [`../docs/ttt/guia-construccion.es.md`](../docs/ttt/guia-construccion.es.md)
- **Quick start**: `cd mcp && npm install && npm test && npm run demo`
- **MCP config**: `command: "node"`, `args: ["/absolute/path/to/circuitjs1/mcp/bin/circuitjs1-mcp.mjs"]`
- **Capabilities**: 20 tools (simulation sessions, routed netlist builder with net↔node verification, strict `<ccm>` validator, Petrick-exact 74HC logic synthesizer, E24/E96 & DIP-14 parts lookup, TTT weight/SPICE verification, playable board generator, hardware tables & docs exporter), 4 resources, 2 prompts.
- **Verified results**: 4,520 decision states × 5 diode drops with 0 suboptimal moves, 0 losable minimax lines as X or O, 99.934% worst-case Monte Carlo at ±1% tolerances, 64/64 optimal boards in the real nonlinear SPICE engine, and a complete playable-board game with synchronous `MCLK` latching, double-corner trap defense, AI win, `LOCK`, POR and manual reset.
