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
    "toggle-ribbons": false,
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
}) {
  const inspectorPanel = document.getElementById("inspector-panel");
  const inspectorEl = document.getElementById("inspector-content");
  const layersDrawer = document.getElementById("layers-drawer");
  const btnLayers = document.getElementById("btn-layers");
  const btnCompass = document.getElementById("btn-compass");
  const btnHelp = document.getElementById("btn-help");
  const helpPopover = document.getElementById("help-popover");
  const sectorDock = document.getElementById("sector-dock");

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
    const { pisteLayers, liftLayers } = getLayers();
    pisteLayers?.highlight(null);
    liftLayers?.highlight(null);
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
          <span class="kv-k">Length (2D / 3D)</span><span class="kv-v">${p.length2dM} m / ${p.length3dM} m</span>
          <span class="kv-k">Elevation</span><span class="kv-v">${p.elevationBottomM}–${p.elevationTopM} m</span>
          <span class="kv-k">Vertical drop</span><span class="kv-v">${p.verticalSpanM} m</span>
          <span class="kv-k">Avg / P95 slope</span><span class="kv-v">${p.avgSlopeDeg}° / ${p.p95SlopeDeg}°</span>
          <span class="kv-k">Max 30 m slope</span><span class="kv-v">${p.maxSlope30mDeg}°</span>
          <span class="kv-k">Net direction</span><span class="kv-v">${p.isNetUphill ? "Uphill (flagged)" : "Downhill"}</span>
        </div>
        ${anomalyBadges ? `<div class="section-title">Flags</div><div class="tags-row">${anomalyBadges}</div>` : ""}
        <div class="drawer-note" style="margin-top:12px;">${esc(p.geometryNote)} Groomed corduroy is baked into the terrain; trail tint ribbons are visual-only.</div>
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

  function toggleLayersDrawer() {
    const isHidden = layersDrawer.classList.toggle("hidden");
    btnLayers.classList.toggle("active", !isHidden);
    btnLayers.setAttribute("aria-expanded", String(!isHidden));
    if (!isHidden && window.innerWidth < 780) closeInspector();
  }

  btnLayers.addEventListener("click", toggleLayersDrawer);
  btnCompass.addEventListener("click", () => nav.alignNorth());
  btnHelp.addEventListener("click", () => {
    const isHidden = helpPopover.classList.toggle("hidden");
    btnHelp.classList.toggle("active", !isHidden);
    btnHelp.setAttribute("aria-expanded", String(!isHidden));
    if (!isHidden) closeInspector();
  });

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
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    const k = e.key.toLowerCase();
    if (k === "l") toggleLayersDrawer();
    else if (k === "r") nav.flyToSector("overview");
    else if (k === "escape") {
      closeInspector();
      layersDrawer.classList.add("hidden");
      btnLayers.classList.remove("active");
      btnLayers.setAttribute("aria-expanded", "false");
      helpPopover.classList.add("hidden");
      btnHelp.classList.remove("active");
    } else if (k === "h") {
      const chk = document.getElementById("toggle-labels");
      if (chk) {
        chk.checked = !chk.checked;
        getLayers().worldLabels?.setVisible(chk.checked);
      }
    } else if (k >= "1" && k <= "7") {
      const idx = Number(k) - 1;
      if (sectorViews[idx]) nav.flyToSector(sectorViews[idx].id);
    }
  });

  return {
    updateSectorButtons,
    closeInspector,
    renderInspector,
    syncAllLayersFromDom,
    bindLayerEvents,
  };
}
