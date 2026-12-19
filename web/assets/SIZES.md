# Web asset sizes

Written by `tools/web/pack_assets.py` (manifest version `8eba4b9-1575fbb9db`). gzip = Python gzip level 9 per file (about what an HTTP gzip transfer costs).

| folder | files | raw bytes | gzip bytes |
|---|---:|---:|---:|
| (root) | 2 | 50,375 | 8,513 |
| audio | 43 | 2,489,950 | 2,291,226 |
| data | 7 | 182,583 | 51,465 |
| fonts | 2 | 687,584 | 256,732 |
| models | 127 | 8,731,348 | 3,202,149 |
| textures | 8 | 548,133 | 541,233 |
| **web/assets total** | **189** | **12,689,973** | **6,351,318** |

Boot set (`"boot": true`, needed before the first frame): 9,756,406 B raw. The MP3 copies (1,068,566 B) are a fallback: a browser downloads either the .ogg or the .mp3 of each bed, not both.

Download (gzip): boot set 3,660,844 B; everything with the Ogg beds 5,287,243 B (Chrome, Firefox, Edge); everything with the MP3 beds instead 5,921,788 B (a browser without Vorbis).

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
| web/assets (this packer) | 12,689,973 | 6,351,318 |
| web/lib (three.js 0.187 + addons, measured) | 984,788 | 233,243 |
| ported game code (estimate) | 1,500,000 | ~375,000 |
| **web build** | **15,174,761** | |
| budget | 20,000,000 | |
| **headroom** | **4,825,239** (24.1 %) | |

## Notes

- Models: 127 glbs, worst dequantised vertex error 0.300 mm (dhaba_v3), worst normal error 0.37 deg, worst UV error 7.6e-06.
- Meshes kept with float positions: street_v3: street_v3 (1.31 mm).
- Repo glbs packed: 14,528,868 B raw before -> 8,731,348 B after.
