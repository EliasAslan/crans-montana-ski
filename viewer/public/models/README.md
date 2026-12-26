# Optional Stylized `.glb` Asset Slots

Drop any `.glb` model with the exact filenames below into this folder (`viewer/public/models/`) and refresh the viewer—`viewer/src/assets.js` will automatically replace the procedural fallback with zero code changes.

| Slot Filename | Used For | Expected Orientation & Scale |
| --- | --- | --- |
| `chalet.glb` | Valais chalets & cabins (`InstancedMesh`) | Unit normalized (`1 × 1 × 1`), base at `y = 0`, ridge along `Z` |
| `apartment.glb` | Crans-Montana alpine apartments & hotels (`InstancedMesh`) | Unit normalized (`1 × 1 × 1`), base at `y = 0`, front facing `+Z` |
| `restaurant.glb` | Mountain restaurants (`InstancedMesh`) | Unit normalized (`1 × 1 × 1`), base at `y = 0`, terrace facing `+Z` |
| `station.glb` | Aerial & surface lift terminals | Real-world meters, base at `y = 0`, cable portal aligned along `Z` |
| `pylon.glb` | Lift pylons (`InstancedMesh`) | Height `1.0` in Y (scaled per pylon), cross-arm along `X`, cable along `Z` |
| `gondola.glb` | Gondola cabins (`InstancedMesh`) | Real-world meters, cable grip at `y = 0`, cabin hanging below (`y < 0`) |
| `chair.glb` | Chairlift seats (`InstancedMesh`) | Real-world meters, cable grip at `y = 0`, seat hanging below (`y < 0`) |
| `funitel.glb` | Plaine Morte Funitel cabins (`InstancedMesh`) | Real-world meters, grips at `y = 0`, cabin hanging below (`y < 0`) |
| `spruce.glb` | Alpine spruce conifers (`InstancedMesh`) | Base at `y = 0`, ~`18 m` tall |
| `larch.glb` | Alpine larch conifers (`InstancedMesh`) | Base at `y = 0`, ~`19 m` tall |
| `skier.glb` | Ambient true-scale skiers (`InstancedMesh`) | Base at `y = 0`, ~`1.75 m` tall, facing `+Z` |
