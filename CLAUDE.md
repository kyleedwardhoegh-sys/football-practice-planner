# Football Head Coach — Practice Planner

Coach-facing tool for planning and running practices for the Maple Grove
Crimson team (5th grade tackle, coached by Kyle Hoegh & Barber). Built using
the same reusable pattern as the sibling `HomeHub-Web` repo — see
`C:\Users\Owner\source\repos\HomeHub-Web\HANDOFF.md` Part 1 for the
architecture rationale and hard-won gotchas (Apps Script redirect/CORS
quirks, the `[hidden]` CSS trap, cache-busting GETs, etc.) — those apply
here too and shouldn't be re-discovered from scratch.

**This file didn't exist before 2026-08-22** — it was reconstructed by
reading the actual code, so treat anything below as "best understanding,
verify with Kyle" rather than gospel, and correct it as you go.

## What's live

- Public app (canonical, migrated from GitHub Pages 2026-08-22):
  `https://football-practice-planner-hoegh-home.vercel.app/` — Vercel
  project under the `hoegh-home` team, auto-deploys on push to `main`;
  Deployment Protection is off so it's reachable without a Vercel login.
- Coach guide page: `https://football-practice-planner-hoegh-home.vercel.app/guide.html`
  — there is also a Claude Artifact titled "Practice Planner — Coach Guide"
  (published 2026-08-13) that may contain the same or overlapping content.
  These two haven't been reconciled — check with Kyle before assuming
  `guide.html` is the single source of truth, and consider whether the
  Artifact should be retired once it's confirmed redundant.
- Source repo: `https://github.com/kyleedwardhoegh-sys/football-practice-planner`
  (public, still auto-deploys to Pages too, but that URL is no longer
  canonical — nothing points to it anymore)
- Apps Script API base (from `app.js`):
  `https://script.google.com/macros/s/AKfycbx7cbXUqEhBbsJKEeOvEIA_JQspWPChcIt_tgyz4a-AaSjJWSmfHzdmEl5CaDKMoGyN/exec`
- Local clone: `C:\Users\Owner\source\repos\football-practice-planner`
- Backend source of truth kept in git: `apps-script/practice_planner_backend.gs`
  (the *live* copy is in the Sheet's Extensions → Apps Script editor — paste
  the git version in fresh before editing, per the sibling repo's gotcha #7)

## Data model (Google Sheet, 2 tabs)

1. **Drill Library** — Drill Name, YouTube Link, Position Group (QB/RB/WR/
   OL/DL/LB/DB/Special Teams/Full Team), Drill Type (Blocking/Tackling/
   Route Running/Ball Security/Conditioning/Agility/Special Teams/
   Fundamentals), Typical Duration (min), Equipment, Notes. The reusable
   catalog — coach maintains this.
2. **Practice Plan** — a single *current/live* practice, not a history:
   an info block (Practice Date, Start Time, Total Duration) plus a simple
   ordered list of drills. Picking a Drill Name auto-fills Position Group /
   Duration / Notes from the Library via an `onEdit` trigger; Start Time
   cascades automatically down the list from the practice Start Time, and
   row 4 shows a live used/remaining time readout. Old practices are **not
   archived** — re-planning overwrites the current one. If practice history
   becomes something Kyle wants, that's a real gap versus HomeHub-Web
   (which does have an append-only Completion Log) — don't assume it's
   there.

## API contract (`apps-script/practice_planner_backend.gs`)

- `GET ?action=getPractice` → `{ date, startTime, totalDuration, drills[] }`,
  each drill merged from the Practice Plan row + its Drill Library entry
  (adds `youtubeLink`, `drillType`, `equipment`).
- `GET ?action=getLibrary` → the full Drill Library as objects.
- No POST endpoints — this app is read-only from the frontend; all editing
  happens directly in the Sheet (coach-facing, not touchscreen-facing).

## Frontend (`index.html` / `app.js` / `styles.css`)

- Single page, drill-list view, no router.
- Position-group filter chips (auto-derived from whatever groups appear in
  the current practice).
- Tap a drill to expand an inline autoplaying YouTube embed.
- Time-used/remaining progress bar against Total Duration, with an
  "over" state.
- `_t=Date.now()` cache-busting + `cache: "no-store"` on the GET, same
  pattern as HomeHub-Web.

## Not yet confirmed / worth asking Kyle before assuming

- Whether this is meant to ever run on the kitchen touchscreen (like
  HomeHub-Web) or stays a coach-only tool on laptop/phone.
- Whether "no practice history" (see Data model above) is intentional or a
  gap to fix.
- The relationship between `guide.html` and the published Coach Guide
  Artifact (see "What's live" above).

## Cross-environment notes

- Family/household context lives in the user-level `~/.claude/CLAUDE.md` —
  don't duplicate it here.
- Sibling repos under `C:\Users\Owner\source\repos\`: `HomeHub-Web` (the
  template this was built from) and `maple-grove-crimson` (the public team
  site — different audience, no backend, links to this tool's "Daily
  Practice Plan" as "Coming Soon" on its homepage).

## Where things live (workflow, set up 2026-08-22)

Kyle prefers a Drive-based, GUI file browser for anything non-code, and the
terminal/VS Code only for actual app work. Four places, four jobs — don't
blur them:

- **Code, this repo's CLAUDE.md, git history** → here, on this PC, under
  `C:\Users\Owner\source\repos\football-practice-planner`. This is the only
  place the app itself actually changes. Nothing here is mirrored to Drive
  automatically.
- **Live app data** (Drill Library + Practice Plan) → the
  "FootballPracticePlanner" Google Sheet, inside the "2026 Team
  Hoegh/Barber 2034" Drive folder. Kyle edits this directly; it stays where
  it is, not moved into the Claude-specific Drive folder below.
- **Input files for this project** (drill notes, video links, photos,
  planning docs Kyle wants considered) → Google Drive, in
  "Claude Tools & Instructions/Football Practice Planner". If Kyle mentions
  a file and you don't have it, that folder is the first place to think to
  look (via whatever Drive access is available in that session) or ask him
  to paste/attach it.
- **Instructional/reference docs** (the dev workflow guide, a reference
  copy of this very file) → Drive, "Claude Tools & Instructions/Instructions
  & Guides". Those are static reference copies for Kyle to read — this
  file, the one actually loaded into your context right now, is the live
  one. If this file changes, the Drive copy does not update itself.
