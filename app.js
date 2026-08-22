const API_BASE = "https://script.google.com/macros/s/AKfycbx7cbXUqEhBbsJKEeOvEIA_JQspWPChcIt_tgyz4a-AaSjJWSmfHzdmEl5CaDKMoGyN/exec";

const state = {
  practice: null,
  filter: "All",
};

// ---------- API ----------

async function apiGet(action, params = {}) {
  const url = new URL(API_BASE);
  url.searchParams.set("action", action);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  url.searchParams.set("_t", Date.now());
  const res = await fetch(url.toString(), { cache: "no-store" });
  return res.json();
}

// ---------- YouTube helpers ----------

function extractYouTubeId(url) {
  if (!url) return null;
  const patterns = [
    /youtu\.be\/([A-Za-z0-9_-]{6,})/,
    /youtube\.com\/shorts\/([A-Za-z0-9_-]{6,})/,
    /[?&]v=([A-Za-z0-9_-]{6,})/,
    /youtube\.com\/embed\/([A-Za-z0-9_-]{6,})/,
  ];
  for (const re of patterns) {
    const m = url.match(re);
    if (m) return m[1];
  }
  return null;
}

function embedUrl(youtubeLink) {
  const id = extractYouTubeId(youtubeLink);
  return id ? `https://www.youtube.com/embed/${id}?autoplay=1` : "";
}

// ---------- Load & render ----------

async function init() {
  try {
    state.practice = await apiGet("getPractice");
  } catch (err) {
    showLoadError();
    return;
  }
  document.getElementById("loading-state").hidden = true;
  document.getElementById("filter-row").hidden = false;
  render();
}

function showLoadError() {
  const el = document.getElementById("loading-state");
  el.innerHTML = `
    <p>Couldn't load the practice plan — the connection may be slow or down.</p>
    <button class="retry-btn" onclick="init()">Try again</button>
  `;
}

function render() {
  const p = state.practice;
  document.getElementById("date-heading").textContent = p.date || "Practice Plan";
  document.getElementById("subheading").textContent = p.startTime ? `Starts ${p.startTime}` : "";

  const used = p.drills.reduce((sum, d) => sum + (Number(d.duration) || 0), 0);
  const summaryEl = document.getElementById("time-summary");
  const trackEl = document.getElementById("progress-track");
  const fillEl = document.getElementById("progress-fill");
  if (p.totalDuration) {
    const remaining = p.totalDuration - used;
    summaryEl.textContent = remaining >= 0
      ? `${used} / ${p.totalDuration} min planned — ${remaining} min remaining`
      : `${used} / ${p.totalDuration} min planned — ${Math.abs(remaining)} min over`;
    trackEl.hidden = false;
    fillEl.style.width = `${Math.min(100, (used / p.totalDuration) * 100)}%`;
    fillEl.classList.toggle("over", remaining < 0);
  } else if (used) {
    summaryEl.textContent = `${used} min planned so far`;
    trackEl.hidden = true;
  } else {
    summaryEl.textContent = "";
    trackEl.hidden = true;
  }

  renderFilters();
  renderDrills();
}

function renderFilters() {
  const groups = new Set(state.practice.drills.map((d) => d.positionGroup).filter(Boolean));
  const row = document.getElementById("filter-row");
  const chips = ["All", ...Array.from(groups).sort()];
  row.innerHTML = chips
    .map((g) => `<button class="filter-chip ${g === state.filter ? "active" : ""}" data-group="${g}">${g}</button>`)
    .join("");
  row.querySelectorAll(".filter-chip").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.filter = btn.dataset.group;
      render();
    });
  });
}

function drillMatchesFilter(drill) {
  // A drill with no position group set isn't restricted to one group either,
  // same as "Full Team" — show it regardless of which filter is active.
  return state.filter === "All" || drill.positionGroup === state.filter ||
    drill.positionGroup === "Full Team" || !drill.positionGroup;
}

function renderDrills() {
  const listEl = document.getElementById("drill-list");
  const emptyEl = document.getElementById("empty-state");
  listEl.innerHTML = "";

  const visible = state.practice.drills
    .map((d, i) => ({ ...d, order: i + 1 }))
    .filter(drillMatchesFilter);

  if (visible.length === 0) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;

  visible.forEach((d) => listEl.appendChild(renderDrill(d)));
}

function renderDrill(drill) {
  const card = document.createElement("div");
  card.className = "drill-card";

  const hasVideo = !!extractYouTubeId(drill.youtubeLink);
  const meta = [drill.drillType, drill.duration ? `${drill.duration} min` : "", drill.equipment]
    .filter(Boolean)
    .join(" · ");

  card.innerHTML = `
    <div class="drill-main">
      <span class="order-badge">${drill.order}</span>
      ${drill.startTime ? `<span class="drill-time">${drill.startTime}</span>` : ""}
      <div class="drill-body">
        <p class="drill-name">${drill.drillName}</p>
        ${meta ? `<p class="drill-meta">${meta}</p>` : ""}
      </div>
      ${drill.positionGroup ? `<span class="position-tag">${drill.positionGroup}</span>` : ""}
      ${hasVideo ? `<span class="drill-expand-icon">▶</span>` : ""}
    </div>
    ${drill.notes ? `<div class="drill-notes">${drill.notes}</div>` : ""}
    <div class="drill-video">
      <button class="video-close-btn" aria-label="Close video">✕</button>
      <div class="video-slot"></div>
    </div>
  `;

  if (hasVideo) {
    card.querySelector(".drill-main").addEventListener("click", () => toggleExpand(card, drill));
    card.querySelector(".video-close-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      toggleExpand(card, drill);
    });
  }

  return card;
}

function toggleExpand(card, drill) {
  const wasExpanded = card.classList.contains("expanded");
  document.querySelectorAll(".drill-card.expanded").forEach((c) => {
    c.classList.remove("expanded");
    c.querySelector(".video-slot").innerHTML = "";
  });
  if (!wasExpanded) {
    card.classList.add("expanded");
    card.querySelector(".video-slot").innerHTML =
      `<iframe src="${embedUrl(drill.youtubeLink)}" allow="autoplay; encrypted-media" allowfullscreen></iframe>`;
  }
}

init();

// ---- Touch-only kiosk exit: hold the bottom-right corner for 3s ----
// Same mechanism as home-hub-dashboard (see that repo's HANDOFF.md for the
// full setup/registration details) - lets Kyle exit the kiosk from inside
// this app too, not just from the dashboard's home screen. Deliberately
// unmarked so it isn't something the players/family stumble into.
const EXIT_HOLD_MS = 3000;
const EXIT_ZONE_SIZE = 80; // px, bottom-right square
const exitHoldIndicator = document.getElementById("exit-hold-indicator");
let exitHoldTimer = null;

function inExitZone(x, y) {
  return x > window.innerWidth - EXIT_ZONE_SIZE && y > window.innerHeight - EXIT_ZONE_SIZE;
}

function startExitHold(e) {
  if (!inExitZone(e.clientX, e.clientY)) return;
  exitHoldIndicator.classList.add("active");
  exitHoldTimer = setTimeout(() => {
    window.location.href = "homehubadmin://exit";
  }, EXIT_HOLD_MS);
}

function cancelExitHold() {
  clearTimeout(exitHoldTimer);
  exitHoldTimer = null;
  exitHoldIndicator.classList.remove("active");
}

document.addEventListener("pointerdown", startExitHold);
document.addEventListener("pointerup", cancelExitHold);
document.addEventListener("pointercancel", cancelExitHold);
document.addEventListener("pointermove", (e) => {
  if (exitHoldTimer && !inExitZone(e.clientX, e.clientY)) cancelExitHold();
});
