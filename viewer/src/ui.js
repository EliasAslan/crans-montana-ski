/**
 * Clean HUD, Layers Drawer, Feature Inspector, and Shortcut Controller.
 * Extracted from main.js to keep the 3D scene loop focused and maintainable.
 */

export const LAYER_PRESETS = {
  showcase: {
    "toggle-horizon": true,
    "toggle-cutaway": false,
    "toggle-contours": false,
    "toggle-buildings": true,
    "toggle-trees": true,
    "toggle-clouds": true,
    "toggle-snow": true,
    "toggle-skiers": true,
    "toggle-wireframe": false,
    "toggle-ribbons": true,
    "toggle-pistes": false,
    "toggle-piste-qa-width": false,
    "toggle-other-pistes": false,
    "toggle-anomalies": false,
    "toggle-gaps": false,
    "toggle-cables": true,
    "toggle-pylons": true,
    "toggle-carriers": true,
    "toggle-stations": true,
    "toggle-qa-stations": false,
    "toggle-ground-lifts": false,
    "toggle-labels": true,
  },
  qa: {
    "toggle-horizon": false,
    "toggle-cutaway": true,
    "toggle-contours": true,
    "toggle-buildings": false,
    "toggle-trees": false,
    "toggle-clouds": false,
    "toggle-snow": false,
    "toggle-skiers": false,
    "toggle-wireframe": false,
    "toggle-ribbons": false,
    "toggle-pistes": true,
    "toggle-piste-qa-width": true,
    "toggle-other-pistes": true,
    "toggle-anomalies": true,
    "toggle-gaps": true,
    "toggle-cables": true,
    "toggle-pylons": true,
    "toggle-carriers": false,
    "toggle-stations": false,
    "toggle-qa-stations": true,
    "toggle-ground-lifts": true,
    "toggle-labels": true,
  },
};

function esc(v) {
  return String(v ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
  );
}

export function createUIController({
  nav,
  sectorViews,
  getLayers,
  onPresetSelect,
  onShadowDirty,
  onSelectFeature,
  getMode = () => "map",
  setMode = null,
  isSkiMode = () => false,
  onClearInputs = null,
  onToggleSkiMode = null,
}) {
  const inspectorPanel = document.getElementById("inspector-panel");
  const inspectorEl = document.getElementById("inspector-content");
  const layersDrawer = document.getElementById("layers-drawer");
  const btnLayers = document.getElementById("btn-layers");
  const btnSearch = document.getElementById("btn-search");
  const searchPopover = document.getElementById("search-popover");
  const searchInput = document.getElementById("search-input");
  const searchResults = document.getElementById("search-results");
  const btnCompass = document.getElementById("btn-compass");
  const btnHelp = document.getElementById("btn-help");
  const helpPopover = document.getElementById("help-popover");
  const sectorDock = document.getElementById("sector-dock");
  const telemetryBar = document.getElementById("telemetry-bar");
  const specHud = document.getElementById("spectator-hud");
  const specDock = document.getElementById("spectator-dock");
  const specElev = document.getElementById("spec-elev");
  const specAgl = document.getElementById("spec-agl");
  const specSpeed = document.getElementById("spec-speed");
  const specHint = document.getElementById("spectator-hint");
  const btnSpecLock = document.getElementById("btn-spec-lock");
  const btnSpecResetSpeed = document.getElementById("btn-spec-reset-speed");
  const btnSpecKeys = document.getElementById("btn-spec-keys");
  const modeButtons = document.querySelectorAll(".app-mode-btn");
  const helpTabButtons = document.querySelectorAll(".help-tab-btn");
  const helpPanels = document.querySelectorAll(".help-tab-panel");
  const skiKeysPopover = document.getElementById("ski-keys-popover");
  const btnSkiKeys = document.getElementById("btn-ski-keys");

  let searchItems = [];
  let activeSearchIdx = -1;
  let lastRenderedMatches = [];

  // Populate sector dock buttons
  for (const view of sectorViews) {
    const btn = document.createElement("button");
    btn.className = `sector-btn${view.id === "overview" ? " active" : ""}`;
    btn.dataset.sector = view.id;
    btn.innerHTML = `<span class="kbd">${view.key}</span><span>${view.label}</span>`;
    btn.addEventListener("click", () => nav.flyToSector(view.id));
    sectorDock.appendChild(btn);
  }

  function updateSectorButtons(activeId) {
    sectorDock.querySelectorAll(".sector-btn").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.sector === activeId);
    });
  }

  function closeInspector() {
    inspectorPanel.classList.add("hidden");
    const { pisteLayers, liftLayers, worldLabels } = getLayers();
    pisteLayers?.highlight(null);
    liftLayers?.highlight(null);
    worldLabels?.setSelected(null);
  }

  function renderInspector(userData) {
    if (!userData) {
      closeInspector();
      return;
    }
    helpPopover.classList.add("hidden");
    btnHelp.classList.remove("active");
    if (window.innerWidth < 780) {
      layersDrawer.classList.add("hidden");
      btnLayers.classList.remove("active");
      btnLayers.setAttribute("aria-expanded", "false");
    }
    inspectorPanel.classList.remove("hidden");

    const actionsHtml = `
      <div class="inspector-actions">
        <button class="mini-btn" id="btn-focus-feature" title="Fly camera to feature">Focus</button>
        <button class="close-btn" id="btn-close-inspector" title="Close (Esc)">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round">
            <line x1="18" y1="6" x2="6" y2="18"></line>
            <line x1="6" y1="6" x2="18" y2="18"></line>
          </svg>
        </button>
      </div>
    `;

    let focusPoints = null;

    if (userData.featureType === "piste") {
      const p = userData.data;
      focusPoints = p.pointsLocal;
      const dotClass =
        p.difficulty === "blue" ? "dot-blue"
        : p.difficulty === "red" ? "dot-red"
        : p.difficulty === "black" ? "dot-black"
        : p.difficulty === "yellow_itinerary" ? "dot-yellow"
        : "";
      const anomalyBadges = (p.anomalies || []).map((a) => `<span class="tag tag-warn">${esc(a)}</span>`).join("");
      const subtitle = p.officialNumber
        ? `Run #${esc(p.officialNumber)} · ${esc(p.sourceRef)}`
        : `No ref tag · ${esc(p.sourceRef)}`;

      inspectorEl.innerHTML = `
        <div class="inspector-head">
          <div>
            <div class="inspector-title">${esc(p.name || "Unnamed in OSM")}</div>
            <div class="inspector-sub mono">${subtitle}</div>
          </div>
          ${actionsHtml}
        </div>
        <div class="tags-row">
          <span class="tag">${dotClass ? `<span class="dot ${dotClass}"></span>` : ""}${esc(p.difficulty)} (${esc(p.difficultyOsm)})</span>
          <span class="tag">${esc(p.pisteType)}</span>
          <span class="tag">${esc(p.verificationStatus)}</span>
        </div>
        <div class="kv-table">
          <span class="kv-k">Official ref</span><span class="kv-v">${p.officialNumber ? `#${esc(p.officialNumber)}` : "Missing in OSM"}</span>
          <span class="kv-k">Width (min/med/max)</span><span class="kv-v">${p.widthMedianM > 0 ? `${p.widthMinM}–${p.widthMedianM}–${p.widthMaxM} m` : "Un-groomed"}</span>
          <span class="kv-k">Width source</span><span class="kv-v">${esc(p.widthSource || "visual_estimate")} (${esc(p.widthConfidence || "low")})</span>
          <span class="kv-k">Length (2D / 3D)</span><span class="kv-v">${p.length2dM} m / ${p.length3dM} m</span>
          <span class="kv-k">Elevation</span><span class="kv-v">${p.elevationBottomM}–${p.elevationTopM} m</span>
          <span class="kv-k">Vertical drop</span><span class="kv-v">${p.verticalSpanM} m</span>
          <span class="kv-k">Avg / P95 slope</span><span class="kv-v">${p.avgSlopeDeg}° / ${p.p95SlopeDeg}°</span>
          <span class="kv-k">Max 30 m slope</span><span class="kv-v">${p.maxSlope30mDeg}°</span>
          <span class="kv-k">Net direction</span><span class="kv-v">${p.isNetUphill ? "Uphill (flagged)" : "Downhill"}</span>
        </div>
        ${anomalyBadges ? `<div class="section-title">Flags</div><div class="tags-row">${anomalyBadges}</div>` : ""}
        <div class="drawer-note" style="margin-top:12px;">${
          p.widthSource === "osm_polygon_area"
            ? "Widths sampled from mapped OSM area=yes polygon footprint. Groomed corduroy is baked into the terrain; trail tint ribbons are visual overlays."
            : p.widthSource === "hybrid_polygon_and_inferred"
              ? "Widths combine mapped OSM area=yes polygon segments with slope-adjusted estimates where polygon coverage ends."
              : "No mapped OSM polygon covers this run; width is a slope-adjusted estimate (not a verified measurement)."
        }</div>
      `;
    } else if (userData.featureType === "lift") {
      const l = userData.data;
      focusPoints = l.cablePathLocal || l.cableEndpointsLocal;
      const roleNote = userData.stationRole ? `${esc(userData.stationRole)} station · ` : "";
      const anomalyBadges = (l.anomalies || []).map((a) => `<span class="tag tag-warn">${esc(a)}</span>`).join("");
      const clipInfo = l.clippingCheck
        ? (l.clippingCheck.clipped_samples > 0
            ? `Clips DEM (${l.clippingCheck.max_penetration_m} m)`
            : "Clear of 2 m DEM")
        : "Unknown";

      inspectorEl.innerHTML = `
        <div class="inspector-head">
          <div>
            <div class="inspector-title">${esc(l.name || "Unnamed in OSM")}</div>
            <div class="inspector-sub mono">${roleNote}${esc(l.sourceRef)}</div>
          </div>
          ${actionsHtml}
        </div>
        <div class="tags-row">
          <span class="tag">${esc(l.liftType)}</span>
          <span class="tag">OSM ${esc(l.aerialwayOsm)}</span>
          <span class="tag">${esc(l.verificationStatus)}</span>
        </div>
        <div class="kv-table">
          <span class="kv-k">Cable mode</span><span class="kv-v">${esc(l.cableMode || "legacy")}</span>
          <span class="kv-k">OSM pylons</span><span class="kv-v">${l.pylonCount ?? 0}</span>
          <span class="kv-k">Terrain check</span><span class="kv-v">${esc(clipInfo)}</span>
          <span class="kv-k">Vertical rise</span><span class="kv-v">${l.verticalRiseM} m</span>
          <span class="kv-k">Cable (straight)</span><span class="kv-v">${l.straightCableLengthM} m</span>
          <span class="kv-k">Ground (DEM)</span><span class="kv-v">${l.terrainSlopeLengthM} m</span>
          <span class="kv-k">Avg slope</span><span class="kv-v">${l.avgSlopeDeg}°</span>
          <span class="kv-k">Base LV95</span><span class="kv-v">${l.baseStationLV95.map((n) => Math.round(n)).join(", ")}</span>
          <span class="kv-k">Top LV95</span><span class="kv-v">${l.topStationLV95.map((n) => Math.round(n)).join(", ")}</span>
        </div>
        ${anomalyBadges ? `<div class="section-title">Flags</div><div class="tags-row">${anomalyBadges}</div>` : ""}
        <div class="drawer-note" style="margin-top:12px;">${esc(l.geometryNote)} Stylized terminals and carriers support .glb overrides.</div>
      `;
    } else if (userData.featureType === "sector") {
      const s = userData.data;
      focusPoints = s.pointsLocal || (s.posLocal ? [s.posLocal] : null);
      const elevApprox = s.posLocal ? Math.round(1500 + s.posLocal[1] - 60) : null;
      inspectorEl.innerHTML = `
        <div class="inspector-head">
          <div>
            <div class="inspector-title">${esc(s.name)}</div>
            <div class="inspector-sub mono">Sector / Landmark</div>
          </div>
          ${actionsHtml}
        </div>
        <div class="tags-row">
          <span class="tag">Sector</span>
        </div>
        <div class="kv-table">
          <span class="kv-k">Approx. elevation</span><span class="kv-v">${elevApprox !== null ? `${elevApprox.toLocaleString()} m` : "—"}</span>
        </div>
        <div class="drawer-note" style="margin-top:12px;">Use Focus or press 1–7 to fly between major Crans-Montana sectors.</div>
      `;
    } else if (userData.featureType === "landmark") {
      const b = userData.data;
      focusPoints = [[b.x, b.y + 8, b.z]];
      inspectorEl.innerHTML = `
        <div class="inspector-head">
          <div>
            <div class="inspector-title">${esc(b.name || b.archetype)}</div>
            <div class="inspector-sub mono">${esc(b.osmId || "OSM")}</div>
          </div>
          ${actionsHtml}
        </div>
        <div class="tags-row">
          <span class="tag">${esc(b.archetype)}</span>
          <span class="tag">Landmark</span>
        </div>
        <div class="kv-table">
          <span class="kv-k">Elevation</span><span class="kv-v">${Math.round(b.elevM || 1500).toLocaleString()} m</span>
          <span class="kv-k">Footprint</span><span class="kv-v">${b.w ? `${b.w.toFixed(0)} × ${b.l.toFixed(0)} m` : "—"}</span>
          <span class="kv-k">Est. height</span><span class="kv-v">${b.h ? `${b.h.toFixed(1)} m` : "—"}</span>
        </div>
        <div class="drawer-note" style="margin-top:12px;">Building classification from OSM tags &amp; lift station proximity.</div>
      `;
    }

    document.getElementById("btn-close-inspector")?.addEventListener("click", closeInspector);
    document.getElementById("btn-focus-feature")?.addEventListener("click", () => {
      if (focusPoints) nav.focusFeaturePoints(focusPoints);
    });
  }

  function syncAllLayersFromDom() {
    const checked = (id) => Boolean(document.getElementById(id)?.checked);
    const L = getLayers();
    if (L.horizonRing) L.horizonRing.mesh.visible = checked("toggle-horizon");
    if (L.cutawaySkirtRef) L.cutawaySkirtRef.visible = checked("toggle-cutaway");
    if (L.setContoursRef) L.setContoursRef(checked("toggle-contours"));
    if (L.terrainMatRef) L.terrainMatRef.wireframe = checked("toggle-wireframe");
    if (L.buildingsLayer) L.buildingsLayer.group.visible = checked("toggle-buildings");
    if (L.sb3dPilotLayer) L.sb3dPilotLayer.group.visible = checked("toggle-buildings");
    if (L.chimneySmoke) L.chimneySmoke.points.visible = checked("toggle-buildings");
    if (L.forestLayer) L.forestLayer.group.visible = checked("toggle-trees");
    if (L.cloudsLayer) L.cloudsLayer.group.visible = checked("toggle-clouds");
    if (L.snowLayer) L.snowLayer.points.visible = checked("toggle-snow");
    if (L.ridgeSpindrift) L.ridgeSpindrift.points.visible = checked("toggle-snow");
    if (L.ambientSkiers) L.ambientSkiers.group.visible = checked("toggle-skiers");
    if (L.gapGroupRef) L.gapGroupRef.visible = checked("toggle-gaps");
    if (L.worldLabels) L.worldLabels.setVisible(checked("toggle-labels"));
    if (L.pisteLayers) {
      L.pisteLayers.ribbonGroup.visible = checked("toggle-ribbons");
      L.pisteLayers.downhillGroup.visible = checked("toggle-pistes");
      L.pisteLayers.otherGroup.visible = checked("toggle-other-pistes");
      L.pisteLayers.anomalyGroup.visible = checked("toggle-anomalies");
      L.pisteLayers.setWidthMode(checked("toggle-piste-qa-width") ? "qa" : "thin");
    }
    if (L.liftLayers) {
      L.liftLayers.cableGroup.visible = checked("toggle-cables");
      L.liftLayers.pylonGroup.visible = checked("toggle-pylons");
      L.liftLayers.carrierGroup.visible = checked("toggle-carriers");
      L.liftLayers.stationGroup.visible = checked("toggle-stations");
      L.liftLayers.qaStationGroup.visible = checked("toggle-qa-stations");
      L.liftLayers.groundGroup.visible = checked("toggle-ground-lifts");
    }
    onShadowDirty?.();
  }

  function applyLayerMode(mode) {
    const cfg = LAYER_PRESETS[mode];
    if (!cfg) return;
    for (const [id, val] of Object.entries(cfg)) {
      const el = document.getElementById(id);
      if (el) el.checked = val;
    }
    document.querySelectorAll(".mode-btn").forEach((b) => {
      b.classList.toggle("active", b.dataset.mode === mode);
    });
    layersDrawer.classList.toggle("qa-mode", mode === "qa");
    syncAllLayersFromDom();
  }

  function resetLayers() {
    applyLayerMode("showcase");
    const { pisteLayers, worldLabels } = getLayers();
    pisteLayers?.setDifficultyFilter("all");
    document.querySelectorAll("#piste-diff-filters .filter-pill").forEach((b) => {
      b.classList.toggle("active", b.dataset.diff === "all");
    });
    document.querySelectorAll("#label-tier-filters .filter-pill").forEach((b) => {
      b.classList.add("active");
      worldLabels?.setTierVisible(b.dataset.tier, true);
    });
  }

  function closeSearch() {
    if (!searchPopover) return;
    searchPopover.classList.add("hidden");
    searchInput?.blur();
    btnSearch?.classList.remove("active");
    btnSearch?.setAttribute("aria-expanded", "false");
  }

  function renderSearchMatches(query = "") {
    if (!searchResults) return;
    const q = query.trim().toLowerCase();
    const matches = [];
    for (const item of searchItems) {
      if (!q) {
        if (item.featured) matches.push(item);
        continue;
      }
      const idx = item.haystack.indexOf(q);
      if (idx === -1) continue;
      const score = item.titleLower.startsWith(q) ? 0 : idx;
      matches.push({ item, score });
    }
    const finalList = q
      ? matches.sort((a, b) => a.score - b.score || a.item.priority - b.item.priority).slice(0, 24).map((m) => m.item)
      : matches.slice(0, 14);
    lastRenderedMatches = finalList;
    activeSearchIdx = finalList.length > 0 ? 0 : -1;

    if (finalList.length === 0) {
      searchResults.innerHTML = `<div class="search-empty">No matching features</div>`;
      return;
    }
    searchResults.innerHTML = finalList
      .map(
        (m, i) => `
        <button type="button" class="search-item${i === activeSearchIdx ? " active" : ""}" data-sidx="${i}" role="option">
          <span class="search-item-title">${esc(m.title)}</span>
          <span class="search-item-sub mono">${esc(m.badge)}</span>
        </button>`
      )
      .join("");
    searchResults.querySelectorAll(".search-item").forEach((btn) => {
      btn.addEventListener("click", () => {
        const picked = lastRenderedMatches[Number(btn.dataset.sidx)];
        if (picked) {
          closeSearch();
          onSelectFeature?.(picked.meta, { focus: true });
        }
      });
    });
  }

  function closeHelp() {
    helpPopover.classList.add("hidden");
    btnHelp.classList.remove("active");
    btnHelp.setAttribute("aria-expanded", "false");
  }

  function setHelpTab(tabMode) {
    const t = tabMode === "ski" || tabMode === "spectator" ? tabMode : "map";
    helpTabButtons.forEach((b) => b.classList.toggle("active", b.dataset.helpTab === t));
    helpPanels.forEach((p) => p.classList.toggle("hidden", p.dataset.helpPanel !== t));
  }

  function openHelpForCurrentMode() {
    setHelpTab(getMode());
    const willOpen = helpPopover.classList.contains("hidden");
    if (willOpen) {
      closeInspector();
      closeSearch();
      if (skiKeysPopover) {
        skiKeysPopover.classList.add("hidden");
        btnSkiKeys?.classList.remove("active");
        btnSkiKeys?.setAttribute("aria-expanded", "false");
      }
      helpPopover.classList.remove("hidden");
      btnHelp.classList.add("active");
      btnHelp.setAttribute("aria-expanded", "true");
    } else {
      closeHelp();
    }
  }

  function syncModeUI(activeMode) {
    modeButtons.forEach((b) => {
      const isAct = b.dataset.appMode === activeMode;
      b.classList.toggle("active", isAct);
      b.setAttribute("aria-pressed", String(isAct));
    });
    const isOrbit = activeMode === "map";
    const isSpec = activeMode === "spectator";
    if (sectorDock) sectorDock.classList.toggle("hidden", !isOrbit);
    if (telemetryBar) telemetryBar.classList.toggle("hidden", !isOrbit);
    if (specHud) specHud.classList.toggle("hidden", !isSpec);
    if (specDock) specDock.classList.toggle("hidden", !isSpec);
    if (specHint) {
      specHint.classList.toggle("hidden", !isSpec);
      if (isSpec) specHint.classList.remove("dimmed");
    }
    if (!isOrbit) closeInspector();
    if (!helpPopover.classList.contains("hidden")) setHelpTab(activeMode);
  }

  function updateSpectatorHud(stats) {
    if (!stats) return;
    if (specElev) specElev.textContent = `${stats.elevM.toLocaleString("en-US")} m`;
    if (specAgl) specAgl.textContent = stats.aglM !== null ? `AGL ${stats.aglM.toLocaleString("en-US")} m` : "AGL —";
    if (specSpeed) specSpeed.textContent = `${stats.flySpeedMs} m/s`;
    if (specHint) {
      specHint.classList.toggle("dimmed", Boolean(stats.hasMoved || stats.pointerLocked));
    }
    if (btnSpecLock) {
      btnSpecLock.textContent = stats.pointerLocked ? "Locked (Esc)" : "Lock Mouse";
      btnSpecLock.classList.toggle("active", Boolean(stats.pointerLocked));
    }
  }

  function updateDynamicCounts({ buildingsTotal, pylonsTotal }) {
    const bLabel = document.getElementById("label-buildings-count");
    if (bLabel && buildingsTotal > 0) {
      bLabel.textContent = `Buildings (${buildingsTotal.toLocaleString("en-US")})`;
    }
    const pLabel = document.getElementById("label-pylons-count");
    if (pLabel && pylonsTotal > 0) {
      pLabel.textContent = `Pylons (${pylonsTotal.toLocaleString("en-US")})`;
    }
  }

  function toggleSearch() {
    if (!searchPopover) return;
    const willOpen = searchPopover.classList.contains("hidden");
    if (willOpen) {
      onClearInputs?.();
      closeHelp();
      layersDrawer.classList.add("hidden");
      btnLayers.classList.remove("active");
      btnLayers.setAttribute("aria-expanded", "false");
      searchPopover.classList.remove("hidden");
      btnSearch?.classList.add("active");
      btnSearch?.setAttribute("aria-expanded", "true");
      renderSearchMatches(searchInput?.value || "");
      searchInput?.focus();
    } else {
      closeSearch();
    }
  }

  function setSearchIndex({ pistes = [], lifts = [], sectors = [], buildings = [] }) {
    const out = [];
    for (const s of sectors) {
      const title = s.name;
      out.push({
        title,
        titleLower: title.toLowerCase(),
        badge: "Sector",
        priority: 0,
        featured: true,
        haystack: `${title} sector peak village`.toLowerCase(),
        meta: {
          featureType: "sector",
          data: {
            id: `sector_${title.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
            name: title,
            pointsLocal: [s.pos],
            posLocal: s.pos,
          },
        },
      });
    }
    const seenLift = new Set();
    for (const l of lifts) {
      if (!l.name || seenLift.has(l.id)) continue;
      seenLift.add(l.id);
      const badge = (l.liftType || "lift").replace(/_/g, " ");
      out.push({
        title: l.name,
        titleLower: l.name.toLowerCase(),
        badge,
        priority: 1,
        featured: !l.isSurfaceLift,
        haystack: `${l.name} ${badge} lift station`.toLowerCase(),
        meta: { featureType: "lift", data: l },
      });
    }
    const seenPiste = new Map();
    for (const p of pistes) {
      if (p.pisteType !== "downhill" || (!p.name && !p.officialNumber)) continue;
      const key = p.name || `#${p.officialNumber}`;
      const prev = seenPiste.get(key);
      if (!prev || (p.length3dM || 0) > (prev.length3dM || 0)) seenPiste.set(key, p);
    }
    for (const p of seenPiste.values()) {
      const title = p.officialNumber && p.name ? `${p.officialNumber} · ${p.name}` : (p.name || `Run #${p.officialNumber}`);
      const badge = (p.difficulty || "piste").replace("_itinerary", "");
      out.push({
        title,
        titleLower: title.toLowerCase(),
        badge,
        priority: 2,
        featured: false,
        haystack: `${title} ${p.officialNumber || ""} ${badge} piste run`.toLowerCase(),
        meta: { featureType: "piste", data: p },
      });
    }
    for (const b of buildings) {
      if (!b.isLandmark || !b.name) continue;
      const badge = (b.archetype || "landmark").replace("_landmark", "").replace("_commercial", "");
      out.push({
        title: b.name,
        titleLower: b.name.toLowerCase(),
        badge,
        priority: 3,
        featured: b.archetype === "restaurant" && (b.elevM || 0) >= 2000,
        haystack: `${b.name} ${b.archetype} landmark poi`.toLowerCase(),
        meta: { featureType: "landmark", data: b },
      });
    }
    searchItems = out;
  }

  btnSearch?.addEventListener("click", toggleSearch);
  searchInput?.addEventListener("input", () => renderSearchMatches(searchInput.value));
  searchInput?.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeSearch();
    } else if (e.key === "ArrowDown" && lastRenderedMatches.length > 0) {
      e.preventDefault();
      activeSearchIdx = (activeSearchIdx + 1) % lastRenderedMatches.length;
      searchResults?.querySelectorAll(".search-item").forEach((b, i) => b.classList.toggle("active", i === activeSearchIdx));
    } else if (e.key === "ArrowUp" && lastRenderedMatches.length > 0) {
      e.preventDefault();
      activeSearchIdx = (activeSearchIdx - 1 + lastRenderedMatches.length) % lastRenderedMatches.length;
      searchResults?.querySelectorAll(".search-item").forEach((b, i) => b.classList.toggle("active", i === activeSearchIdx));
    } else if (e.key === "Enter" && activeSearchIdx >= 0 && lastRenderedMatches[activeSearchIdx]) {
      e.preventDefault();
      const picked = lastRenderedMatches[activeSearchIdx];
      closeSearch();
      onSelectFeature?.(picked.meta, { focus: true });
    }
  });

  function toggleLayersDrawer() {
    closeSearch();
    const isHidden = layersDrawer.classList.toggle("hidden");
    btnLayers.classList.toggle("active", !isHidden);
    btnLayers.setAttribute("aria-expanded", String(!isHidden));
    if (!isHidden && window.innerWidth < 780) closeInspector();
  }

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      btn.blur();
      const targetMode = btn.dataset.appMode;
      if (setMode) setMode(targetMode);
      else if (targetMode === "ski" || getMode() === "ski") onToggleSkiMode?.();
    });
  });

  helpTabButtons.forEach((btn) => {
    btn.addEventListener("click", () => setHelpTab(btn.dataset.helpTab));
  });

  btnSpecLock?.addEventListener("click", () => {
    btnSpecLock.blur();
    if (nav.isPointerLocked?.()) nav.exitPointerLock?.();
    else nav.requestPointerLock?.();
  });
  btnSpecResetSpeed?.addEventListener("click", () => {
    btnSpecResetSpeed.blur();
    nav.resetSpectatorSpeed?.();
  });
  btnSpecKeys?.addEventListener("click", () => {
    btnSpecKeys.blur();
    openHelpForCurrentMode();
  });
  nav.onPointerLockChange?.(() => updateSpectatorHud(nav.getSpectatorStats?.()));

  btnLayers.addEventListener("click", toggleLayersDrawer);
  btnCompass.addEventListener("click", () => nav.alignNorth());
  btnHelp.addEventListener("click", () => {
    btnHelp.blur();
    openHelpForCurrentMode();
  });

  // Click-outside dismissal for transient popovers (never blocks 3D canvas interactions)
  document.addEventListener("pointerdown", (e) => {
    const t = e.target;
    if (!helpPopover.classList.contains("hidden") && !helpPopover.contains(t) && !btnHelp.contains(t) && !btnSpecKeys?.contains(t)) {
      closeHelp();
    }
    if (searchPopover && !searchPopover.classList.contains("hidden") && !searchPopover.contains(t) && !btnSearch?.contains(t)) {
      closeSearch();
    }
    if (skiKeysPopover && !skiKeysPopover.classList.contains("hidden") && !skiKeysPopover.contains(t) && !btnSkiKeys?.contains(t)) {
      skiKeysPopover.classList.add("hidden");
      btnSkiKeys?.classList.remove("active");
      btnSkiKeys?.setAttribute("aria-expanded", "false");
    }
  }, { capture: true });

  function bindLayerEvents() {
    document.querySelectorAll(".preset-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        onPresetSelect(btn.dataset.preset);
        document.querySelectorAll(".preset-btn").forEach((b) => {
          b.classList.toggle("active", b.dataset.preset === btn.dataset.preset);
        });
      });
    });

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => applyLayerMode(btn.dataset.mode));
    });
    document.getElementById("btn-reset-layers").addEventListener("click", resetLayers);

    layersDrawer.querySelectorAll('input[type="checkbox"]').forEach((inp) => {
      inp.addEventListener("change", syncAllLayersFromDom);
    });

    document.querySelectorAll("#piste-diff-filters .filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("#piste-diff-filters .filter-pill").forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");
        getLayers().pisteLayers?.setDifficultyFilter(btn.dataset.diff);
      });
    });

    document.querySelectorAll("#label-tier-filters .filter-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const next = !btn.classList.contains("active");
        btn.classList.toggle("active", next);
        getLayers().worldLabels?.setTierVisible(btn.dataset.tier, next);
      });
    });
  }

  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    if (k === "escape") {
      // Release pointer lock first without forcibly closing Spectator mode or open state
      if (document.pointerLockElement) return;
      closeInspector();
      closeSearch();
      layersDrawer.classList.add("hidden");
      btnLayers.classList.remove("active");
      btnLayers.setAttribute("aria-expanded", "false");
      closeHelp();
      if (skiKeysPopover) {
        skiKeysPopover.classList.add("hidden");
        btnSkiKeys?.classList.remove("active");
        btnSkiKeys?.setAttribute("aria-expanded", "false");
      }
      return;
    }
    if (e.target && (e.target.isContentEditable || e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.tagName === "SELECT")) return;
    if (k === "l") toggleLayersDrawer();
    else if (k === "/") {
      e.preventDefault();
      toggleSearch();
    } else if (k === "g") {
      // Toggle Minecraft-style Free Spectator camera cleanly from any mode
      if (setMode) setMode(getMode() === "spectator" ? "map" : "spectator");
    } else if (k === "p" && getMode() === "spectator") {
      if (nav.isPointerLocked?.()) nav.exitPointerLock?.();
      else nav.requestPointerLock?.();
    } else if (k === "r") {
      if (getMode() === "map") nav.flyToSector("overview");
      else if (getMode() === "spectator") nav.resetSpectatorSpeed?.();
    } else if (k === "h") {
      const chk = document.getElementById("toggle-labels");
      if (chk) {
        chk.checked = !chk.checked;
        getLayers().worldLabels?.setVisible(chk.checked);
      }
    } else if (k >= "1" && k <= "7") {
      if (isSkiMode()) return;
      const idx = Number(k) - 1;
      if (sectorViews[idx]) {
        if (getMode() !== "map" && setMode) setMode("map");
        nav.flyToSector(sectorViews[idx].id);
      }
    }
  });

  return {
    updateSectorButtons,
    closeInspector,
    renderInspector,
    syncAllLayersFromDom,
    syncModeUI,
    updateSpectatorHud,
    updateDynamicCounts,
    bindLayerEvents,
    setSearchIndex,
  };
}
