# Lista de materiales (BOM) — Tres en Raya Neuronal Analógico

_Generado automáticamente desde el netlist físico verificado (`routingVerified=true`; el esquemático de simulación añade LEDs de pantalla/HUD que no forman parte de esta lista)._

**Totales**: 84 CI DIP-14 (13× TL074CN, 3× LM339N, 68× lógica 74HC), 545 trimpots multivuelta, 149 resistencias, 30× 1N4148, 45× BAT85, 20 LEDs.

| # | Componente | Cant. exacta | Compra sugerida | Notas |
|---:|---|---:|---:|---|
| 1 | TL074CN DIP-14 | 13 | 15 | 2x 100nF decoupling (pin V+ to GND and pin V- to GND) |
| 2 | LM339N DIP-14 | 3 | 4 | 2x 100nF decoupling (pin V+ to GND and pin V- to GND) |
| 3 | 74HC74 DIP-14 | 9 | 10 | 1x 100nF decoupling (pin 14 to pin 7) |
| 4 | 74HC11 DIP-14 | 13 | 15 | 1x 100nF decoupling (pin 14 to pin 7) |
| 5 | 74HC08 DIP-14 | 12 | 14 | 1x 100nF decoupling (pin 14 to pin 7) |
| 6 | 74HC32 DIP-14 | 18 | 20 | 1x 100nF decoupling (pin 14 to pin 7) |
| 7 | 74HC04 DIP-14 | 8 | 9 | 1x 100nF decoupling (pin 14 to pin 7) |
| 8 | 74HC14 DIP-14 | 4 | 5 | 1x 100nF decoupling (pin 14 to pin 7) |
| 9 | 74HC00 DIP-14 | 4 | 5 | 1x 100nF decoupling (pin 14 to pin 7) |
| 10 | Bourns 3296W-1-103 10k 25-turn trimpot | 297 | 327 | Rheostat mode: jumper wiper (pin 2) to pin 3; measure pins 1-2 with DMM, power OFF |
| 11 | Bourns 3296W-1-104 100k 25-turn trimpot | 248 | 273 | Rheostat mode: jumper wiper (pin 2) to pin 3; measure pins 1-2 with DMM, power OFF |
| 12 | Resistor 267 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 13 | Resistor 324 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 14 | Resistor 330 Ω 1% metal-film | 20 | 22 | LED series; LED current limit |
| 15 | Resistor 464 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 16 | Resistor 511 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 17 | Resistor 523 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 18 | Resistor 549 Ω 1% metal-film (E96) | 2 | 3 | Rbal gain/bias balance (E96 1%) |
| 19 | Resistor 590 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 20 | Resistor 619 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 21 | Resistor 634 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 22 | Resistor 665 Ω 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 23 | Resistor 787 Ω 1% metal-film (E96) | 2 | 3 | Rbal gain/bias balance (E96 1%) |
| 24 | Resistor 845 Ω 1% metal-film (E96) | 3 | 4 | Rbal gain/bias balance (E96 1%) |
| 25 | Resistor 887 Ω 1% metal-film (E96) | 2 | 3 | Rbal gain/bias balance (E96 1%) |
| 26 | Resistor 909 Ω 1% metal-film (E96) | 2 | 3 | Rbal gain/bias balance (E96 1%) |
| 27 | Resistor 931 Ω 1% metal-film (E96) | 2 | 3 | Rbal gain/bias balance (E96 1%) |
| 28 | Resistor 1 kΩ 1% metal-film (E96) | 40 | 44 | Button RC series; Reset cap discharge limit; AI_MOVE RC series; Rf1 feedback |
| 29 | Resistor 1.02 kΩ 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 30 | Resistor 1.05 kΩ 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 31 | Resistor 1.15 kΩ 1% metal-film (E96) | 2 | 3 | Rbal gain/bias balance (E96 1%) |
| 32 | Resistor 1.21 kΩ 1% metal-film (E96) | 1 | 2 | Rbal gain/bias balance (E96 1%) |
| 33 | Resistor 1.24 kΩ 1% metal-film (E96) | 2 | 3 | Rbal gain/bias balance (E96 1%) |
| 34 | Resistor 4.7 kΩ 1% metal-film | 30 | 33 | Button pull-down; AI_MOVE pull-down; ReLU pull-down |
| 35 | Resistor 10 kΩ 1% metal-film (E96) | 28 | 31 | Power-on /CLR pull-up; Rf2 feedback; LM339 OC isolation; WIN pull-up to +5V |
| 36 | Resistor 22 kΩ 1% metal-film | 2 | 3 | WTA diode-OR pull-down to -12V |
| 37 | 1N4148 small-signal diode (single batch) | 30 | 33 | ReLU half-wave; WTA max / threshold drop |
| 38 | BAT85 Schottky diode | 45 | 50 | Symmetric op-amp input anti-backfeed clamp; WIN negative clamp (74HC protection) |
| 39 | Capacitor 100nF X7R ceramic | 101 | 107 | 1x power-on reset (CRST) + 2 per analog DIP (V+/V-) + 1 per logic DIP |
| 40 | Capacitor 1uF film/X7R (>=16V) | 10 | 11 | Debounce on 9 cell buttons + AI_MOVE button |
| 41 | Capacitor 10uF / 25V electrolytic | 6 | 7 | Bulk decoupling at +12V, -12V, +5V entry points (2 each) |
| 42 | LED 3mm/5mm green | 10 | 11 | 9 cell X indicators + WIN_X status |
| 43 | LED 3mm/5mm red | 10 | 11 | 9 cell O indicators + WIN_O status |
| 44 | Momentary NO pushbutton | 11 | 12 | 9 cell buttons (SW0..SW8) + RESET + AI_MOVE |
| 45 | SPDT toggle switch | 1 | 2 | AI_IS_X: common to AI_IS_X net, throws to +5V (AI=X) and GND (AI=O) |
| 46 | L7805 +5V regulator (TO-220) + heatsink | 1 | 2 | +12V -> +5V for 74HC logic, bias pots and LEDs; 100nF in + 10uF out |
| 47 | Regulated dual supply +12V / -12V (>= 500 mA/rail) | 1 | 2 | Common star GND. NEVER tie -12V to GND. |

## Notas de compra (México / distribuidores internacionales)
- **TL074CN / LM339N / SN74HCxxN**: sufijo `N` = encapsulado PDIP-14 de 0.3" (7.62 mm entre hileras). No comprar `D`/`SOIC` salvo que uses adaptadores SMD→DIP.
- **Trimpots Bourns 3296W**: `3296W-1-103LF` = 10 kΩ (297 pzas), `3296W-1-104LF` = 100 kΩ (248 pzas), 25 vueltas, paso 2.54 mm. Son el corazón de la red: evita potenciómetros de 1 vuelta de carbón.
- **Resistencias E96 (1%)**: todas las `Rbal`, `Rf1 (1 kΩ)`, `Rf2 (10 kΩ)` y `1 kΩ` deben ser de película metálica al 1%. Los valores E24 al 5% alteran la ganancia diferencial y producen jugadas subóptimas.
- **Diodos 1N4148**: compra los 30 del mismo lote/fabricante para que su caída `Vf` siga la misma curva térmica (verificado óptimo para `Vf ∈ [0.50, 0.68] V`).
- **Protoboard vs PCB**: con 84 CI y 545 trimpots, una sola protoboard no basta. Se recomienda PCB de 2 capas o módulos en placa perforada (perfboard): 10 módulos de capa 1 (2 neuronas por TL074), 3 módulos de capa 2, 1 módulo WTA+LM339, 1 módulo de tablero/botones y 1 backplane de alimentación/redes.
