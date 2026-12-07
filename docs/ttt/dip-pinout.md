# Mapa de cableado pin a pin — 84 CI DIP-14

Todos los CI son **DIP-14** vistos desde arriba con la muesca hacia arriba: pin 1 abajo a la izquierda, pin 7 arriba a la izquierda (`GND` en 74HC), pin 8 arriba a la derecha, pin 14 abajo a la derecha (`+5V` en 74HC).

- **TL074CN**: pin 4 = `+12V`, pin 11 = `−12V`. Coloca 100 nF de pin 4 a GND y 100 nF de pin 11 a GND a <2 cm.
- **LM339N**: pin 3 = `+12V`, pin 12 = `−12V` (**obligatorio**: las entradas bajan hasta −10.5 V; alimentarlo a GND lo destruye o bloquea).
- **74HCxx**: pin 14 = `+5V`, pin 7 = `GND`. 100 nF entre pin 14 y pin 7 en cada CI.
- Nodos internos con formato `BLOQUE.senal` son cables locales dentro de ese bloque (p. ej. `CELL_0.EN_X`); los nombres sin punto (`X_0`, `H_3`, `MCLK`, `WIN_2`, `+5V`, `GND`) son redes globales.

## Amplificadores operacionales TL074CN (U1–U13)

### U1 — TL074CN

A: L1 summer H0 (V1) (HN0); B: ReLU follower H0 buffer (HN0); C: L1 summer H1 (V1) (HN1); D: ReLU follower H1 buffer (HN1)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_0` | 14 | `HN1.24` |
| 2 | `HN0.INM` | 13 | `HN1.24` |
| 3 | `HN0.INP` | 12 | `HN1.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN0.HRAW` | 10 | `HN1.INP` |
| 6 | `HN0.24` | 9 | `HN1.INM` |
| 7 | `HN0.24` | 8 | `V1_1` |

### U2 — TL074CN

A: L1 summer H2 (V1) (HN2); B: ReLU follower H2 buffer (HN2); C: L1 summer H3 (V1) (HN3); D: ReLU follower H3 buffer (HN3)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_2` | 14 | `HN3.24` |
| 2 | `HN2.INM` | 13 | `HN3.24` |
| 3 | `HN2.INP` | 12 | `HN3.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN2.HRAW` | 10 | `HN3.INP` |
| 6 | `HN2.23` | 9 | `HN3.INM` |
| 7 | `HN2.23` | 8 | `V1_3` |

### U3 — TL074CN

A: L1 summer H4 (V1) (HN4); B: ReLU follower H4 buffer (HN4); C: L1 summer H5 (V1) (HN5); D: ReLU follower H5 buffer (HN5)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_4` | 14 | `HN5.24` |
| 2 | `HN4.INM` | 13 | `HN5.24` |
| 3 | `HN4.INP` | 12 | `HN5.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN4.HRAW` | 10 | `HN5.INP` |
| 6 | `HN4.23` | 9 | `HN5.INM` |
| 7 | `HN4.23` | 8 | `V1_5` |

### U4 — TL074CN

A: L1 summer H6 (V1) (HN6); B: ReLU follower H6 buffer (HN6); C: L1 summer H7 (V1) (HN7); D: ReLU follower H7 buffer (HN7)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_6` | 14 | `HN7.22` |
| 2 | `HN6.INM` | 13 | `HN7.22` |
| 3 | `HN6.INP` | 12 | `HN7.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN6.HRAW` | 10 | `HN7.INP` |
| 6 | `HN6.21` | 9 | `HN7.INM` |
| 7 | `HN6.21` | 8 | `V1_7` |

### U5 — TL074CN

A: L1 summer H8 (V1) (HN8); B: ReLU follower H8 buffer (HN8); C: L1 summer H9 (V1) (HN9); D: ReLU follower H9 buffer (HN9)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_8` | 14 | `HN9.24` |
| 2 | `HN8.INM` | 13 | `HN9.24` |
| 3 | `HN8.INP` | 12 | `HN9.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN8.HRAW` | 10 | `HN9.INP` |
| 6 | `HN8.22` | 9 | `HN9.INM` |
| 7 | `HN8.22` | 8 | `V1_9` |

### U6 — TL074CN

A: L1 summer H10 (V1) (HN10); B: ReLU follower H10 buffer (HN10); C: L1 summer H11 (V1) (HN11); D: ReLU follower H11 buffer (HN11)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_10` | 14 | `HN11.23` |
| 2 | `HN10.INM` | 13 | `HN11.23` |
| 3 | `HN10.INP` | 12 | `HN11.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN10.HRAW` | 10 | `HN11.INP` |
| 6 | `HN10.23` | 9 | `HN11.INM` |
| 7 | `HN10.23` | 8 | `V1_11` |

### U7 — TL074CN

A: L1 summer H12 (V1) (HN12); B: ReLU follower H12 buffer (HN12); C: L1 summer H13 (V1) (HN13); D: ReLU follower H13 buffer (HN13)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_12` | 14 | `HN13.24` |
| 2 | `HN12.INM` | 13 | `HN13.24` |
| 3 | `HN12.INP` | 12 | `HN13.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN12.HRAW` | 10 | `HN13.INP` |
| 6 | `HN12.24` | 9 | `HN13.INM` |
| 7 | `HN12.24` | 8 | `V1_13` |

### U8 — TL074CN

A: L1 summer H14 (V1) (HN14); B: ReLU follower H14 buffer (HN14); C: L1 summer H15 (V1) (HN15); D: ReLU follower H15 buffer (HN15)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_14` | 14 | `HN15.24` |
| 2 | `HN14.INM` | 13 | `HN15.24` |
| 3 | `HN14.INP` | 12 | `HN15.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN14.HRAW` | 10 | `HN15.INP` |
| 6 | `HN14.24` | 9 | `HN15.INM` |
| 7 | `HN14.24` | 8 | `V1_15` |

### U9 — TL074CN

A: L1 summer H16 (V1) (HN16); B: ReLU follower H16 buffer (HN16); C: L1 summer H17 (V1) (HN17); D: ReLU follower H17 buffer (HN17)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_16` | 14 | `HN17.24` |
| 2 | `HN16.INM` | 13 | `HN17.24` |
| 3 | `HN16.INP` | 12 | `HN17.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN16.HRAW` | 10 | `HN17.INP` |
| 6 | `HN16.22` | 9 | `HN17.INM` |
| 7 | `HN16.22` | 8 | `V1_17` |

### U10 — TL074CN

A: L1 summer H18 (V1) (HN18); B: ReLU follower H18 buffer (HN18); C: L1 summer H19 (V1) (HN19); D: ReLU follower H19 buffer (HN19)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V1_18` | 14 | `HN19.24` |
| 2 | `HN18.INM` | 13 | `HN19.24` |
| 3 | `HN18.INP` | 12 | `HN19.HRAW` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `HN18.HRAW` | 10 | `HN19.INP` |
| 6 | `HN18.24` | 9 | `HN19.INM` |
| 7 | `HN18.24` | 8 | `V1_19` |

### U11 — TL074CN

A: L2 summer OUT0 (V2) (OUT0); B: L2 summer OUT1 (V2) (OUT1); C: L2 summer OUT2 (V2) (OUT2); D: L2 summer OUT3 (V2) (OUT3)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V2_0` | 14 | `V2_3` |
| 2 | `OUT0.INM` | 13 | `OUT3.INM` |
| 3 | `OUT0.INP` | 12 | `OUT3.INP` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `OUT1.INP` | 10 | `OUT2.INP` |
| 6 | `OUT1.INM` | 9 | `OUT2.INM` |
| 7 | `V2_1` | 8 | `V2_2` |

### U12 — TL074CN

A: L2 summer OUT4 (V2) (OUT4); B: L2 summer OUT5 (V2) (OUT5); C: L2 summer OUT6 (V2) (OUT6); D: L2 summer OUT7 (V2) (OUT7)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V2_4` | 14 | `V2_7` |
| 2 | `OUT4.INM` | 13 | `OUT7.INM` |
| 3 | `OUT4.INP` | 12 | `OUT7.INP` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `OUT5.INP` | 10 | `OUT6.INP` |
| 6 | `OUT5.INM` | 9 | `OUT6.INM` |
| 7 | `V2_5` | 8 | `V2_6` |

### U13 — TL074CN

A: L2 summer OUT8 (V2) (OUT8); B: VMAX buffer follower (WTA); C: VTH buffer follower (WTA)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `V2_8` | 14 | `NC` |
| 2 | `OUT8.INM` | 13 | `SPARE_FB_13` |
| 3 | `OUT8.INP` | 12 | `GND` |
| 4 | `+12V` | 11 | `-12V` |
| 5 | `VMAX_RAW` | 10 | `WTA.VTH_RAW` |
| 6 | `VMAX` | 9 | `VTH` |
| 7 | `VMAX` | 8 | `VTH` |

## Comparadores LM339N ±12 V (U14–U16)

### U14 — LM339N

A: LM339 ch 0: WIN_0 = (V2_0 >= VTH) (WTA); B: LM339 ch 1: WIN_1 = (V2_1 >= VTH) (WTA); C: LM339 ch 2: WIN_2 = (V2_2 >= VTH) (WTA); D: LM339 ch 3: WIN_3 = (V2_3 >= VTH) (WTA)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WTA.OC_1` | 14 | `WTA.OC_2` |
| 2 | `WTA.OC_0` | 13 | `WTA.OC_3` |
| 3 | `+12V` | 12 | `-12V` |
| 4 | `V2_0` | 11 | `VTH` |
| 5 | `VTH` | 10 | `V2_3` |
| 6 | `V2_1` | 9 | `VTH` |
| 7 | `VTH` | 8 | `V2_2` |

### U15 — LM339N

A: LM339 ch 4: WIN_4 = (V2_4 >= VTH) (WTA); B: LM339 ch 5: WIN_5 = (V2_5 >= VTH) (WTA); C: LM339 ch 6: WIN_6 = (V2_6 >= VTH) (WTA); D: LM339 ch 7: WIN_7 = (V2_7 >= VTH) (WTA)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WTA.OC_5` | 14 | `WTA.OC_6` |
| 2 | `WTA.OC_4` | 13 | `WTA.OC_7` |
| 3 | `+12V` | 12 | `-12V` |
| 4 | `V2_4` | 11 | `VTH` |
| 5 | `VTH` | 10 | `V2_7` |
| 6 | `V2_5` | 9 | `VTH` |
| 7 | `VTH` | 8 | `V2_6` |

### U16 — LM339N

A: LM339 ch 8: WIN_8 = (V2_8 >= VTH) (WTA)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `NC` | 14 | `NC` |
| 2 | `WTA.OC_8` | 13 | `NC` |
| 3 | `+12V` | 12 | `-12V` |
| 4 | `V2_8` | 11 | `GND` |
| 5 | `VTH` | 10 | `+5V` |
| 6 | `+5V` | 9 | `GND` |
| 7 | `GND` | 8 | `+5V` |

## Lógica de tablero, control, WTA y candidatos (60 CI)

### U17 — 74HC74

1: Cell state latch (CELL_0); 2: Cell state latch (CELL_0)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_0.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_0.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_0` | 10 | `+5V` |
| 6 | `CELL_0.NQ_X` | 9 | `O_0` |
| 7 | `GND` | 8 | `CELL_0.NQ_O` |

### U18 — 74HC74

1: Cell state latch (CELL_1); 2: Cell state latch (CELL_1)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_1.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_1.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_1` | 10 | `+5V` |
| 6 | `CELL_1.NQ_X` | 9 | `O_1` |
| 7 | `GND` | 8 | `CELL_1.NQ_O` |

### U19 — 74HC74

1: Cell state latch (CELL_2); 2: Cell state latch (CELL_2)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_2.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_2.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_2` | 10 | `+5V` |
| 6 | `CELL_2.NQ_X` | 9 | `O_2` |
| 7 | `GND` | 8 | `CELL_2.NQ_O` |

### U20 — 74HC74

1: Cell state latch (CELL_3); 2: Cell state latch (CELL_3)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_3.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_3.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_3` | 10 | `+5V` |
| 6 | `CELL_3.NQ_X` | 9 | `O_3` |
| 7 | `GND` | 8 | `CELL_3.NQ_O` |

### U21 — 74HC74

1: Cell state latch (CELL_4); 2: Cell state latch (CELL_4)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_4.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_4.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_4` | 10 | `+5V` |
| 6 | `CELL_4.NQ_X` | 9 | `O_4` |
| 7 | `GND` | 8 | `CELL_4.NQ_O` |

### U22 — 74HC74

1: Cell state latch (CELL_5); 2: Cell state latch (CELL_5)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_5.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_5.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_5` | 10 | `+5V` |
| 6 | `CELL_5.NQ_X` | 9 | `O_5` |
| 7 | `GND` | 8 | `CELL_5.NQ_O` |

### U23 — 74HC74

1: Cell state latch (CELL_6); 2: Cell state latch (CELL_6)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_6.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_6.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_6` | 10 | `+5V` |
| 6 | `CELL_6.NQ_X` | 9 | `O_6` |
| 7 | `GND` | 8 | `CELL_6.NQ_O` |

### U24 — 74HC74

1: Cell state latch (CELL_7); 2: Cell state latch (CELL_7)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_7.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_7.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_7` | 10 | `+5V` |
| 6 | `CELL_7.NQ_X` | 9 | `O_7` |
| 7 | `GND` | 8 | `CELL_7.NQ_O` |

### U25 — 74HC74

1: Cell state latch (CELL_8); 2: Cell state latch (CELL_8)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `RESET_BAR` | 14 | `+5V` |
| 2 | `CELL_8.D_X` | 13 | `RESET_BAR` |
| 3 | `MCLK` | 12 | `CELL_8.D_O` |
| 4 | `+5V` | 11 | `MCLK` |
| 5 | `X_8` | 10 | `+5V` |
| 6 | `CELL_8.NQ_X` | 9 | `O_8` |
| 7 | `GND` | 8 | `CELL_8.NQ_O` |

### U26 — 74HC11

A: AND3 (CELL_0); B: AND3 (CELL_0); C: AND3 (CELL_1)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `SET_X_0` | 14 | `+5V` |
| 2 | `CELL_0.NQ_O` | 13 | `CELL_0.NLOCK` |
| 3 | `SET_O_0` | 12 | `CELL_0.EN_X` |
| 4 | `CELL_0.NQ_X` | 11 | `CELL_1.NLOCK` |
| 5 | `CELL_0.NLOCK` | 10 | `CELL_1.NQ_O` |
| 6 | `CELL_0.EN_O` | 9 | `SET_X_1` |
| 7 | `GND` | 8 | `CELL_1.EN_X` |

### U27 — 74HC11

A: AND3 (CELL_1); B: AND3 (CELL_2); C: AND3 (CELL_2)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `SET_O_1` | 14 | `+5V` |
| 2 | `CELL_1.NQ_X` | 13 | `CELL_1.NLOCK` |
| 3 | `SET_X_2` | 12 | `CELL_1.EN_O` |
| 4 | `CELL_2.NQ_O` | 11 | `CELL_2.NLOCK` |
| 5 | `CELL_2.NLOCK` | 10 | `CELL_2.NQ_X` |
| 6 | `CELL_2.EN_X` | 9 | `SET_O_2` |
| 7 | `GND` | 8 | `CELL_2.EN_O` |

### U28 — 74HC11

A: AND3 (CELL_3); B: AND3 (CELL_3); C: AND3 (CELL_4)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `SET_X_3` | 14 | `+5V` |
| 2 | `CELL_3.NQ_O` | 13 | `CELL_3.NLOCK` |
| 3 | `SET_O_3` | 12 | `CELL_3.EN_X` |
| 4 | `CELL_3.NQ_X` | 11 | `CELL_4.NLOCK` |
| 5 | `CELL_3.NLOCK` | 10 | `CELL_4.NQ_O` |
| 6 | `CELL_3.EN_O` | 9 | `SET_X_4` |
| 7 | `GND` | 8 | `CELL_4.EN_X` |

### U29 — 74HC11

A: AND3 (CELL_4); B: AND3 (CELL_5); C: AND3 (CELL_5)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `SET_O_4` | 14 | `+5V` |
| 2 | `CELL_4.NQ_X` | 13 | `CELL_4.NLOCK` |
| 3 | `SET_X_5` | 12 | `CELL_4.EN_O` |
| 4 | `CELL_5.NQ_O` | 11 | `CELL_5.NLOCK` |
| 5 | `CELL_5.NLOCK` | 10 | `CELL_5.NQ_X` |
| 6 | `CELL_5.EN_X` | 9 | `SET_O_5` |
| 7 | `GND` | 8 | `CELL_5.EN_O` |

### U30 — 74HC11

A: AND3 (CELL_6); B: AND3 (CELL_6); C: AND3 (CELL_7)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `SET_X_6` | 14 | `+5V` |
| 2 | `CELL_6.NQ_O` | 13 | `CELL_6.NLOCK` |
| 3 | `SET_O_6` | 12 | `CELL_6.EN_X` |
| 4 | `CELL_6.NQ_X` | 11 | `CELL_7.NLOCK` |
| 5 | `CELL_6.NLOCK` | 10 | `CELL_7.NQ_O` |
| 6 | `CELL_6.EN_O` | 9 | `SET_X_7` |
| 7 | `GND` | 8 | `CELL_7.EN_X` |

### U31 — 74HC11

A: AND3 (CELL_7); B: AND3 (CELL_8); C: AND3 (CELL_8)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `SET_O_7` | 14 | `+5V` |
| 2 | `CELL_7.NQ_X` | 13 | `CELL_7.NLOCK` |
| 3 | `SET_X_8` | 12 | `CELL_7.EN_O` |
| 4 | `CELL_8.NQ_O` | 11 | `CELL_8.NLOCK` |
| 5 | `CELL_8.NLOCK` | 10 | `CELL_8.NQ_X` |
| 6 | `CELL_8.EN_X` | 9 | `SET_O_8` |
| 7 | `GND` | 8 | `CELL_8.EN_O` |

### U32 — 74HC11

A: AND3 (WINDET); B: AND3 (WINDET); C: AND3 (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_0` | 14 | `+5V` |
| 2 | `X_1` | 13 | `X_2` |
| 3 | `O_0` | 12 | `WINDET.WX0` |
| 4 | `O_1` | 11 | `X_5` |
| 5 | `O_2` | 10 | `X_4` |
| 6 | `WINDET.WO0` | 9 | `X_3` |
| 7 | `GND` | 8 | `WINDET.WX1` |

### U33 — 74HC11

A: AND3 (WINDET); B: AND3 (WINDET); C: AND3 (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `O_3` | 14 | `+5V` |
| 2 | `O_4` | 13 | `O_5` |
| 3 | `X_6` | 12 | `WINDET.WO1` |
| 4 | `X_7` | 11 | `O_8` |
| 5 | `X_8` | 10 | `O_7` |
| 6 | `WINDET.WX2` | 9 | `O_6` |
| 7 | `GND` | 8 | `WINDET.WO2` |

### U34 — 74HC11

A: AND3 (WINDET); B: AND3 (WINDET); C: AND3 (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_0` | 14 | `+5V` |
| 2 | `X_3` | 13 | `X_6` |
| 3 | `O_0` | 12 | `WINDET.WX3` |
| 4 | `O_3` | 11 | `X_7` |
| 5 | `O_6` | 10 | `X_4` |
| 6 | `WINDET.WO3` | 9 | `X_1` |
| 7 | `GND` | 8 | `WINDET.WX4` |

### U35 — 74HC11

A: AND3 (WINDET); B: AND3 (WINDET); C: AND3 (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `O_1` | 14 | `+5V` |
| 2 | `O_4` | 13 | `O_7` |
| 3 | `X_2` | 12 | `WINDET.WO4` |
| 4 | `X_5` | 11 | `O_8` |
| 5 | `X_8` | 10 | `O_5` |
| 6 | `WINDET.WX5` | 9 | `O_2` |
| 7 | `GND` | 8 | `WINDET.WO5` |

### U36 — 74HC11

A: AND3 (WINDET); B: AND3 (WINDET); C: AND3 (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_0` | 14 | `+5V` |
| 2 | `X_4` | 13 | `X_8` |
| 3 | `O_0` | 12 | `WINDET.WX6` |
| 4 | `O_4` | 11 | `X_6` |
| 5 | `O_8` | 10 | `X_4` |
| 6 | `WINDET.WO6` | 9 | `X_2` |
| 7 | `GND` | 8 | `WINDET.WX7` |

### U37 — 74HC11

A: AND3 (WINDET); B: AND3 (tree for FULL) (WINDET); C: AND3 (tree for FULL) (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `O_2` | 14 | `+5V` |
| 2 | `O_4` | 13 | `O_6` |
| 3 | `OCC_0` | 12 | `WINDET.WO7` |
| 4 | `OCC_1` | 11 | `OCC_5` |
| 5 | `OCC_2` | 10 | `OCC_4` |
| 6 | `WINDET.AND48_0` | 9 | `OCC_3` |
| 7 | `GND` | 8 | `WINDET.AND48_1` |

### U38 — 74HC11

A: AND3 (tree for FULL) (WINDET); B: AND3 (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `OCC_6` | 14 | `+5V` |
| 2 | `OCC_7` | 13 | `OCC_8` |
| 3 | `WINDET.AND48_0` | 12 | `WINDET.AND48_2` |
| 4 | `WINDET.AND48_1` | 11 | `GND` |
| 5 | `WINDET.AND48_2` | 10 | `GND` |
| 6 | `FULL` | 9 | `GND` |
| 7 | `GND` | 8 | `NC` |

### U39 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `AI_IS_X` | 14 | `+5V` |
| 2 | `AI_PULSE` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.GO_X` | 12 | `SEL_0` |
| 4 | `CTRL.AI_IS_O` | 11 | `CTRL.AX_0` |
| 5 | `AI_PULSE` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.GO_O` | 9 | `BTN_0` |
| 7 | `GND` | 8 | `CTRL.HX_0` |

### U40 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_0` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_0` | 12 | `SEL_1` |
| 4 | `SEL_0` | 11 | `CTRL.AX_1` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_0` | 9 | `BTN_1` |
| 7 | `GND` | 8 | `CTRL.HX_1` |

### U41 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_1` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_1` | 12 | `SEL_2` |
| 4 | `SEL_1` | 11 | `CTRL.AX_2` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_1` | 9 | `BTN_2` |
| 7 | `GND` | 8 | `CTRL.HX_2` |

### U42 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_2` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_2` | 12 | `SEL_3` |
| 4 | `SEL_2` | 11 | `CTRL.AX_3` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_2` | 9 | `BTN_3` |
| 7 | `GND` | 8 | `CTRL.HX_3` |

### U43 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_3` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_3` | 12 | `SEL_4` |
| 4 | `SEL_3` | 11 | `CTRL.AX_4` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_3` | 9 | `BTN_4` |
| 7 | `GND` | 8 | `CTRL.HX_4` |

### U44 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_4` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_4` | 12 | `SEL_5` |
| 4 | `SEL_4` | 11 | `CTRL.AX_5` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_4` | 9 | `BTN_5` |
| 7 | `GND` | 8 | `CTRL.HX_5` |

### U45 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_5` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_5` | 12 | `SEL_6` |
| 4 | `SEL_5` | 11 | `CTRL.AX_6` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_5` | 9 | `BTN_6` |
| 7 | `GND` | 8 | `CTRL.HX_6` |

### U46 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_6` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_6` | 12 | `SEL_7` |
| 4 | `SEL_6` | 11 | `CTRL.AX_7` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_6` | 9 | `BTN_7` |
| 7 | `GND` | 8 | `CTRL.HX_7` |

### U47 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CTRL); D: AND2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_7` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CTRL.GO_X` |
| 3 | `CTRL.HO_7` | 12 | `SEL_8` |
| 4 | `SEL_7` | 11 | `CTRL.AX_8` |
| 5 | `CTRL.GO_O` | 10 | `CTRL.AI_IS_O` |
| 6 | `CTRL.AO_7` | 9 | `BTN_8` |
| 7 | `GND` | 8 | `CTRL.HX_8` |

### U48 — 74HC08

A: AND2 (CTRL); B: AND2 (CTRL); C: AND2 (CAND); D: AND2 (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_8` | 14 | `+5V` |
| 2 | `AI_IS_X` | 13 | `CAND.NOCC_1` |
| 3 | `CTRL.HO_8` | 12 | `WIN_1` |
| 4 | `SEL_8` | 11 | `CAND_1` |
| 5 | `CTRL.GO_O` | 10 | `CAND.NOCC_0` |
| 6 | `CTRL.AO_8` | 9 | `WIN_0` |
| 7 | `GND` | 8 | `CAND_0` |

### U49 — 74HC08

A: AND2 (CAND); B: AND2 (CAND); C: AND2 (CAND); D: AND2 (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WIN_2` | 14 | `+5V` |
| 2 | `CAND.NOCC_2` | 13 | `CAND.NOCC_5` |
| 3 | `CAND_2` | 12 | `WIN_5` |
| 4 | `WIN_3` | 11 | `CAND_5` |
| 5 | `CAND.NOCC_3` | 10 | `CAND.NOCC_4` |
| 6 | `CAND_3` | 9 | `WIN_4` |
| 7 | `GND` | 8 | `CAND_4` |

### U50 — 74HC08

A: AND2 (CAND); B: AND2 (CAND); C: AND2 (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WIN_6` | 14 | `+5V` |
| 2 | `CAND.NOCC_6` | 13 | `GND` |
| 3 | `CAND_6` | 12 | `GND` |
| 4 | `WIN_7` | 11 | `NC` |
| 5 | `CAND.NOCC_7` | 10 | `CAND.NOCC_8` |
| 6 | `CAND_7` | 9 | `WIN_8` |
| 7 | `GND` | 8 | `CAND_8` |

### U51 — 74HC32

A: OR2 (CELL_0); B: OR2 (CELL_0); C: OR2 (CELL_1); D: OR2 (CELL_1)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_0` | 14 | `+5V` |
| 2 | `CELL_0.EN_X` | 13 | `CELL_1.EN_O` |
| 3 | `CELL_0.D_X` | 12 | `O_1` |
| 4 | `O_0` | 11 | `CELL_1.D_O` |
| 5 | `CELL_0.EN_O` | 10 | `CELL_1.EN_X` |
| 6 | `CELL_0.D_O` | 9 | `X_1` |
| 7 | `GND` | 8 | `CELL_1.D_X` |

### U52 — 74HC32

A: OR2 (CELL_2); B: OR2 (CELL_2); C: OR2 (CELL_3); D: OR2 (CELL_3)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_2` | 14 | `+5V` |
| 2 | `CELL_2.EN_X` | 13 | `CELL_3.EN_O` |
| 3 | `CELL_2.D_X` | 12 | `O_3` |
| 4 | `O_2` | 11 | `CELL_3.D_O` |
| 5 | `CELL_2.EN_O` | 10 | `CELL_3.EN_X` |
| 6 | `CELL_2.D_O` | 9 | `X_3` |
| 7 | `GND` | 8 | `CELL_3.D_X` |

### U53 — 74HC32

A: OR2 (CELL_4); B: OR2 (CELL_4); C: OR2 (CELL_5); D: OR2 (CELL_5)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_4` | 14 | `+5V` |
| 2 | `CELL_4.EN_X` | 13 | `CELL_5.EN_O` |
| 3 | `CELL_4.D_X` | 12 | `O_5` |
| 4 | `O_4` | 11 | `CELL_5.D_O` |
| 5 | `CELL_4.EN_O` | 10 | `CELL_5.EN_X` |
| 6 | `CELL_4.D_O` | 9 | `X_5` |
| 7 | `GND` | 8 | `CELL_5.D_X` |

### U54 — 74HC32

A: OR2 (CELL_6); B: OR2 (CELL_6); C: OR2 (CELL_7); D: OR2 (CELL_7)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_6` | 14 | `+5V` |
| 2 | `CELL_6.EN_X` | 13 | `CELL_7.EN_O` |
| 3 | `CELL_6.D_X` | 12 | `O_7` |
| 4 | `O_6` | 11 | `CELL_7.D_O` |
| 5 | `CELL_6.EN_O` | 10 | `CELL_7.EN_X` |
| 6 | `CELL_6.D_O` | 9 | `X_7` |
| 7 | `GND` | 8 | `CELL_7.D_X` |

### U55 — 74HC32

A: OR2 (CELL_8); B: OR2 (CELL_8); C: OR2 (CTRL); D: OR2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_8` | 14 | `+5V` |
| 2 | `CELL_8.EN_X` | 13 | `BTN_2` |
| 3 | `CELL_8.D_X` | 12 | `BTN_1` |
| 4 | `O_8` | 11 | `CTRL.CK_L0_1` |
| 5 | `CELL_8.EN_O` | 10 | `BTN_0` |
| 6 | `CELL_8.D_O` | 9 | `AI_PULSE` |
| 7 | `GND` | 8 | `CTRL.CK_L0_0` |

### U56 — 74HC32

A: OR2 (CTRL); B: OR2 (CTRL); C: OR2 (CTRL); D: OR2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `BTN_3` | 14 | `+5V` |
| 2 | `BTN_4` | 13 | `CTRL.CK_L0_1` |
| 3 | `CTRL.CK_L0_2` | 12 | `CTRL.CK_L0_0` |
| 4 | `BTN_5` | 11 | `CTRL.CK_L1_0` |
| 5 | `BTN_6` | 10 | `BTN_8` |
| 6 | `CTRL.CK_L0_3` | 9 | `BTN_7` |
| 7 | `GND` | 8 | `CTRL.CK_L0_4` |

### U57 — 74HC32

A: OR2 (CTRL); B: OR2 (CTRL); C: OR2 (CTRL); D: OR2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CTRL.CK_L0_2` | 14 | `+5V` |
| 2 | `CTRL.CK_L0_3` | 13 | `CTRL.AX_0` |
| 3 | `CTRL.CK_L1_1` | 12 | `CTRL.HX_0` |
| 4 | `CTRL.CK_L1_0` | 11 | `SET_X_0` |
| 5 | `CTRL.CK_L1_1` | 10 | `CTRL.CK_L0_4` |
| 6 | `CTRL.CK_L2_0` | 9 | `CTRL.CK_L2_0` |
| 7 | `GND` | 8 | `CTRL.CK_L3_0` |

### U58 — 74HC32

A: OR2 (CTRL); B: OR2 (CTRL); C: OR2 (CTRL); D: OR2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CTRL.HO_0` | 14 | `+5V` |
| 2 | `CTRL.AO_0` | 13 | `CTRL.AX_2` |
| 3 | `SET_O_0` | 12 | `CTRL.HX_2` |
| 4 | `CTRL.HX_1` | 11 | `SET_X_2` |
| 5 | `CTRL.AX_1` | 10 | `CTRL.AO_1` |
| 6 | `SET_X_1` | 9 | `CTRL.HO_1` |
| 7 | `GND` | 8 | `SET_O_1` |

### U59 — 74HC32

A: OR2 (CTRL); B: OR2 (CTRL); C: OR2 (CTRL); D: OR2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CTRL.HO_2` | 14 | `+5V` |
| 2 | `CTRL.AO_2` | 13 | `CTRL.AX_4` |
| 3 | `SET_O_2` | 12 | `CTRL.HX_4` |
| 4 | `CTRL.HX_3` | 11 | `SET_X_4` |
| 5 | `CTRL.AX_3` | 10 | `CTRL.AO_3` |
| 6 | `SET_X_3` | 9 | `CTRL.HO_3` |
| 7 | `GND` | 8 | `SET_O_3` |

### U60 — 74HC32

A: OR2 (CTRL); B: OR2 (CTRL); C: OR2 (CTRL); D: OR2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CTRL.HO_4` | 14 | `+5V` |
| 2 | `CTRL.AO_4` | 13 | `CTRL.AX_6` |
| 3 | `SET_O_4` | 12 | `CTRL.HX_6` |
| 4 | `CTRL.HX_5` | 11 | `SET_X_6` |
| 5 | `CTRL.AX_5` | 10 | `CTRL.AO_5` |
| 6 | `SET_X_5` | 9 | `CTRL.HO_5` |
| 7 | `GND` | 8 | `SET_O_5` |

### U61 — 74HC32

A: OR2 (CTRL); B: OR2 (CTRL); C: OR2 (CTRL); D: OR2 (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CTRL.HO_6` | 14 | `+5V` |
| 2 | `CTRL.AO_6` | 13 | `CTRL.AX_8` |
| 3 | `SET_O_6` | 12 | `CTRL.HX_8` |
| 4 | `CTRL.HX_7` | 11 | `SET_X_8` |
| 5 | `CTRL.AX_7` | 10 | `CTRL.AO_7` |
| 6 | `SET_X_7` | 9 | `CTRL.HO_7` |
| 7 | `GND` | 8 | `SET_O_7` |

### U62 — 74HC32

A: OR2 (CTRL); B: OR2 (tree for WIN_X) (WINDET); C: OR2 (tree for WIN_X) (WINDET); D: OR2 (tree for WIN_X) (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CTRL.HO_8` | 14 | `+5V` |
| 2 | `CTRL.AO_8` | 13 | `WINDET.WX5` |
| 3 | `SET_O_8` | 12 | `WINDET.WX4` |
| 4 | `WINDET.WX0` | 11 | `WINDET.OR46_L0_2` |
| 5 | `WINDET.WX1` | 10 | `WINDET.WX3` |
| 6 | `WINDET.OR46_L0_0` | 9 | `WINDET.WX2` |
| 7 | `GND` | 8 | `WINDET.OR46_L0_1` |

### U63 — 74HC32

A: OR2 (tree for WIN_X) (WINDET); B: OR2 (tree for WIN_X) (WINDET); C: OR2 (tree for WIN_X) (WINDET); D: OR2 (tree for WIN_X) (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WINDET.WX6` | 14 | `+5V` |
| 2 | `WINDET.WX7` | 13 | `WINDET.OR46_L1_1` |
| 3 | `WINDET.OR46_L0_3` | 12 | `WINDET.OR46_L1_0` |
| 4 | `WINDET.OR46_L0_0` | 11 | `WIN_X` |
| 5 | `WINDET.OR46_L0_1` | 10 | `WINDET.OR46_L0_3` |
| 6 | `WINDET.OR46_L1_0` | 9 | `WINDET.OR46_L0_2` |
| 7 | `GND` | 8 | `WINDET.OR46_L1_1` |

### U64 — 74HC32

A: OR2 (tree for WIN_O) (WINDET); B: OR2 (tree for WIN_O) (WINDET); C: OR2 (tree for WIN_O) (WINDET); D: OR2 (tree for WIN_O) (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WINDET.WO0` | 14 | `+5V` |
| 2 | `WINDET.WO1` | 13 | `WINDET.WO7` |
| 3 | `WINDET.OR47_L0_0` | 12 | `WINDET.WO6` |
| 4 | `WINDET.WO2` | 11 | `WINDET.OR47_L0_3` |
| 5 | `WINDET.WO3` | 10 | `WINDET.WO5` |
| 6 | `WINDET.OR47_L0_1` | 9 | `WINDET.WO4` |
| 7 | `GND` | 8 | `WINDET.OR47_L0_2` |

### U65 — 74HC32

A: OR2 (tree for WIN_O) (WINDET); B: OR2 (tree for WIN_O) (WINDET); C: OR2 (tree for WIN_O) (WINDET); D: OR2 (tree for LOCK) (WINDET)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WINDET.OR47_L0_0` | 14 | `+5V` |
| 2 | `WINDET.OR47_L0_1` | 13 | `WIN_O` |
| 3 | `WINDET.OR47_L1_0` | 12 | `WIN_X` |
| 4 | `WINDET.OR47_L0_2` | 11 | `WINDET.OR49_L0_0` |
| 5 | `WINDET.OR47_L0_3` | 10 | `WINDET.OR47_L1_1` |
| 6 | `WINDET.OR47_L1_1` | 9 | `WINDET.OR47_L1_0` |
| 7 | `GND` | 8 | `WIN_O` |

### U66 — 74HC32

A: OR2 (tree for LOCK) (WINDET); B: OR2 (CAND); C: OR2 (CAND); D: OR2 (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `WINDET.OR49_L0_0` | 14 | `+5V` |
| 2 | `FULL` | 13 | `O_2` |
| 3 | `LOCK` | 12 | `X_2` |
| 4 | `X_0` | 11 | `OCC_2` |
| 5 | `O_0` | 10 | `O_1` |
| 6 | `OCC_0` | 9 | `X_1` |
| 7 | `GND` | 8 | `OCC_1` |

### U67 — 74HC32

A: OR2 (CAND); B: OR2 (CAND); C: OR2 (CAND); D: OR2 (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_3` | 14 | `+5V` |
| 2 | `O_3` | 13 | `O_6` |
| 3 | `OCC_3` | 12 | `X_6` |
| 4 | `X_4` | 11 | `OCC_6` |
| 5 | `O_4` | 10 | `O_5` |
| 6 | `OCC_4` | 9 | `X_5` |
| 7 | `GND` | 8 | `OCC_5` |

### U68 — 74HC32

A: OR2 (CAND); B: OR2 (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `X_7` | 14 | `+5V` |
| 2 | `O_7` | 13 | `GND` |
| 3 | `OCC_7` | 12 | `GND` |
| 4 | `X_8` | 11 | `NC` |
| 5 | `O_8` | 10 | `GND` |
| 6 | `OCC_8` | 9 | `GND` |
| 7 | `GND` | 8 | `NC` |

### U69 — 74HC04

A: Inverter (CELL_0); B: Inverter (CELL_1); C: Inverter (CELL_2); D: Inverter (CELL_3); E: Inverter (CELL_4); F: Inverter (CELL_5)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `LOCK` | 14 | `+5V` |
| 2 | `CELL_0.NLOCK` | 13 | `LOCK` |
| 3 | `LOCK` | 12 | `CELL_5.NLOCK` |
| 4 | `CELL_1.NLOCK` | 11 | `LOCK` |
| 5 | `LOCK` | 10 | `CELL_4.NLOCK` |
| 6 | `CELL_2.NLOCK` | 9 | `LOCK` |
| 7 | `GND` | 8 | `CELL_3.NLOCK` |

### U70 — 74HC04

A: Inverter (CELL_6); B: Inverter (CELL_7); C: Inverter (CELL_8); D: Inverter (CTRL); E: Inverter (CTRL); F: Inverter (CTRL)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `LOCK` | 14 | `+5V` |
| 2 | `CELL_6.NLOCK` | 13 | `CTRL.CK_D1` |
| 3 | `LOCK` | 12 | `CTRL.CK_D2` |
| 4 | `CELL_7.NLOCK` | 11 | `CTRL.CK_D0` |
| 5 | `LOCK` | 10 | `CTRL.CK_D1` |
| 6 | `CELL_8.NLOCK` | 9 | `CTRL.CK_L3_0` |
| 7 | `GND` | 8 | `CTRL.CK_D0` |

### U71 — 74HC04

A: Inverter (CTRL); B: Inverter (CTRL); C: Inverter (CAND); D: Inverter (CAND); E: Inverter (CAND); F: Inverter (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CTRL.CK_D2` | 14 | `+5V` |
| 2 | `MCLK` | 13 | `OCC_3` |
| 3 | `AI_IS_X` | 12 | `CAND.NOCC_3` |
| 4 | `CTRL.AI_IS_O` | 11 | `OCC_2` |
| 5 | `OCC_0` | 10 | `CAND.NOCC_2` |
| 6 | `CAND.NOCC_0` | 9 | `OCC_1` |
| 7 | `GND` | 8 | `CAND.NOCC_1` |

### U72 — 74HC04

A: Inverter (CAND); B: Inverter (CAND); C: Inverter (CAND); D: Inverter (CAND); E: Inverter (CAND)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `OCC_4` | 14 | `+5V` |
| 2 | `CAND.NOCC_4` | 13 | `GND` |
| 3 | `OCC_5` | 12 | `NC` |
| 4 | `CAND.NOCC_5` | 11 | `OCC_8` |
| 5 | `OCC_6` | 10 | `CAND.NOCC_8` |
| 6 | `CAND.NOCC_6` | 9 | `OCC_7` |
| 7 | `GND` | 8 | `CAND.NOCC_7` |

### U73 — 74HC14

A: Button Schmitt inverter (BTN__0); B: Button Schmitt inverter (BTN__0); C: Button Schmitt inverter (BTN__1); D: Button Schmitt inverter (BTN__1); E: Button Schmitt inverter (BTN__2); F: Button Schmitt inverter (BTN__2)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `DB_0` | 14 | `+5V` |
| 2 | `NDB_0` | 13 | `NDB_2` |
| 3 | `NDB_0` | 12 | `BTN_2` |
| 4 | `BTN_0` | 11 | `DB_2` |
| 5 | `DB_1` | 10 | `NDB_2` |
| 6 | `NDB_1` | 9 | `NDB_1` |
| 7 | `GND` | 8 | `BTN_1` |

### U74 — 74HC14

A: Button Schmitt inverter (BTN__3); B: Button Schmitt inverter (BTN__3); C: Button Schmitt inverter (BTN__4); D: Button Schmitt inverter (BTN__4); E: Button Schmitt inverter (BTN__5); F: Button Schmitt inverter (BTN__5)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `DB_3` | 14 | `+5V` |
| 2 | `NDB_3` | 13 | `NDB_5` |
| 3 | `NDB_3` | 12 | `BTN_5` |
| 4 | `BTN_3` | 11 | `DB_5` |
| 5 | `DB_4` | 10 | `NDB_5` |
| 6 | `NDB_4` | 9 | `NDB_4` |
| 7 | `GND` | 8 | `BTN_4` |

### U75 — 74HC14

A: Button Schmitt inverter (BTN__6); B: Button Schmitt inverter (BTN__6); C: Button Schmitt inverter (BTN__7); D: Button Schmitt inverter (BTN__7); E: Button Schmitt inverter (BTN__8); F: Button Schmitt inverter (BTN__8)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `DB_6` | 14 | `+5V` |
| 2 | `NDB_6` | 13 | `NDB_8` |
| 3 | `NDB_6` | 12 | `BTN_8` |
| 4 | `BTN_6` | 11 | `DB_8` |
| 5 | `DB_7` | 10 | `NDB_8` |
| 6 | `NDB_7` | 9 | `NDB_7` |
| 7 | `GND` | 8 | `BTN_7` |

### U76 — 74HC14

A: AI_MOVE Schmitt 1 (AI_MOVE); B: AI_MOVE Schmitt 2 (AI_MOVE)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `AI_DB` | 14 | `+5V` |
| 2 | `AI_NDB` | 13 | `GND` |
| 3 | `AI_NDB` | 12 | `NC` |
| 4 | `AI_PULSE` | 11 | `GND` |
| 5 | `GND` | 10 | `NC` |
| 6 | `NC` | 9 | `GND` |
| 7 | `GND` | 8 | `NC` |

## Codificador de prioridad TTT_Priority9 (74HC00 / 74HC04)

### U77 — 74HC04

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_0` | 14 | `+5V` |
| 2 | `PRIO.n_G1` | 13 | `CAND_1` |
| 3 | `PRIO.n_G1` | 12 | `PRIO.n_G5` |
| 4 | `PRIO.n_G2` | 11 | `PRIO.n_G6` |
| 5 | `PRIO.n_G3` | 10 | `PRIO.n_G7` |
| 6 | `PRIO.n_G4` | 9 | `PRIO.n_G8` |
| 7 | `GND` | 8 | `PRIO.n_G9` |

### U78 — 74HC00

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_1` | 14 | `+5V` |
| 2 | `PRIO.n_G1` | 13 | `PRIO.n_G7` |
| 3 | `PRIO.n_G3` | 12 | `PRIO.n_G10` |
| 4 | `PRIO.n_G1` | 11 | `PRIO.n_G11` |
| 5 | `PRIO.n_G5` | 10 | `PRIO.n_G7` |
| 6 | `PRIO.n_G6` | 9 | `CAND_2` |
| 7 | `GND` | 8 | `PRIO.n_G8` |

### U79 — 74HC04

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_2` | 14 | `+5V` |
| 2 | `PRIO.n_G10` | 13 | `CAND_3` |
| 3 | `PRIO.n_G11` | 12 | `PRIO.n_G15` |
| 4 | `PRIO.n_G12` | 11 | `PRIO.n_G16` |
| 5 | `PRIO.n_G13` | 10 | `PRIO.n_G17` |
| 6 | `PRIO.n_G14` | 9 | `PRIO.n_G18` |
| 7 | `GND` | 8 | `PRIO.n_G19` |

### U80 — 74HC00

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_3` | 14 | `+5V` |
| 2 | `PRIO.n_G12` | 13 | `PRIO.n_G20` |
| 3 | `PRIO.n_G13` | 12 | `PRIO.n_G17` |
| 4 | `PRIO.n_G12` | 11 | `PRIO.n_G21` |
| 5 | `PRIO.n_G15` | 10 | `PRIO.n_G17` |
| 6 | `PRIO.n_G16` | 9 | `CAND_4` |
| 7 | `GND` | 8 | `PRIO.n_G18` |

### U81 — 74HC04

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_4` | 14 | `+5V` |
| 2 | `PRIO.n_G20` | 13 | `CAND_5` |
| 3 | `PRIO.n_G21` | 12 | `PRIO.n_G25` |
| 4 | `PRIO.n_G22` | 11 | `PRIO.n_G26` |
| 5 | `PRIO.n_G23` | 10 | `PRIO.n_G27` |
| 6 | `PRIO.n_G24` | 9 | `PRIO.n_G28` |
| 7 | `GND` | 8 | `PRIO.n_G29` |

### U82 — 74HC00

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_5` | 14 | `+5V` |
| 2 | `PRIO.n_G22` | 13 | `PRIO.n_G30` |
| 3 | `PRIO.n_G23` | 12 | `PRIO.n_G27` |
| 4 | `PRIO.n_G22` | 11 | `PRIO.n_G31` |
| 5 | `PRIO.n_G25` | 10 | `PRIO.n_G27` |
| 6 | `PRIO.n_G26` | 9 | `CAND_6` |
| 7 | `GND` | 8 | `PRIO.n_G28` |

### U83 — 74HC04

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_6` | 14 | `+5V` |
| 2 | `PRIO.n_G30` | 13 | `CAND_7` |
| 3 | `PRIO.n_G31` | 12 | `PRIO.n_G35` |
| 4 | `PRIO.n_G32` | 11 | `PRIO.n_G36` |
| 5 | `PRIO.n_G33` | 10 | `PRIO.n_G37` |
| 6 | `PRIO.n_G34` | 9 | `PRIO.n_G38` |
| 7 | `GND` | 8 | `PRIO.n_G39` |

### U84 — 74HC00

Codificador de prioridad sintetizado (Petrick NAND2/NOT)

| Pin | Red | Pin | Red |
|---:|---|---:|---|
| 1 | `CAND_7` | 14 | `+5V` |
| 2 | `PRIO.n_G32` | 13 | `GND` |
| 3 | `PRIO.n_G33` | 12 | `GND` |
| 4 | `PRIO.n_G32` | 11 | `NC` |
| 5 | `PRIO.n_G35` | 10 | `PRIO.n_G37` |
| 6 | `PRIO.n_G36` | 9 | `CAND_8` |
| 7 | `GND` | 8 | `PRIO.n_G38` |
