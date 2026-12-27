<div align="center">

# Crans-Montana 3D

**A whole Swiss ski resort in your browser — built from real Alpine data, flown like a camera drone, and skied down at 120 Hz.**

<br/>

![Crans-Montana 3D at Golden Hour](docs/media/hero_golden.png)

*Real `swissALTI3D` terrain · 154 mapped pistes · 25 lifts · 4,830 buildings · one giant playable mountain.*

<br/>

[**Quick Start**](#run-it-in-30-seconds) · [**The 3 Modes**](#three-ways-to-explore-the-mountain) · [**Controls**](#controls) · [**How It's Made**](#how-its-actually-made)

</div>

---

## Wait, what is this?

It's the **entire Crans-Montana ski resort** (Valais, Switzerland — roughly `9 × 11 km`, from the valley villages at `1,500 m` all the way up to the *Plaine Morte* glacier plateau at `2,927 m`) rebuilt in Three.js as a crisp, interactive 3D world.

You don't just stare at a flat trail map. You start in a smooth **3D Orbit map** where you can zoom right down onto *Cry d'Er*, *Bella Lui*, *Les Violettes*, or *Aminona*. Switch to **Free** mode and fly around like you're in Minecraft spectator mode — then the moment you hover close to a run you like, hit **Ski**, and you drop straight onto that exact spot on the snow facing the direction you were looking.

No account. No cloud server. No heavy game engine install. Just Vite, Three.js, and real Swiss open geodata.

<br/>

![Carving down Piste Nationale](docs/media/skiing_nationale.png)

---

## Three ways to explore the mountain

### 1. Orbit *(the default map)*
A giant interactive 3D diorama of the resort. Pan around with your mouse, pinch-zoom on a trackpad or phone, spin smoothly with one finger on touchscreens, click any piste, lift, peak, or restaurant to inspect real slope stats and jump straight to it, or hit `1`–`7` to glide across the major sectors.

![Les Violettes and Bella Lui map view](docs/media/violettes_map.png)

### 2. Free *(spectator fly-cam)*
Unrestricted 3D camera movement inspired by Minecraft spectator mode. Click the canvas (or press `P`) to lock your mouse and look around freely, fly straight toward wherever you're pointing with `WASD`, climb/drop with `Space`/`Ctrl`, hold `Shift` to blast across valleys, and scroll to dial your fly speed from `6 m/s` up to `600 m/s`.

Spot a cool chute or ridge? Stay within `260 m` of the mountain and click **Ski** — you land *right there*, pointing the exact same way.

![Free mode panorama](docs/media/free_mode_panorama.png)

### 3. Ski *(playable downhill & freestyle)*
Switch to **Ski** and the map ribbons melt away into clean snow. It's a custom pure-JS **120 Hz** carving engine with sidecut physics, hockey stops, snowplough wedges on flat benches, hold-to-charge jumps, `Shift + W/S` butters and flips, `A/D` spins, `E` grabs, `Q` switch stance, **rideable lifts** (`F`), carved tracks, powder spray, synthesized snow/wind audio, and a full **7c Snowpark** with boxes, rails, and kickers.

<table>
  <tr>
    <td width="50%">
      <img src="docs/media/pine_forest.png" alt="Off-piste botanical pine forest" />
      <p align="center"><em>Off-piste glades through snow-dusted Alpine spruces</em></p>
    </td>
    <td width="50%">
      <img src="docs/media/snowpark_7c.png" alt="7c Snowpark start gate" />
      <p align="center"><em>The verified 7c Snowpark corridor: boxes, rails &amp; kickers</em></p>
    </td>
  </tr>
</table>

---

## Run it in 30 seconds

You just need **Node.js 18+**.

```bash
git clone https://github.com/EliasAslan/crans-montana-ski.git
cd crans-montana-ski

npm --prefix viewer install
npm --prefix viewer run dev
```

Open the local URL Vite prints (usually `http://localhost:5173`).

Want to build and run the production bundle instead?

```bash
npm --prefix viewer run build
npm --prefix viewer run preview
```

> **Quick tip:** Append `?mode=ski` or `?mode=spectator` to the URL if you want to launch straight into skiing or Free camera. Append `?debug=1` (or press `F3`) for live physics sliders and telemetry.

---

## Controls

<details open>
<summary><strong>Orbit Map Mode</strong></summary>

| Action | Control |
| --- | --- |
| Pan terrain | Left drag · 2-finger trackpad swipe |
| Orbit & tilt | Right / Middle drag · `Shift` + Left drag · `Alt` + 2-finger |
| Zoom | Mouse wheel · Trackpad pinch · `Dbl-Left` / `Dbl-Right` |
| Touch | `1-finger` rotate · `2-finger` pinch + pan simultaneously |
| Move around | `W` `A` `S` `D` / Arrow keys (`Shift` faster) |
| Climb / Descend | `Space` / `Ctrl` (or `E` / `Q`) |
| Jump to sectors | `1`–`7` · `R` resets to overview |

</details>

<details open>
<summary><strong>Free Camera (Spectator)</strong></summary>

| Action | Control |
| --- | --- |
| Fly in look direction | `W` `A` `S` `D` / Arrow keys |
| Ascend / Descend | `Space` / `Ctrl` (`E` / `Q` aliases) |
| Sprint (3× speed) | `Shift` |
| Lock / Unlock mouse | Click canvas · `P` · `Esc` to unlock |
| Adjust fly speed | Scroll wheel / Pinch (`6–600 m/s`, `R` resets) |
| Drop into Ski here | Click **Ski** while close to a slope |

</details>

<details open>
<summary><strong>Ski Mode</strong></summary>

| Action | Control |
| --- | --- |
| Tuck / Carve / Brake | `W` `A` `S` `D` / Arrow keys |
| Jump / Rail Pop | `Space` (hold to charge, release to pop) |
| Butter / Air Flip | `Shift` + `W` / `S` |
| Grab (in air) | `E` |
| Switch stance | `Q` |
| Board / Exit lift | `F` near a base station |
| Camera presets | `V` (Default, Close, Wide, Front, First Person) |
| Free look / Zoom | Hold Right Mouse · Scroll |
| Reset / Mute / Debug | `R` · `M` · `F3` |

</details>

**Global shortcuts:** `L` Layers · `/` Search pistes, lifts & restaurants · `H` Toggle labels · `G` Toggle Free Cam · `Esc` Close overlays / Unlock mouse.

---

## Noon vs Golden Hour

One click flips the whole mountain's solar elevation, PMREM sky map, volumetric snow shading, window lights, and cloud sea tint — calibrated to real January sun angles at `46.31° N, 7.48° E`.

![Crans-Montana 3D Noon overview](docs/media/hero_overview.png)

---

## How it's actually made

Instead of sculpting a fake fantasy mountain, this started with real Swiss geospatial datasets:

- **Terrain:** `swissALTI3D` 2 m DEM split into **99 spatial chunks** with dynamic `LOD0–LOD3` streaming, LRU caching, and a **4-zone budget** (playable slopes get full 2 m precision; distant scenery stays light).
- **Pistes & Lifts:** **154 OpenStreetMap pistes** and **25 aerial/surface lifts** with sagged catenary cables, pylon positions, moving gondolas/chairs/funitel cabins, and real polygon-sampled piste widths where mapped.
- **Buildings:** **2,301 real `swissBUILDINGS3D 3.0`** meshes batched into just 2 draw calls + OSM village chalets and restaurant landmarks with slope-aware snow roofs and Golden Hour interior glow.
- **Forest:** **36,007** high-detail corridor trees + **110k+** outer mountain trees driven by `swissTLM3D` forest masks and canopy height data — rendered with a procedural **`1024×1024` botanical needle-spray atlas**, drooping spruce whorls, spherical crown normals, rooted wind sway, and alpha-tested shadows (zero cupcake cones).
- **Skiing & Park:** Pure-JS deterministic **120 Hz** fixed-timestep physics (`viewer/src/skiing/skiPhysics.js`) with zero Three.js dependency, driving a **28-bone rigged freestyle skier (`freestyle_skier.glb`)** via analytical 2-bone leg IK and exact terrain-normal alignment.
- **Audio:** Zero external audio files — snow hiss, edge carving, wind rush, and landing thuds are synthesized live via the Web Audio API.

### Project layout

```text
viewer/
  src/
    main.js              # Scene, lighting, shadow budget & mode orchestration
    navigation.js        # Unified Orbit + Free spectator camera, trackpad & touch
    terrain.js           # 99-chunk LOD streaming, snow/rock/forest strata shaders
    vegetation.js        # Botanical spruce/pine/larch atlas, LOD tiers & gneiss rocks
    pistes.js / lifts.js # Mapped ski runs, catenary cables, pylons & carriers
    labels.js / ui.js    # Swiss cartographic labels, Search, Layers & tabbed Help
    skiing/              # Decoupled 120 Hz physics, IK rig, camera, audio & 7c Snowpark
config/                  # Coordinate system (`LV95` ↔ local metric Y-up)
data/                    # Processed terrain, features, buildings & showcase assets
scripts/                 # Data pipeline + automated headless Edge/CDP QA tests
docs/media/              # README showcase screenshots
```

---

## Being honest about the rough edges

- It runs great on modern laptops and integrated GPUs (we test on an Intel Arc 140V target, `medium` profile by default), and you can pass `?quality=integrated` or `?quality=high` to tweak shadow resolution, forest LOD, and cache budgets.
- Map Overview draws the whole mountain + ~140 individual piste ribbon meshes at once, so draw calls are higher there than in Ski or Free mode (batching those ribbons is an easy future win).
- The `7c Snowpark` corridor, lift pairing, and elevations are verified against Swiss geodata, while the exact seasonal placement of individual boxes, rails, and kickers is stylized.
- Real-world multi-touch and trackpad momentum were tested via automated CDP events; feel free to open an issue if your specific device feels slightly off.

---

<div align="center">

Built with **Three.js**, **Vite**, and real **swisstopo / OpenStreetMap** data.

*Map data © OpenStreetMap contributors · Geodata © swisstopo (`swissALTI3D`, `swissBUILDINGS3D 3.0`, `swissTLM3D`, `SWISSIMAGE`).*

</div>
