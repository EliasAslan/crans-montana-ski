# Crans-Montana — Visual Direction

**Core Aesthetic:** *A geographically faithful, handcrafted, living stylized Alpine miniature.*

Think of a museum-grade architectural alpine diorama brought gently to life with rich painterly colour, sculptural snow forms, lush continuous conifer forests, and crisp Swiss mountain architecture.

**What it is NOT:**
- Not photorealistic / satellite-textured GIS
- Not generic sharp low-poly facets
- Not chibi / toy-plastic / oversaturated mobile-game cartooning
- Not a flat relief map with unrelated props scattered on top

**Governing rule:** *Geographic data determines **where** things belong. Art direction determines **how** they look.*

---

## 1. Visual Principles

1. **Three-Value Readability at Every Scale:** Every view should read immediately in three clear tonal groups — **warm sunlit snow** (bright ivory-gold), **cool alpine shadow & rock** (periwinkle-cobalt to blue-slate), and **deep organic forest** (emerald-pine to spruce-teal).
2. **Continuous Forms Over Isolated Dots:** Forests read as *flowing blankets of interlocking canopies*, not spaced-out pepper dots. Cliffs read as *sculpted stepped rock masses*, not flat shaded triangles.
3. **Physical Weight & Contact:** Every building, pylon, rock outcrop, and tree meets the snow with a soft visual contact shadow or drifted snow collar — nothing looks pasted on.
4. **Restrained Micro-Contrast:** Keep snow surfaces clean and tactile so architectural silhouettes, pistes, and forest edges carry the composition without noisy high-frequency sparkle or moiré.

---

## 2. Material & Colour Direction

| Surface | Sunlit Colour Direction | Shadow / Crevice Direction | Tactile Finish & Form |
| --- | --- | --- | --- |
| **High-Alpine Powder** (`> 2,050 m`) | Warm ivory `#f3f4fa` | Periwinkle-cobalt `#84a6d6` | Soft matte (`roughness ~0.90`), broad wind-carved sastrugi forms, subtle rim scatter at low sun. |
| **Lower Valley Snow** (`< 1,680 m`) | Cool soft white `#cddae3` | Slate-blue `#708fb5` | Slightly firmer, softer transition into valley haze below `1,280 m`. |
| **Groomed Piste Surface** | Crisp clean snow `#fbfcff` | Soft ice-blue berm `#9cbcd9` | Satin-matte (`~0.55–0.65`), subtle **direction-aligned** groomer lanes (only visible close-up, fading cleanly at distance with zero swirl). Soft sculpted berm ridge framing edges. |
| **Valais Gneiss & Slate Rock** | Warm weathered taupe `#78736e` / mineral highlight `#a19687` | Deep cool blue-slate `#242b3a` / mid slate `#4d5466` | Angular, stepped, layered **3D rock formations** protruding from steep slopes (`> 28–32°`). |
| **Snow-on-Rock Transitions** | Bright ivory cap `#f5f7fc` | Crisp blue-shadow undercut | Driven by **upward normal + shelter/ledge curvature**: flat shelves hold thick rounded snow pillows; vertical faces shed snow cleanly into dark crevices. |
| **Forest Floor & Underlay** | Muted mossy pine `#456958` with soft dappled snow `#c8d9e6` | Deep cool pine-slate `#1e3b31` | High-res feathered mask aligned tightly to `swissTLM3D` + CHM canopy edge so the ground reads as shadowed undergrowth beneath the trees. |
| **Architecture (Valais Village)** | Warm larch timber `#a66f44`–`#b88154`, cream plaster `#eadbc5` | Cool slate roof `#384252`, deep chestnut timber `#61402e` | Handcrafted miniature clarity: strong roof silhouettes with **partial snow blankets** (retaining dark eave edges & slate bands so roofs pop against snow). Swiss red `#c92d27` reserved strictly for lift hubs, hospitality accents, and signage. |

---

## 3. Forest & Asset Hierarchy

### Tree Hierarchy (3-Tier Continuous Canopy)
1. **Hero Trees (close-up `< 250 m`, landmarks, ski-mode edges):**
   - Handcrafted stylized conifers (Blender-authored `.glb`, ~`350–650` tris): drooping layered scalloped boughs with soft curved snow pillows sitting *on top* of upper boughs, slight trunk taper, gentle GPU sway.
   - Species mix driven by elevation & aspect: **Alpine Spruce** (dominant emerald), **Swiss Stone Pine / Arolle** (fuller rounded crowns near mid/high slopes), **Subalpine Larch** (warm sage-olive/muted bronze winter accents in sunnier pockets), **Snow-Laden High-Slope Conifer** (near treeline `> 1,850 m`).
2. **Standard Trees (`250 m – 1,000 m`, chunked `InstancedMesh`):**
   - Simplified rounded silhouette (`~120–200` tris) sharing the same vertex-color palette and snow-cap shader response so LOD transitions stay invisible.
3. **Distant Forest (`> 1,000 m`, impostors + underlay):**
   - Cross-billboard or octahedral impostors (`4–8` tris/tree) resting over a **textured canopy underlay** baked into terrain chunks. Preserves continuous lush forest volume and soft edge feathering at Overview scale for a fraction of the GPU cost.

### Rock & Cliff Hierarchy
- **Macro:** `swissALTI3D` 2 m ridge and valley geometry.
- **Meso (new):** `4–6` modular stylized **Valais gneiss rock outcrop** `.glb` meshes placed via `InstancedMesh` along steep cliff bands, scree polygons, and ridge shoulders. Shaded with world-space slope-normal snow caps so rocks merge seamlessly into the terrain.
- **Micro:** Domain-warped triplanar foliation & crevice normal detail.

### Architecture & Landmarks Hierarchy
- **Hero Landmarks (custom Blender `.glb`):** *Cry d'Er*, *Les Violettes*, *Plaine Morte*, *Chetzeron*, *Arnouva* base stations — distinct concrete/glass/larch silhouettes with warm interior glow.
- **Standard Buildings (`swissBUILDINGS3D 3.0`):** Real footprints and roof heights in 2 batched draw calls, enhanced with deterministic per-building larch/cream/ochre wall palettes and partial roof-snow ratios so dark roof edges read clearly in village close-ups.
- **Props:** Swiss SKUS piste poles, safety nets, wooden signposts, lift pylons/carriers, and subtle chalet chimney smoke plumes.

---

## 4. Piste Surfaces & Edges

- **No floating double-edges:** Render pistes primarily inside the **crisp terrain shader + subtle terrain-conformed snow berm** rather than a hovering translucent polygon strip. Reserve difficulty-tinted overlays (blue/red/black) for an optional **Map Tint toggle** or clean, subtle edge markers.
- **Natural edge language:** Pistes cut cleanly through forest like real Alpine ski corridors, with soft snowcat-pushed berms along outer edges and smooth continuous flaring at merges/intersections.
- **Variable width fidelity:** Smooth, monotonic width transitions grounded in verified polygons/orthophotos; no abrupt jumps or pinched bottlenecks.

---

## 5. Lighting, Shadows & Miniature Camera Presentation

- **Default Lighting ("Crisp Mid-January Alpine"):** Low-to-mid warm ivory key sun (`~18–22°` elevation, `#fff0d2`) angled across the main ridges to carve long cool-blue sculptural shadows (`#5e86c2` / `#3b5882` hemisphere bounce).
- **Golden Hour Preset:** Dramatic low apricot sun (`~8–10°`, `#ffae60`) turning west-facing snow ribs warm peach while villages light up with subtle amber window glow (`#ffc466`).
- **Atmosphere:** Gentle height-based Rhône Valley mist below `1,280 m` blending cleanly into the Valais Alps horizon ring so the miniature never looks like a floating cut-out tile (optional tabletop cutaway skirt remains available in Layers).
- **Miniature Camera Feel:** Slightly tighter telephoto-like FOV (`40–45°` instead of wide distortion) gives natural miniature diorama compression. Smooth damped orbiting and gentle pitch limits keep the mountain feeling substantial and handcrafted.

---

## 6. Visual References & Borrowed Characteristics

| Reference | Characteristics to Borrow | What to Avoid |
| --- | --- | --- |
| **Swiss Ski-Resort Panorama Paintings (e.g., Heinrich Berann tradition)** | Sweeping sculptural ridge lighting, warm-sun vs. cool-cobalt shadow clarity, readable winding ski corridors cutting cleanly through lush dark-emerald forests. | Hand-warped perspective distortion (we keep true LV95 geography). |
| **Lonely Mountains: Snow Riders** | Tactile matte snow, restrained colour harmony, rounded readable tree silhouettes, clear figure-ground contrast between groomed runs, powder, and dark rock. | Over-simplified mobile/low-poly terrain detail at close range. |
| **Architectural Topographic Models (Basswood & Painted Plaster Dioramas)** | Crisp village roof cadence, clean snow-to-slate contrast, calm telephoto framing, physical sense of scale and craftsmanship. | Lifeless monochrome white plaster. |
| **Modern Stylized Alpine Film Backgrounds (e.g., rounded snow pillows on conifers)** | Heavy layered boughs with soft perched snow cushions, organic irregular species clustering, warm larch winter accents breaking up uniform green. | Exaggerated chibi proportions or glossy plastic materials. |
