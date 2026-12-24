# Web asset sizes

Written by `tools/web/pack_assets.py` (manifest version `8ab45e1-0fabd2a382`). gzip = Python gzip level 9 per file (about what an HTTP gzip transfer costs).

| folder | files | raw bytes | gzip bytes |
|---|---:|---:|---:|
| (root) | 2 | 51,467 | 8,638 |
| audio | 43 | 2,489,950 | 2,291,226 |
| data | 7 | 200,207 | 54,443 |
| fonts | 2 | 687,584 | 256,732 |
| models | 131 | 8,878,880 | 3,243,360 |
| textures | 9 | 727,152 | 720,325 |
| **web/assets total** | **194** | **13,035,240** | **6,574,724** |

Boot set (`"boot": true`, needed before the first frame): 10,100,581 B raw. The MP3 copies (1,068,566 B) are a fallback: a browser downloads either the .ogg or the .mp3 of each bed, not both.

Download (gzip): boot set 3,884,125 B; everything with the Ogg beds 5,510,524 B (Chrome, Firefox, Edge); everything with the MP3 beds instead 6,145,069 B (a browser without Vorbis).

## 10 biggest files

| file | raw bytes | gzip bytes |
|---|---:|---:|
| web/assets/models/street_v3.glb | 1,625,004 | 340,617 |
| web/assets/models/dhaba_v3.glb | 929,092 | 208,616 |
| web/assets/audio/music_loop.mp3 | 813,758 | 802,905 |
| web/assets/fonts/Baloo2.ttf | 683,200 | 254,764 |
| web/assets/models/rani_point.glb | 402,836 | 254,008 |
| web/assets/models/rani_idle.glb | 402,724 | 252,169 |
| web/assets/models/rani_ledger.glb | 400,848 | 254,671 |
| web/assets/models/rani_cheer.glb | 399,012 | 247,749 |
| web/assets/models/rani_worried.glb | 398,552 | 241,427 |
| web/assets/models/rani_namaste.glb | 391,188 | 237,287 |

## Against the 20 MB budget

| part | raw bytes | gzip bytes |
|---|---:|---:|
| web/assets (this packer) | 13,035,240 | 6,574,724 |
| web/lib (three.js 0.187 + addons, measured) | 984,788 | 233,243 |
| ported game code (estimate) | 1,500,000 | ~375,000 |
| **web build** | **15,520,028** | |
| budget | 20,000,000 | |
| **headroom** | **4,479,972** (22.4 %) | |

## Notes

- Models: 131 glbs, worst dequantised vertex error 0.300 mm (dhaba_v3), worst normal error 0.37 deg, worst UV error 7.6e-06.
- Meshes kept with float positions: street_v3: street_v3 (1.31 mm).
- Repo glbs packed: 14,799,112 B raw before -> 8,878,880 B after.
