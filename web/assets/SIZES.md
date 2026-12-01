# Web asset sizes

Written by `tools/web/pack_assets.py` (manifest version `7c04ed5-a604963186`). gzip = Python gzip level 9 per file (about what an HTTP gzip transfer costs).

| folder | files | raw bytes | gzip bytes |
|---|---:|---:|---:|
| (root) | 2 | 49,949 | 8,384 |
| audio | 43 | 2,701,389 | 2,527,904 |
| data | 7 | 165,421 | 47,405 |
| fonts | 2 | 687,584 | 256,732 |
| models | 127 | 8,731,348 | 3,202,149 |
| textures | 8 | 548,133 | 541,233 |
| **web/assets total** | **189** | **12,883,824** | **6,583,807** |

Boot set (`"boot": true`, needed before the first frame): 9,739,244 B raw. The MP3 copies (1,177,943 B) are a fallback: a browser downloads either the .ogg or the .mp3 of each bed, not both.

Download (gzip): boot set 3,656,784 B; everything with the Ogg beds 5,411,967 B (Chrome, Firefox, Edge); everything with the MP3 beds instead 6,184,083 B (a browser without Vorbis).

## 10 biggest files

| file | raw bytes | gzip bytes |
|---|---:|---:|
| web/assets/models/street_v3.glb | 1,625,004 | 340,617 |
| web/assets/models/dhaba_v3.glb | 929,092 | 208,616 |
| web/assets/audio/music_loop.mp3 | 823,842 | 813,904 |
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
| web/assets (this packer) | 12,883,824 | 6,583,807 |
| web/lib (three.js 0.187 + addons, measured) | 984,788 | 233,243 |
| ported game code (estimate) | 1,500,000 | ~375,000 |
| **web build** | **15,368,612** | |
| budget | 20,000,000 | |
| **headroom** | **4,631,388** (23.2 %) | |

## Notes

- Models: 127 glbs, worst dequantised vertex error 0.300 mm (dhaba_v3), worst normal error 0.37 deg, worst UV error 7.6e-06.
- Meshes kept with float positions: street_v3: street_v3 (1.31 mm).
- Repo glbs packed: 14,528,868 B raw before -> 8,731,348 B after.
