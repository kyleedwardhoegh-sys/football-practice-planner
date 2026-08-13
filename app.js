const API_BASE = "https://script.google.com/macros/s/AKfycbx7cbXUqEhBbsJKEeOvEIA_JQspWPChcIt_tgyz4a-AaSjJWSmfHzdmEl5CaDKMoGyN/exec";

const state = {
  practiceDates: [],
  currentDate: null,
  periods: [],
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

// ---------- YouTube helpers (same approach as the workout hub) ----------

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

// ---------- Date helpers ----------

function parseLocalDate(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d);
}

function formatHeading(dateStr) {
  return parseLocalDate(dateStr).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });
}

function dateBadge(dateStr) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = parseLocalDate(dateStr);
  d.setHours(0, 0, 0, 0);
  if (d.getTime() === today.getTime()) return "Today";
  if (d.getTime() > today.getTime()) return "Next Practice";
  return "Past Practice";
}

// ---------- Load & render ----------

async function loadPractice(dateStr) {
  const data = await apiGet("getPractice", dateStr ? { date: dateStr } : {});
  state.currentDate = data.date;
  state.periods = data.periods || [];
  state.filter = "All";
  render();
}

async function init() {
  const [dates] = await Promise.all([apiGet("getPracticeDates")]);
  state.practiceDates = dates;
  await loadPractice();
}

function render() {
  document.getElementById("date-heading").textContent = formatHeading(state.currentDate);
  const badgeEl = document.getElementById("date-badge");
  badgeEl.textContent = dateBadge(state.currentDate);
  badgeEl.hidden = false;

  renderFilters();
  renderPeriods();
}

function renderFilters() {
  const groups = new Set();
  state.periods.forEach((p) => p.drills.forEach((d) => groups.add(d.positionGroup)));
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
  return state.filter === "All" || drill.positionGroup === state.filter || drill.positionGroup === "Full Team";
}

function renderPeriods() {
  const listEl = document.getElementById("period-list");
  const emptyEl = document.getElementById("empty-state");
  listEl.innerHTML = "";

  const visiblePeriods = state.periods
    .map((p) => ({ ...p, drills: p.drills.filter(drillMatchesFilter) }))
    .filter((p) => p.drills.length > 0);

  if (visiblePeriods.length === 0) {
    emptyEl.hidden = false;
    return;
  }
  emptyEl.hidden = true;

  visiblePeriods.forEach((period) => listEl.appendChild(renderPeriod(period)));
}

function renderPeriod(period) {
  const el = document.createElement("div");
  el.className = "period";

  const timeLabel = [period.startTime, period.duration ? `${period.duration} min` : ""]
    .filter(Boolean)
    .join(" · ");

  el.innerHTML = `
    <div class="period-header">
      <p class="period-name">${period.name || "Period"}</p>
      ${timeLabel ? `<span class="period-time">${timeLabel}</span>` : ""}
    </div>
    <div class="drills"></div>
  `;

  const drillsEl = el.querySelector(".drills");
  period.drills.forEach((d) => drillsEl.appendChild(renderDrill(d)));
  return el;
}

function renderDrill(drill) {
  const card = document.createElement("div");
  card.className = "drill-card";

  const hasVideo = !!extractYouTubeId(drill.youtubeLink);
  const meta = [drill.drillType, drill.equipment].filter(Boolean).join(" · ");

  card.innerHTML = `
    <div class="drill-main">
      <span class="position-tag">${drill.positionGroup}</span>
      <div class="drill-body">
        <p class="drill-name">${drill.drillName}</p>
        ${meta ? `<p class="drill-meta">${meta}</p>` : ""}
      </div>
      ${hasVideo ? `<span class="drill-expand-icon">▶</span>` : ""}
    </div>
    ${drill.notes ? `<div class="drill-notes">${drill.notes}</div>` : ""}
    <div class="drill-video"><div class="video-slot"></div></div>
  `;

  if (hasVideo) {
    card.querySelector(".drill-main").addEventListener("click", () => toggleExpand(card, drill));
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

// ---------- Prev/next navigation across actual practice dates ----------

document.getElementById("btn-prev").addEventListener("click", () => navigate(-1));
document.getElementById("btn-next").addEventListener("click", () => navigate(1));

function navigate(step) {
  const dates = state.practiceDates;
  if (dates.length === 0) return;
  let idx = dates.indexOf(state.currentDate);
  if (idx === -1) {
    // current date has no practice; anchor to nearest date in the requested direction
    idx = dates.findIndex((d) => d > state.currentDate);
    if (idx === -1) idx = dates.length;
    if (step > 0) idx -= 1;
  }
  const nextIdx = idx + step;
  if (nextIdx < 0 || nextIdx >= dates.length) return;
  loadPractice(dates[nextIdx]);
}

init();
