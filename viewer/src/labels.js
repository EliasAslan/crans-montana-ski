import * as THREE from "three";

/**
 * Crisp fixed screen-space HTML/CSS world labels with priority-based
 * screen-space overlap culling and smooth distance opacity fading.
 * Higher priority tiers (sectors/peaks > aerial lifts > downhill pistes)
 * win overlap checks so close-ups stay sharp and wide views stay clean.
 */

function buildGroundedSectorAnchors(pistes, lifts) {
  const anchors = [];
  const added = new Set();
  const add = (name, pos, elevOffset = 65) => {
    if (!pos || added.has(name)) return;
    added.add(name);
    anchors.push({ name, pos: [pos[0], pos[1] + elevOffset, pos[2]] });
  };

  for (const l of lifts) {
    const nm = (l.name || "").toLowerCase();
    if (nm.includes("plaine morte")) add("Plaine Morte", l.topStationLocal, 75);
    if (nm.includes("bellalui")) add("Bella Lui", l.topStationLocal, 70);
    if (nm.includes("arnouva - cry")) {
      add("Cry d'Er", l.topStationLocal, 75);
      add("Arnouva", l.baseStationLocal, 55);
    }
    if (nm.includes("marolires - violettes")) add("Les Violettes", l.topStationLocal, 65);
    if (nm.includes("barzettes - marolires")) add("Les Barzettes", l.baseStationLocal, 55);
    if (nm.includes("crans-merb")) add("Crans", l.baseStationLocal, 60);
    if (nm.includes("montana - arnouva")) add("Montana", l.baseStationLocal, 60);
    if (nm.includes("toula")) add("Mont Bonvin", l.topStationLocal, 70);
    if (nm.includes("tsa")) add("La Tsa", l.baseStationLocal, 50);
  }
  // Add Chetseron after primary hub Cry d'Er so Cry d'Er wins overlap checks in Overview
  for (const l of lifts) {
    const nm = (l.name || "").toLowerCase();
    if (nm.includes("chetseron")) add("Chetseron", l.topStationLocal, 55);
  }
  for (const p of pistes) {
    const nm = (p.name || "").toLowerCase();
    if (nm.includes("aminona inferieure") && p.pointsLocal?.length) {
      add("Aminona", p.pointsLocal[p.pointsLocal.length - 1], 60);
    }
  }
  return anchors;
}

export function createWorldLabels(pistes, lifts, overlayEl, onSelect = null) {
  overlayEl.innerHTML = "";
  const entries = [];
  let visible = true;
  let selectedId = null;
  const tierEnabled = { 1: true, 2: true, 3: true }; // 1=sectors, 2=lifts, 3=pistes

  function addLabel(text, posArr, tierClass, priority, distCfg, featureMeta = null, subText = "") {
    const el = document.createElement("button");
    el.type = "button";
    el.className = `map-label ${tierClass}`;
    if (subText) {
      el.innerHTML = `<span>${text}</span><span class="map-label-elev">${subText}</span>`;
    } else {
      el.textContent = text;
    }
    el.title = `Inspect & focus ${text}${subText ? ` (${subText})` : ""}`;
    el.style.display = "none";
    const fId = featureMeta?.data?.id || featureMeta?.data?.osmId || null;
    if (featureMeta && onSelect) {
      el.addEventListener("pointerdown", (e) => e.stopPropagation());
      el.addEventListener("click", (e) => {
        e.stopPropagation();
        onSelect(featureMeta, { focus: true });
      });
    }
    overlayEl.appendChild(el);
    entries.push({
      el,
      featureId: fId,
      pos: new THREE.Vector3(posArr[0], posArr[1], posArr[2]),
      priority,
      ...distCfg,
      halfW: Math.max(28, (text.length + subText.length * 0.85) * 3.8 + 14),
      halfH: 11,
      lastVisible: false,
      lastOpacity: "",
      lastX: -9999,
      lastY: -9999,
    });
  }

  // Tier 1 (highest priority): 12 grounded sectors/peaks with elevation
  const sectors = buildGroundedSectorAnchors(pistes, lifts);
  for (const s of sectors) {
    const approxElev = Math.round(1500 + (s.pos[1] - 60));
    const elevStr = approxElev > 1000 && approxElev < 3200 ? `${approxElev.toLocaleString("en-US")} m` : "";
    addLabel(
      s.name,
      s.pos,
      "map-label-sector",
      1,
      {
        minDist: 180,
        fadeInEnd: 450,
        fadeOutStart: 12000,
        maxDist: 17500,
      },
      {
        featureType: "sector",
        data: {
          id: `sector_${s.name.toLowerCase().replace(/[^a-z0-9]+/g, "_")}`,
          name: s.name,
          pointsLocal: [s.pos],
          posLocal: s.pos,
        },
      },
      elevStr
    );
  }

  // Tier 2: Named aerial lifts (scale-smart: reveals below ~4.2 km)
  let liftLabelCount = 0;
  for (const l of lifts) {
    if (!l.name || l.isSurfaceLift) continue;
    const pts = l.cablePathLocal || l.cableEndpointsLocal;
    const mid = pts[Math.floor(pts.length / 2)];
    addLabel(
      l.name,
      [mid[0], mid[1] + 28, mid[2]],
      "map-label-lift",
      2,
      {
        minDist: 120,
        fadeInEnd: 280,
        fadeOutStart: 2800,
        maxDist: 4200,
      },
      { featureType: "lift", data: l }
    );
    liftLabelCount++;
  }

  // Tier 3: Deduplicated named downhill pistes (scale-smart: reveals below ~2.4 km)
  const bestByName = new Map();
  for (const p of pistes) {
    if (p.pisteType !== "downhill" || !p.name || !p.pointsLocal?.length) continue;
    const prev = bestByName.get(p.name);
    if (!prev || (p.length3dM || 0) > (prev.length3dM || 0)) {
      bestByName.set(p.name, p);
    }
  }
  for (const p of bestByName.values()) {
    const mid = p.pointsLocal[Math.floor(p.pointsLocal.length / 2)];
    const labelText = p.officialNumber ? `${p.officialNumber} · ${p.name}` : p.name;
    const diffClass =
      p.difficulty === "blue" ? "map-label-blue"
      : p.difficulty === "red" ? "map-label-red"
      : p.difficulty === "black" ? "map-label-black"
      : p.difficulty === "yellow_itinerary" ? "map-label-yellow"
      : "map-label-piste";
    addLabel(
      labelText,
      [mid[0], mid[1] + 16, mid[2]],
      `map-label-piste ${diffClass}`,
      3,
      {
        minDist: 70,
        fadeInEnd: 180,
        fadeOutStart: 1600,
        maxDist: 2400,
      },
      { featureType: "piste", data: p }
    );
  }

  // Entries are already ordered by priority (1 -> 2 -> 3).
  const proj = new THREE.Vector3();

  function setVisible(v) {
    visible = v;
    overlayEl.style.display = v ? "block" : "none";
  }

  function setTierVisible(tierKey, enabled) {
    const map = { sectors: 1, lifts: 2, pistes: 3 };
    const p = map[tierKey];
    if (p) tierEnabled[p] = enabled;
  }

  function hideEntry(e) {
    if (e.lastVisible) {
      e.el.style.display = "none";
      e.lastVisible = false;
    }
  }

  function updateLabels(camera, width, height) {
    if (!visible) return;
    const camPos = camera.position;
    const placed = [];
    const pad = 6;

    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      if (!tierEnabled[e.priority]) {
        hideEntry(e);
        continue;
      }
      const d = camPos.distanceTo(e.pos);
      if (d < e.minDist || d > e.maxDist) {
        hideEntry(e);
        continue;
      }

      proj.copy(e.pos).project(camera);
      if (proj.z > 1.0 || proj.x < -1.05 || proj.x > 1.05 || proj.y < -1.05 || proj.y > 1.05) {
        hideEntry(e);
        continue;
      }

      const sx = (proj.x * 0.5 + 0.5) * width;
      const sy = (-proj.y * 0.5 + 0.5) * height;

      // Keep world labels clear of top header chrome and bottom sector dock
      if (sy < 70 || sy > height - 74) {
        hideEntry(e);
        continue;
      }

      const x0 = sx - e.halfW - pad;
      const x1 = sx + e.halfW + pad;
      const y0 = sy - e.halfH * 2 - pad;
      const y1 = sy + pad;

      let overlaps = false;
      for (let j = 0; j < placed.length; j++) {
        const b = placed[j];
        if (x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) {
        hideEntry(e);
        continue;
      }

      let alpha = 1.0;
      if (d < e.fadeInEnd) {
        alpha = (d - e.minDist) / Math.max(e.fadeInEnd - e.minDist, 1);
      } else if (d > e.fadeOutStart) {
        alpha = 1.0 - (d - e.fadeOutStart) / Math.max(e.maxDist - e.fadeOutStart, 1);
      }

      if (!e.lastVisible) {
        e.el.style.display = "block";
        e.lastVisible = true;
      }
      const opStr = Math.min(Math.max(alpha, 0), 1).toFixed(2);
      if (opStr !== e.lastOpacity) {
        e.el.style.opacity = opStr;
        e.lastOpacity = opStr;
      }
      const rx = Math.round(sx * 2) * 0.5;
      const ry = Math.round(sy * 2) * 0.5;
      if (rx !== e.lastX || ry !== e.lastY) {
        e.el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
        e.lastX = rx;
        e.lastY = ry;
      }
      placed.push([x0, y0, x1, y1]);
    }
  }

  function setSelected(id) {
    selectedId = id || null;
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const isSel = Boolean(selectedId && e.featureId === selectedId);
      e.el.classList.toggle("selected", isSel);
    }
  }

  return {
    counts: {
      sectors: sectors.length,
      lifts: liftLabelCount,
      pistes: bestByName.size,
      total: entries.length,
    },
    sectors,
    setVisible,
    setTierVisible,
    setSelected,
    updateLabels,
  };
}
