# Bob Evaluation Report — AI-Agent 3D Modeling & Asset Prep

**Date:** 2026-12-27  
**Tool Evaluated:** [Bob v1.3.2](https://github.com/Bndrwe/bob) (`C:\Users\e3953\.local\bin\bob.exe` — native Windows x86_64 binary, no WSL needed)  
**Proof-of-Concept Outputs:** `data/processed/bob_poc/` · **Gallery Captures:** `reports/bob_poc_gallery/`  
**Existing Originals Preserved:** `data/raw/ai_assets/` and `data/processed/ai_assets/glb/` untouched; nothing integrated into the live world.

---

## 1. Compatibility & Installation

- **OS:** Windows 11 (`10.0.26300.0`), PowerShell 5.1 — **100% compatible natively**.
- **Installed via official script** (`irm https://raw.githubusercontent.com/bndrwe/bob/main/tools/install.ps1 | iex`):
  - Binary: `C:\Users\e3953\.local\bin\bob.exe` (**`bob 1.3.2`**)
  - MCP server: `C:\Users\e3953\.local\bin\bob-mcp.py`
  - Agent skill: `C:\Users\e3953\.claude\skills\bob\SKILL.md` *(note: `scenes.md` returned 404/skipped during install)*
- **Note on Python for MCP:** System `python.exe` is the Microsoft Store placeholder; use the repo's real Python 3.13 (`.venv\Scripts\python.exe`) when running `bob-mcp.py`.
- **Antigravity MCP config snippet** (ready to add in MCP settings; global `~/.gemini` config was not modified from inside the sandbox):
  ```json
  {
    "mcpServers": {
      "bob": {
        "command": "c:\\Users\\e3953\\Documents\\GitHub\\crans-montana-ski\\.venv\\Scripts\\python.exe",
        "args": ["-u", "C:\\Users\\e3953\\.local\\bin\\bob-mcp.py"]
      }
    }
  }
  ```

---

## 2. Controlled Proof-of-Concept Results

### Test A — Existing Meshy Gondola Asset (`gondola_bob_poc.pipe`)
- **Input:** `data/processed/ai_assets/glb/gondola_red_summit.glb` (Bob reads `.glb/.gltf/.obj/.stl/.3mf/.ply/.off`, **not** `.fbx`).
- **Inspection (`bob inspect --json`):** Sub-second full topological audit — `watertight: true`, `boundary_edges: 0`, `non_manifold_edges: 0`, `components: 2`, `genus: 7`, `verts: 58,473` (welded from `350,898` non-indexed), `volume: 4.106 m³`, exact `bbox_min/max`.
- **Operations applied:** `rot(0, 0, 90)` (align grip), `scale(1.06)` (`3.10 m → 3.29 m`), `decimate(faces=4000)`, `smooth(35)`, `mat("red_metal", color="#c62b26", metallic=0.20, roughness=0.34, clearcoat=0.45)`.
- **Export & Preview:** **`1.26 s`** eval + **`180 ms`** CPU path-traced preview (`gondola_bob_poc_preview.png`).
- **Result vs. existing Three.js GLB:**

| Metric | Existing Three.js GLB | **Bob PoC GLB** | Improvement |
| --- | ---: | ---: | ---: |
| File size | `8.03 MB` (`8,423,392 B`) | **`0.12 MB` (`126,696 B`)** | **`66×` smaller (`-98.5%`)** |
| Triangles | `116,966` | **`4,000`** | **`-96.6%`** |
| Watertight / welded | Non-indexed (`350,898` verts) | **Welded, `WT=ok`, `0` bad edges** | Clean game mesh |
| Material | Uncolored clay | **PBR red clearcoat metallic** | Matches style guide |

- **Verified in Three.js Gallery** ([bob_gondola_gallery.png](./reports/bob_poc_gallery/bob_gondola_gallery.png)): Loaded cleanly via `GLTFLoader` (`4,000` tris, `1` mat, **`0` errors**).

### Test B — Original Procedural Stylized Valais Alpine Hut (`alpine_hut_bob.pipe`)
- Built 100% from 60 lines of Bob-Pipe script: stone plinth, larch timber walls with boolean door/window cutouts, glowing interior glazing core, gable triangles, overhanging standing-seam dark slate roof, beveled thick snow blanket, cantilevered deck, railings, stone chimney + snow cap, and wooden door.
- **Validation:** **`263 ms`**, **12/12 parts `WT=ok`**, `1,134` tris, **`49 KB`** (`50,524 B`). Exact bounding-box feedback immediately caught a `z0 + at.z` offset mistake on the first run before even rendering.
- **Verified in Three.js Gallery** ([bob_hut_gallery.png](./reports/bob_poc_gallery/bob_hut_gallery.png)): Loaded cleanly with `10` distinct PBR materials, `12` meshes, exact `7.84 × 7.14 × 6.89 m` Y-up dimensions, and **`0` errors**.

---

## 3. Capabilities Assessment

### What Bob Handles Successfully
- **Fast headless procedural 3D modeling** (chalets, huts, lift stations, gondolas, signs, pylons, props, collision primitives) with **exact metric dimensions & watertight CSG booleans**.
- **Built-in mesh QA & optimization:** `bob inspect --json` (watertight, genus, components, volume, bad edges) + `decimate(faces=N)` that slashes Meshy's `117k`-tri exports down to `4k` tris & `66×` smaller `.glb` files in ~1 second.
- **Clean Three.js interoperability:** Automatic Z-up → Y-up GLB export with indexed vertices and PBR materials.
- **Zero-dependency speed:** Standalone native Windows `.exe`, instant `eval`, and sub-second CPU path-traced visual previews.

### What Bob Cannot Handle
- **No `.fbx` import:** Meshy's `.fbx` files still require an FBX → GLB conversion step (already solved by our Three.js `FBXLoader` script or Blender).
- **No interactive visual mesh surgery:** Cannot manually lasso/cut out **fused components** inside a single Meshy mesh (like the cabins, pylon, and cables fused inside `station_alpine_gondola.glb`, or the base snow skirt on `evergreen_snow_crowned.glb`).
- **One material per part:** Applying multi-material zones (red body + charcoal frame + transparent glass windows) on a *single imported Meshy mesh* is not possible in Bob without splitting the mesh into separate parts first.
- **No organic sculpting / UV painting / high-end baking:** Cannot replace hand-painting PBR textures, sculpting organic rock cracks, or baking high-to-low normal maps.

---

## 4. Verdict: Can Bob Replace Blender?

**Yes for ~70% of our agent-driven workflows — No as a full replacement for Blender.**

- **Use Bob as our primary tool for:**
  - Procedural stylized Alpine buildings (chalets, huts, hero lift stations, village landmarks, ski props, fences, signposts).
  - Automated inspection, orientation/scale fixing, vertex welding, decimation (`117k → 4k` tris), and `.glb` export for single-material meshes.
  - Generating clean watertight collision proxy meshes and parametric variants (`--variant`).
- **Keep Blender for:**
  - Cutting/separating **fused** components inside AI-generated meshes (`Alpine Gondola Station`, `evergreen` base snow skirt).
  - Multi-material assignment & UV painting/texture baking on imported Meshy meshes (e.g., giving `gondola_red_summit.glb` separate red paint, charcoal mullions, and tinted glass).
  - Converting tricky `.fbx` rigs/textures and complex organic cliff/tree sculpting.

**Recommended hybrid workflow for Crans-Montana:**  
`Meshy (textured GLB) or Gemini ref` → **Bob** (procedural modeling, `inspect`, `decimate`, `rot/scale`, GLB export) → **Blender** *(only when splitting fused meshes, multi-material painting, or baking textures)* → **Three.js Gallery** (`viewer/gallery.html`) → **Live World**.

---

## 5. In-World Integration Validation (Updated)

Full results & before/after screenshots: [reports/bob_world_integration/README.md](./reports/bob_world_integration/README.md).

- **Verified in the actual Crans-Montana world** (`window.__CM_BOB__` reversible toggle, `253 KB` total staged GLBs, **`0` console/WebGL errors**, clean build in `3.18 s`).
- **Clear visual winners:** Bob's **procedural support tower** (`700` tris, `33 KB`) and **stylized evergreen** (`2,210` tris, `47 KB`) immediately outperform the existing faceted procedural equivalents in side-by-side world shots (`03_tower_context_after.png`, `04_evergreens_context_after.png`).
- **Good silhouette, minor follow-ups:** The **Bob Alpine hut** (`1,134` tris, `49 KB`) fits naturally on the `1.7°` meadow shelf (needs `~25 m` shift clear of overhead passing gondola); the **decimated Meshy gondola** (`4,000` tris, `124 KB`) rides the exact sagged steel cable cleanly but remains single-material red (multi-material painting requires Blender or a procedural Bob rebuild).
- **Important production note:** Before mass placement across `134` pylons or `36,007` trees, merge multi-part Bob GLBs into single instanced meshes to avoid per-part draw-call overhead.
