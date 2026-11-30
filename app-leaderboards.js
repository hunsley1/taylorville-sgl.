
"use strict";

/*
  Taylorville SGL App Leaderboards
  Multi-session edition

  Shared session management through standings.js.
  Session-specific standings, teams, archives,
  Par 3 and Gross Skins.
*/

(() => {
  const $ = id => document.getElementById(id);

  const esc = value => String(value ?? "").replace(
    /[&<>"']/g,
    c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[c]
  );

  const isScore = value =>
    typeof value === "number" &&
    Number.isFinite(value);

  let db = null;
let currentWeek = null;

let weeklyHandicaps = new Map();
let handicapRequestVersion = 0;
let handicapDataKey = "";

function handicapUsername(name) {
  return String(name ?? "")
    .trim()
    .toLowerCase();
}

function currentHandicapKey() {
  return `${db?.session_id}:${currentWeek}`;
}

function getWeeklyHandicap(username) {
  if (handicapDataKey !== currentHandicapKey()) {
    return null;
  }

  return weeklyHandicaps.get(
    handicapUsername(username)
  ) ?? null;
}

async function loadWeeklyHandicaps() {
  if (!db || db.session_id == null) return;

  const sessionId = db.session_id;
  const weekNumber = Number(currentWeek);
  const key = currentHandicapKey();
  const version = ++handicapRequestVersion;

  if (handicapDataKey !== key) {
    weeklyHandicaps = new Map();
    handicapDataKey = key;
  }

  try {
    const rows = await window.sglFetch(
      "sgl_handicaps",
      {
        sessionId,
        select: "week_number,username,handicap"
      }
    );

    if (
      version !== handicapRequestVersion ||
      currentHandicapKey() !== key
    ) return;

    weeklyHandicaps = new Map(
      rows
        .filter(row =>
          Number(row.week_number) === weekNumber
        )
        .map(row => [
          handicapUsername(row.username),
          row.handicap
        ])
    );

    renderStandings();

  } catch (error) {
    console.error(
      "App handicap loading error:",
      error
    );
  }
}

  let currentMode = "gross";
  let seasonMode = "gross";
  let archiveMode = "gross";
  let archiveCategory = "individual";
  let archiveWeek = null;

  let sessionSwitching = false;
  let sessionError = "";
  let leagueError = "";

  let par3Shots = [];
  let par3Weeks = [];
  let par3Mode = "weekly";
  let par3Week = null;
  let par3ManualWeek = false;
  let par3Error = "";
  let par3Loading = false;
  let par3Loaded = false;
  let par3SessionId = null;
  let par3RequestVersion = 0;

  let starting = false;

  // ==========================================
  // SHARED DISPLAY HELPERS
  // ==========================================

  function panel(title, content) {
    return `
      <div class="panel">
        <h2>${title}</h2>
        ${content}
      </div>
    `;
  }

  function table(
    headers,
    rows,
    columns = headers.length
  ) {
    return `
      <div style="overflow-x:auto">
        <table class="app-data-table">
          <thead>
            <tr>${headers.map(h =>
              `<th>${esc(h)}</th>`
            ).join("")}</tr>
          </thead>
          <tbody>
            ${rows || `
              <tr>
                <td colspan="${columns}"
                  class="app-empty">
                  No results available.
                </td>
              </tr>
            `}
          </tbody>
        </table>
      </div>
    `;
  }

  function tabs(items, active, action) {
    return `
      <div class="tabs">
        ${items.map(item => `
          <button
            type="button"
            class="${item.value === active ? "active" : ""}"
            data-sgl-action="${action}"
            data-value="${item.value}">
            ${esc(item.label)}
          </button>
        `).join("")}
      </div>
    `;
  }

  function rankedRows(
    items,
    field,
    renderer
  ) {
    let last = null;
    let rank = 0;

    return items.map((item, index) => {
      if (
        last === null ||
        item[field] !== last
      ) {
        rank = index + 1;
      }

      last = item[field];

      return renderer(item, rank);
    }).join("");
  }

  function scoreSort(a, b, field) {
    return a[field] - b[field] ||
      String(a.username || a.team)
        .localeCompare(
          String(b.username || b.team)
        );
  }

  function handicap(value) {
    const n = Number(value);

    return value == null ||
      value === "" ||
      !Number.isFinite(n)
        ? "—"
        : n.toFixed(1);
  }

  function currentWeekFrom(weeks) {
    const numbers = weeks
      .map(w => Number(w.week_number))
      .filter(n =>
        Number.isInteger(n) && n > 0
      )
      .sort((a, b) => a - b);

    const unfinished = weeks
      .filter(w => !w.finalized)
      .map(w => Number(w.week_number))
      .filter(n =>
        Number.isInteger(n) && n > 0
      )
      .sort((a, b) => a - b);

    return unfinished[0] ??
      numbers.at(-1) ??
      1;
  }

  function currentWeekTitle() {
    const week = db?.weeks.find(
      w => Number(w.week_number) ===
        Number(currentWeek)
    );

    return (
      db?.session?.status === "completed" ||
      week?.finalized
        ? "Finalized Week"
        : "Current Week"
    ) + ` · Week ${currentWeek}`;
  }

  // ==========================================
  // SESSION SELECTORS
  // ==========================================

  function renderSessionSelectors() {
    const containers =
      document.querySelectorAll(
        ".sgl-app-session"
      );

    const sessions =
      typeof window.sglGetSessions === "function"
        ? window.sglGetSessions()
        : [];

    const session = db?.session;

    const selectedId = session?.id;

    const completed =
      session?.status === "completed";

    const finishedWeeks =
      db?.weeks.filter(
        w => w.finalized
      ).length ?? 0;

    const totalWeeks =
      Number(session?.total_weeks) ||
      db?.weeks.length ||
      0;

    const allFinished =
      db?.weeks.length > 0 &&
      db.weeks.every(w => w.finalized);

    const status = sessionSwitching
      ? "Loading selected session…"
      : sessionError
        ? sessionError
        : !session
          ? leagueError ||
            "Loading league sessions…"
          : completed || allFinished
            ? `${completed ? "Completed session" : "Active session"} · ${finishedWeeks} of ${totalWeeks} weeks finalized`
            : `Active session · Week ${currentWeek} of ${totalWeeks}`;

    const options = sessions.map(s => `
      <option value="${esc(s.id)}"
        ${
          String(s.id) === String(selectedId)
            ? "selected"
            : ""
        }>
        ${esc(
          s.session_name ||
          `${s.season_year} Session ${s.session_number}`
        )}
        ${s.status === "active" ? " · Active" : ""}
      </option>
    `).join("");

    for (const container of containers) {
      container.innerHTML = `
        <div class="sgl-session-label">
          LEAGUE SESSION
        </div>

        <select
          class="app-select sgl-session-select"
          data-sgl-session-select
          aria-label="Select league session"
          ${
            sessionSwitching ||
            !session ||
            !sessions.length
              ? "disabled"
              : ""
          }>
          ${options ||
            '<option value="">Loading sessions…</option>'}
        </select>

        <div class="sgl-session-status"
          role="status">
          ${esc(status)}
        </div>

        ${session && !sessionSwitching ? `
          <div class="sgl-session-counts">
            ${db.players.length} golfers
            · ${db.teams.length} teams
          </div>
        ` : ""}
      `;
    }
  }

  function setSessionBusy(busy) {
    const ids = [
      "sglAppStandings",
      "sglAppTeams",
      "sglAppArchives",
      "sglAppPar3"
    ];

    for (const id of ids) {
      const root = $(id);

      if (!root) continue;

      root.hidden = busy;

      root.setAttribute(
        "aria-busy",
        String(busy)
      );
    }

    const skinsContent =
      $("skins")?.querySelector(
        ".skins-content"
      );

    if (skinsContent) {
      skinsContent.hidden = busy;

      skinsContent.setAttribute(
        "aria-busy",
        String(busy)
      );
    }
  }

  async function selectSession(sessionId) {
    if (
      sessionSwitching ||
      !sessionId ||
      typeof window.sglSelectSession !==
        "function"
    ) return;

    if (
      String(sessionId) ===
      String(db?.session_id)
    ) return;

    sessionSwitching = true;
    sessionError = "";

    setSessionBusy(true);
    renderSessionSelectors();

    try {
      await window.sglSelectSession(
        sessionId
      );

      if (window.SGL_DB) {
        acceptLeagueData(
          window.SGL_DB
        );
      }

    } catch (error) {
      console.error(
        "App session selection error:",
        error
      );

      sessionError =
        "Could not change sessions: " +
        error.message;

      if (window.SGL_DB) {
        acceptLeagueData(
          window.SGL_DB
        );
      }

    } finally {
      sessionSwitching = false;

      setSessionBusy(false);
      renderAll();
      loadPar3();
    }
  }

  // ==========================================
  // LEAGUE SCORING
  // ==========================================

  function completedWeeks() {
    return (db?.weeks || [])
      .filter(w => w.finalized)
      .sort((a, b) =>
        Number(a.week_number) -
        Number(b.week_number)
      );
  }

  function weekScores(number) {
    return (db?.scores || []).filter(s =>
      Number(s.week_number) ===
        Number(number) &&

      String(s.status || "played")
        .trim()
        .toLowerCase() === "played"
    );
  }

  function teamAssignments() {
    const names = new Map(
      db.teams.map(t => [
        String(t.id),
        t.team_name
      ])
    );

    return new Map(
      db.players.map(p => [
        String(p.username || "")
          .trim()
          .toLowerCase(),

        names.get(String(p.team_id)) ||
          "Unassigned"
      ])
    );
  }

  function teamResults(weekNumber) {
    const teams = new Map(
      db.teams.map(t => [
        t.team_name,
        {
          team: t.team_name,
          total: 0,
          count: 0
        }
      ])
    );

    const assignments =
      teamAssignments();

    for (
      const score of weekScores(weekNumber)
    ) {
      const key =
        String(score.username || "")
          .trim()
          .toLowerCase();

      const team =
        teams.get(assignments.get(key));

      if (
        team &&
        isScore(score.net_strokes)
      ) {
        team.total += score.net_strokes;
        team.count++;
      }
    }

    return [...teams.values()]
      .map(t => ({
        ...t,
        complete: t.count === 4
      }))
      .sort((a, b) =>
        Number(b.complete) -
        Number(a.complete) ||

        (a.complete ? a.total : Infinity) -
        (b.complete ? b.total : Infinity) ||

        a.team.localeCompare(b.team)
      );
  }

  function seasonPlayers() {
    const players = new Map();

    const assignments =
      teamAssignments();

    for (const week of completedWeeks()) {
      for (
        const score of
        weekScores(week.week_number)
      ) {
        if (
          !isScore(score.gross_strokes) ||
          !isScore(score.net_strokes)
        ) continue;

        const key =
          String(score.username || "")
            .trim()
            .toLowerCase();

        if (!players.has(key)) {
          players.set(key, {
            username: score.username,

            team:
              assignments.get(key) ||
              "Unassigned",

            rounds: 0,
            gross_strokes: 0,
            net_strokes: 0
          });
        }

        const p = players.get(key);

        p.rounds++;

        p.gross_strokes +=
          score.gross_strokes;

        p.net_strokes +=
          score.net_strokes;
      }
    }

    return [...players.values()];
  }

  function seasonTeams() {
    const completed =
      completedWeeks();

    const totals = new Map(
      db.teams.map(t => [
        t.team_name,
        {
          team: t.team_name,
          weeks: 0,
          total: 0
        }
      ])
    );

    for (const week of completed) {
      for (
        const team of
        teamResults(week.week_number)
      ) {
        if (!team.complete) continue;

        const target =
          totals.get(team.team);

        target.weeks++;
        target.total += team.total;
      }
    }

    return [...totals.values()]
      .sort((a, b) =>
        b.weeks - a.weeks ||
        a.total - b.total ||
        a.team.localeCompare(b.team)
      );
  }

  // ==========================================
  // STANDINGS SCREEN
  // ==========================================

  function renderStandings() {
    const root =
      $("sglAppStandings");

    if (!root) return;

    if (!db) {
      root.innerHTML = panel(
        "League Standings",
        `<p>${esc(
          leagueError ||
          "Loading league standings…"
        )}</p>`
      );

      return;
    }

    const currentField =
      currentMode + "_strokes";

    const current =
      weekScores(currentWeek)
        .filter(s =>
          isScore(s[currentField])
        )
        .sort((a, b) =>
          scoreSort(a, b, currentField)
        );

    const completedRows =
  rankedRows(
    current,
    currentField,
    (s, rank) => `
<tr>
<td class="tag">${rank}</td>
<td>${esc(s.username)}</td>
<td class="tag">${handicap(
  s.handicap ?? getWeeklyHandicap(s.username)
)}</td>
<td><strong>${s[currentField]}</strong></td>
</tr>`
  );

const finalized =
  db.session?.status === "completed" ||
  db.weeks.some(w =>
    Number(w.week_number) === Number(currentWeek) &&
    w.finalized
  );

const completedNames = new Set(
  current.map(s => handicapUsername(s.username))
);

const pendingRows = finalized ? "" : db.players
  .filter(p =>
    !completedNames.has(handicapUsername(p.username))
  )
  .sort((a, b) =>
    String(a.username).localeCompare(String(b.username))
  )
  .map(p => `
<tr>
<td>—</td>
<td>${esc(p.username)}</td>
<td class="tag">${handicap(
  getWeeklyHandicap(p.username)
)}</td>
<td>—</td>
</tr>`)
  .join("");

const currentRows = completedRows + pendingRows;
    const seasonField =
      seasonMode + "_strokes";

    const season =
      seasonPlayers()
        .sort((a, b) =>
          scoreSort(a, b, seasonField)
        );

    const seasonRows =
      rankedRows(
        season,
        seasonField,
        (p, rank) => `
<tr>
<td class="tag">${rank}</td>
<td>${esc(p.username)}</td>
<td>${esc(p.team)}</td>
<td>${p.rounds}</td>
<td><strong>${p[seasonField]}</strong></td>
<td>${(p[seasonField] / p.rounds).toFixed(2)}</td>
</tr>`
      );

    root.innerHTML =
      panel(
        currentWeekTitle(),

        tabs([
          {
            value:"gross",
            label:"Gross"
          },
          {
            value:"net",
            label:"Net"
          }
        ], currentMode, "current-mode") +

        table(
          [
            "POS",
            "PLAYER",
            "HCP",
            currentMode.toUpperCase()
          ],
          currentRows
        ) +

        `<p class="muted">
          Combined scores from the displayed week.
        </p>`
      ) +

      panel(
        "Individual Season Standings",

        tabs([
          {
            value:"gross",
            label:"Gross"
          },
          {
            value:"net",
            label:"Net"
          }
        ], seasonMode, "season-mode") +

        table(
          [
            "POS",
            "PLAYER",
            "TEAM",
            "ROUNDS",
            "TOTAL",
            "AVG"
          ],
          seasonRows
        ) +

        `<p class="muted">
          Cumulative strokes from finalized weeks only.
        </p>`
      ) +

      panel(
        "Team Season Standings",
        renderSeasonTeamTable()
      );
  }

  function renderSeasonTeamTable() {
    if (!db) return "";

    const completed =
      completedWeeks();

    const rows =
      seasonTeams().map((t, i) => `
<tr>
<td class="tag">${t.weeks ? i + 1 : "—"}</td>
<td>${esc(t.team)}</td>
<td>${t.weeks}</td>
<td>${t.weeks ? t.total : "—"}</td>
<td>${
  completed.length === 0
    ? "Pending"
    : t.weeks === completed.length
      ? "Complete"
      : "Incomplete"
}</td>
</tr>`
      ).join("");

    return table(
      [
        "POS",
        "TEAM",
        "WEEKS",
        "NET",
        "STATUS"
      ],
      rows
    );
  }

  // ==========================================
  // TEAM STANDINGS SCREEN
  // ==========================================

  function renderTeams() {
    const root = $("sglAppTeams");

    if (!root) return;

    if (!db) {
      root.innerHTML = panel(
        "Team Standings",
        `<p>${esc(
          leagueError ||
          "Loading teams…"
        )}</p>`
      );

      return;
    }

    const weekly =
      teamResults(currentWeek);

    const weeklyRows =
      weekly.map((t, i) => `
<tr>
<td class="tag">${t.complete ? i + 1 : "—"}</td>
<td>${esc(t.team)}</td>
<td>${t.count}/4</td>
<td>${
  t.count
    ? (t.total > 0 ? "+" : "") +
      t.total
    : "—"
}</td>
<td>${t.complete ? "Complete" : "Pending"}</td>
</tr>`
      ).join("");

    root.innerHTML =
      panel(
        `Weekly Team Standings · Week ${currentWeek}`,

        table(
          [
            "POS",
            "TEAM",
            "FINISHED",
            "NET",
            "STATUS"
          ],
          weeklyRows
        ) +

        `<p class="muted">
          All four golfers must finish for a complete team score.
        </p>`
      ) +

      panel(
        "Season Team Standings",
        renderSeasonTeamTable()
      );
  }

  // ==========================================
  // ARCHIVES SCREEN
  // ==========================================

  function renderArchives() {
    const root =
      $("sglAppArchives");

    if (!root) return;

    if (!db) {
      root.innerHTML = panel(
        "Results Archive",
        `<p>${esc(
          leagueError ||
          "Loading results…"
        )}</p>`
      );

      return;
    }

    const completed =
      completedWeeks();

    if (
      !completed.some(w =>
        Number(w.week_number) ===
        Number(archiveWeek)
      )
    ) {
      archiveWeek =
        completed.at(-1)?.week_number ??
        null;
    }

    const weekOptions =
      completed.map(w => `
<option value="${Number(w.week_number)}"
  ${
    Number(w.week_number) ===
    Number(archiveWeek)
      ? "selected"
      : ""
  }>
Week ${Number(w.week_number)}
${w.course_name
  ? " · " + esc(w.course_name)
  : ""}
</option>`
      ).join("");

    let archiveTable = "";

    if (archiveWeek == null) {
      archiveTable =
        `<p class="muted">
          No finalized weeks yet.
        </p>`;

    } else if (
      archiveCategory === "individual"
    ) {
      const field =
        archiveMode + "_strokes";

      const scores =
        weekScores(archiveWeek)
          .filter(s => isScore(s[field]))
          .sort((a, b) =>
            scoreSort(a, b, field)
          );

      archiveTable = table(
        [
          "POS",
          "PLAYER",
          "HCP",
          "STROKES"
        ],

        rankedRows(
          scores,
          field,
          (s, rank) => `
<tr>
<td class="tag">${rank}</td>
<td>${esc(s.username)}</td>
<td>${handicap(s.handicap)}</td>
<td>${s[field]}</td>
</tr>`
        )
      );

    } else {
      archiveTable = table(
        [
          "POS",
          "TEAM",
          "PLAYERS",
          "NET"
        ],

        teamResults(archiveWeek)
          .map((t, i) => `
<tr>
<td class="tag">${t.complete ? i + 1 : "—"}</td>
<td>${esc(t.team)}</td>
<td>${t.count}/4</td>
<td>${t.complete ? t.total : "Incomplete"}</td>
</tr>`
          ).join("")
      );
    }

    const schedule =
      [...db.weeks]
        .sort((a, b) =>
          Number(a.week_number) -
          Number(b.week_number)
        )
        .map(w => {
          const n =
            Number(w.week_number);

          const status =
            w.finalized
              ? "Finalized"
              : n === Number(currentWeek)
                ? "Current week"
                : "Upcoming";

          return `
<div class="row">
<div>
<strong>Week ${n}</strong>
<div class="muted">
${status}
${w.course_name
  ? " · " + esc(w.course_name)
  : ""}
· ${weekScores(n).length} recorded rounds
</div>
</div>

${w.finalized ? `
<button class="app-small-btn"
  data-sgl-action="open-archive"
  data-value="${n}">
Results
</button>` : ""}
</div>`;
        }).join("");

    const totalWeeks =
      Number(db.session?.total_weeks) ||
      db.weeks.length;

    root.innerHTML =
      panel(
        `Weekly Results · ${completed.length} Completed`,

        `
<select class="app-select"
  id="sglArchiveWeek"
  aria-label="Completed week"
  ${completed.length ? "" : "disabled"}>
  ${weekOptions ||
    '<option value="">No completed weeks</option>'}
</select>

${tabs([
  {
    value:"individual",
    label:"Individuals"
  },
  {
    value:"teams",
    label:"Teams"
  }
], archiveCategory, "archive-category")}

${archiveCategory === "individual"
  ? tabs([
      {
        value:"gross",
        label:"Gross"
      },
      {
        value:"net",
        label:"Net"
      }
    ], archiveMode, "archive-mode")
  : ""}

${archiveTable}`
      ) +

      panel(
        `Tournament Schedule · ${totalWeeks} Weeks`,

        schedule ||
          `<p>No weeks available.</p>`
      );
  }

  // ==========================================
  // PAR 3 CHALLENGE
  // ==========================================

  function par3Normalize(name) {
    return String(name || "")
      .replace(/\s+/g, "")
      .toLowerCase();
  }

  function par3Better(a, b) {
    return a.distance_ft < b.distance_ft ||
      (
        a.distance_ft === b.distance_ft &&
        (
          a.week_number < b.week_number ||
          (
            a.week_number === b.week_number &&
            (
              a.hole_number < b.hole_number ||
              (
                a.hole_number === b.hole_number &&
                a.tournament_id < b.tournament_id
              )
            )
          )
        )
      );
  }

  function par3BestShots(shots) {
    const best = new Map();

    for (const shot of shots) {
      const key =
        par3Normalize(shot.username);

      if (!key) continue;

      const previous = best.get(key);

      if (
        !previous ||
        par3Better(shot, previous)
      ) {
        best.set(key, shot);
      }
    }

    return [...best.values()]
      .sort((a, b) =>
        a.distance_ft - b.distance_ft ||
        a.username.localeCompare(b.username)
      );
  }

  function renderPar3() {
    const root = $("sglAppPar3");

    if (!root) return;

    const weekly =
      par3Mode === "weekly";

    const numbers = [...new Set(
      par3Weeks
        .map(w => Number(w.week_number))
        .filter(n =>
          Number.isInteger(n) && n > 0
        )
    )].sort((a, b) => a - b);

    if (!numbers.length) {
      numbers.push(
        ...[...new Set(
          par3Shots.map(s => s.week_number)
        )].sort((a, b) => a - b)
      );
    }

    const unfinishedWeek =
      par3Weeks
        .filter(w => !w.finalized)
        .map(w => Number(w.week_number))
        .filter(n =>
          Number.isInteger(n) && n > 0
        )
        .sort((a, b) => a - b)[0] ??
      null;

    const activeWeek =
      unfinishedWeek ??
      numbers.at(-1) ??
      null;

    if (
      !par3ManualWeek ||
      !numbers.includes(par3Week)
    ) {
      par3Week = activeWeek;
      par3ManualWeek = false;
    }

    const relevant =
      weekly
        ? par3Shots.filter(s =>
            s.week_number === par3Week
          )
        : par3Shots;

    const ranked =
      par3BestShots(relevant);

    const rows =
      rankedRows(
        ranked,
        "distance_ft",
        (s, rank) => `
<tr>
<td class="tag">${rank}</td>
<td>${esc(s.username)}</td>
${weekly ? "" : `<td>Week ${s.week_number}</td>`}
<td>${s.hole_number}</td>
<td class="tag">${s.distance_ft.toFixed(2)} ft</td>
</tr>`
      );

    const status = par3Error
      ? par3Error
      : !par3Loaded
        ? leagueError ||
          "Loading closest-to-pin results…"
        : `${weekly
            ? `Week ${par3Week ?? "—"}`
            : "Season"
          } · ${ranked.length} golfers with recorded shots`;

    root.innerHTML = panel(
      "Closest to the Pin",

      `
<p class="muted">
Each golfer's single closest recorded shot counts.
Equal distances share rank.
</p>

${tabs([
  {
    value:"weekly",
    label:"Weekly"
  },
  {
    value:"season",
    label:"Season"
  }
], par3Mode, "par3-mode")}

${weekly ? `
<select id="sglPar3Week"
  class="app-select"
  aria-label="Par 3 week"
  ${numbers.length ? "" : "disabled"}>

${numbers.map(n => `
<option value="${n}"
  ${n === par3Week ? "selected" : ""}>
Week ${n}${
  n === unfinishedWeek
    ? " · Current"
    : ""
}
</option>`
).join("") ||
'<option value="">No weeks available</option>'}

</select>` : ""}

<p class="muted">
${esc(status)}
</p>

${
  par3Loaded && !par3Error
    ? table(
        weekly
          ? [
              "POS",
              "PLAYER",
              "HOLE",
              "DISTANCE"
            ]
          : [
              "POS",
              "PLAYER",
              "WEEK",
              "HOLE",
              "DISTANCE"
            ],
        rows,
        weekly ? 4 : 5
      )
    : ""
}`
    );
  }

  function resetPar3(sessionId) {
    ++par3RequestVersion;

    par3Loading = false;
    par3Loaded = false;

    par3SessionId = sessionId;

    par3Shots = [];
    par3Weeks = [];

    par3Week = null;

    par3ManualWeek = false;
    par3Error = "";

    renderPar3();
  }

  async function loadPar3(force = false) {
    if (
      !db ||
      db.session_id == null ||
      typeof window.sglFetch !== "function"
    ) return;

    if (
      sessionSwitching &&
      !force
    ) return;

    const sessionId = db.session_id;

    if (
      String(par3SessionId) !==
      String(sessionId)
    ) {
      resetPar3(sessionId);
    }

    if (par3Loading && !force) return;

    const version =
      ++par3RequestVersion;

    par3Loading = true;

    try {
      const shots =
        await window.sglFetch(
          "sgl_par3_shots",
          {
            sessionId,

            select:
              "week_number,tournament_id,username,hole_number,distance_ft"
          }
        );

      if (
        version !== par3RequestVersion ||
        String(db?.session_id) !==
          String(sessionId)
      ) return;

      par3Shots = shots.map(s => ({
        week_number:
          Number(s.week_number),

        tournament_id:
          Number(s.tournament_id),

        username:
          String(s.username || ""),

        hole_number:
          Number(s.hole_number),

        distance_ft:
          s.distance_ft == null
            ? NaN
            : Number(s.distance_ft)

      })).filter(s =>
        Number.isInteger(s.week_number) &&
        Number.isInteger(s.hole_number) &&
        s.hole_number >= 1 &&
        s.hole_number <= 18 &&
        Number.isFinite(s.distance_ft) &&
        s.distance_ft >= 0 &&
        s.username
      );

      par3Weeks = db.weeks;

      par3Error = "";
      par3Loaded = true;

    } catch (error) {
      if (
        version !== par3RequestVersion
      ) return;

      console.error(
        "App Par 3 error:",
        error
      );

      par3Error = error.message;

    } finally {
      if (
        version === par3RequestVersion
      ) {
        par3Loading = false;
        renderPar3();
      }
    }
  }

  // ==========================================
  // SHARED LEAGUE DATA
  // ==========================================

  function acceptLeagueData(data) {
    if (
      !data ||
      !data.session ||
      data.session_id == null
    ) return;

    const changed =
      String(db?.session_id) !==
      String(data.session_id);

    db = data;

    currentWeek =
      Number(data.currentWeek) ||
      currentWeekFrom(data.weeks);

    leagueError = "";

    if (changed) {
      archiveWeek = null;

      resetPar3(
        data.session_id
      );
    }

    renderAll();
loadWeeklyHandicaps();

    if (
      changed ||
      !par3Loaded
    ) {
      loadPar3(true);
    }
  }

  function renderAll() {
    renderSessionSelectors();
    renderStandings();
    renderTeams();
    renderArchives();
    renderPar3();
  }

  // ==========================================
  // SCREEN SETUP
  // ==========================================

  function addSessionSelector(
    body,
    beforeElement = null
  ) {
    if (
      body.querySelector(
        ".sgl-app-session"
      )
    ) return;

    const selector =
      document.createElement("div");

    selector.className =
      "sgl-app-session";

    if (
      beforeElement &&
      beforeElement.parentNode === body
    ) {
      body.insertBefore(
        selector,
        beforeElement
      );

    } else {
      body.prepend(selector);
    }
  }

  function setupScreens() {
    const mappings = [
      [
        "standings",
        "sglAppStandings"
      ],
      [
        "teams",
        "sglAppTeams"
      ],
      [
        "archives",
        "sglAppArchives"
      ],
      [
        "par3",
        "sglAppPar3"
      ]
    ];

    for (
      const [screenId, containerId]
      of mappings
    ) {
      const screen = $(screenId);

      if (!screen) continue;

      const body =
        screen.querySelector(".body");

      if (!body) continue;

      body.innerHTML =
        `<div id="${containerId}"></div>`;

      addSessionSelector(
        body,
        $(containerId)
      );
    }

    // Preserve the existing Gross Skins
    // markup and all skins.js element IDs.

    const skinsScreen = $("skins");

    if (skinsScreen) {
      const skinsContent =
        skinsScreen.querySelector(
          ".skins-content"
        );

      if (
        skinsContent &&
        skinsContent.parentElement
      ) {
        addSessionSelector(
          skinsContent.parentElement,
          skinsContent
        );

      } else {
        const skinsBody =
          skinsScreen.querySelector(
            ".body"
          );

        if (skinsBody) {
          addSessionSelector(skinsBody);
        }
      }
    }

    const style =
      document.createElement("style");

    style.textContent = `
      .app-data-table{
        width:100%;
        border-collapse:collapse;
        font-size:12px;
      }

      .app-data-table th{
        text-align:left;
        color:#e8c879;
        font-size:10px;
        padding:10px 6px;
        background:#082c1d;
        white-space:nowrap;
      }

      .app-data-table td{
        padding:11px 6px;
        border-bottom:1px solid #bda16633;
        overflow-wrap:anywhere;
      }

      .app-data-table th:last-child,
      .app-data-table td:last-child{
        text-align:right;
      }

      .app-data-table .tag{
        color:#e8c879;
        font-weight:800;
      }

      .app-empty{
        text-align:center!important;
        padding:20px!important;
        color:#c9d2c7;
      }

      .app-select{
        width:100%;
        padding:12px;
        margin:0 0 14px;
        border:1px solid #bda166;
        border-radius:7px;
        background:#082c1d;
        color:#fff;
        font:inherit;
      }

      .app-small-btn{
        border:1px solid #bda166;
        border-radius:7px;
        background:#123e29;
        color:#f0d28b;
        padding:8px 11px;
      }

      .app-data-table tbody tr:nth-child(even){
        background:#ffffff08;
      }

      .sgl-app-session{
        background:linear-gradient(
          135deg,
          #103a26,
          #08291a
        );
        border:1px solid #bda166;
        border-radius:12px;
        padding:13px;
        margin:0 0 14px;
      }

      .sgl-session-label{
        color:#e8c879;
        font-size:10px;
        font-weight:800;
        letter-spacing:.14em;
        margin-bottom:9px;
      }

      .sgl-session-select{
        margin:0 0 8px!important;
        font-weight:750;
        min-height:44px;
      }

      .sgl-session-status{
        font-size:12px;
        line-height:1.5;
        color:#d7dfd2;
      }

      .sgl-session-counts{
        color:#b9c9b8;
        font-size:11px;
        margin-top:3px;
      }

      #sglAppStandings[hidden],
      #sglAppTeams[hidden],
      #sglAppArchives[hidden],
      #sglAppPar3[hidden],
      .skins-content[hidden]{
        display:none!important;
      }
    `;

    document.head.appendChild(style);
  }

  // ==========================================
  // BUTTON HANDLERS
  // ==========================================

  document.addEventListener(
    "click",
    event => {
      const button =
        event.target.closest(
          "[data-sgl-action]"
        );

      if (
        !button ||
        sessionSwitching
      ) return;

      const action =
        button.dataset.sglAction;

      const value =
        button.dataset.value;

      if (action === "current-mode") {
        currentMode = value;
        renderStandings();
      }

      if (action === "season-mode") {
        seasonMode = value;
        renderStandings();
      }

      if (action === "archive-mode") {
        archiveMode = value;
        renderArchives();
      }

      if (action === "archive-category") {
        archiveCategory = value;
        renderArchives();
      }

      if (action === "par3-mode") {
        par3Mode = value;
        renderPar3();
      }

      if (action === "open-archive") {
        archiveWeek = Number(value);

        archiveCategory = "individual";

        renderArchives();

        $("sglAppArchives")
          ?.scrollIntoView({
            behavior:"smooth"
          });
      }
    }
  );

  document.addEventListener(
    "change",
    event => {
      if (
        event.target.matches(
          "[data-sgl-session-select]"
        )
      ) {
        selectSession(
          event.target.value
        );

        return;
      }

      if (sessionSwitching) return;

      if (
        event.target.id ===
        "sglArchiveWeek"
      ) {
        archiveWeek =
          Number(event.target.value);

        renderArchives();
      }

      if (
        event.target.id ===
        "sglPar3Week"
      ) {
        par3Week =
          Number(event.target.value);

        par3ManualWeek = true;

        renderPar3();
      }
    }
  );

  // ==========================================
  // SESSION AND STANDINGS EVENTS
  // ==========================================

  window.addEventListener(
    "sgl-session-loading",
    event => {
      resetPar3(
        event.detail.session.id
      );
    }
  );

  window.addEventListener(
    "sgl-standings-loaded",
    event => {
      acceptLeagueData(
        event.detail
      );
    }
  );

  window.addEventListener(
    "sgl-standings-refreshed",
    event => {
      if (sessionSwitching) return;

      const data = event.detail;

      if (
        db &&
        String(data.session_id) !==
          String(db.session_id)
      ) return;

      acceptLeagueData(data);

      loadPar3();
    }
  );

  window.addEventListener(
    "sgl-session-error",
    () => {
      if (db) {
        resetPar3(db.session_id);

        loadPar3(true);
      }
    }
  );

  // ==========================================
  // INITIAL DATABASE CONNECTION
  // ==========================================

  async function startStandings() {
    if (starting) return;

    starting = true;

    try {
      if (
        typeof window.loadSGLStandings !==
        "function"
      ) {
        await new Promise(
          (resolve, reject) => {
            const script =
              document.createElement(
                "script"
              );

            script.src =
              "standings.js?v=20261124-5";

            script.onload = resolve;

            script.onerror = () =>
              reject(
                new Error(
                  "Could not load standings.js"
                )
              );

            document.head.appendChild(
              script
            );
          }
        );
      }

      if (
        typeof window.sglSelectSession !==
        "function"
      ) {
        throw new Error(
          "Session-aware standings.js is required."
        );
      }

      if (window.SGL_DB?.session) {
        acceptLeagueData(
          window.SGL_DB
        );

      } else {
        await window.loadSGLStandings();

        if (
          !db &&
          window.SGL_DB?.session
        ) {
          acceptLeagueData(
            window.SGL_DB
          );
        }
      }

      if (!db) {
        throw new Error(
          "No league data was returned."
        );
      }

    } catch (error) {
      console.error(
        "App standings error:",
        error
      );

      leagueError = error.message;

      renderAll();

    } finally {
      starting = false;
    }
  }

  // ==========================================
  // AUTOMATIC REFRESH
  // ==========================================

  let lastRefresh = Date.now();

  function refreshLeague() {
    if (
      document.visibilityState !==
        "visible" ||
      sessionSwitching
    ) return;

    lastRefresh = Date.now();

    if (!db) {
      startStandings();
      return;
    }

    if (
      typeof window.refreshSGLStandings ===
      "function"
    ) {
      window.refreshSGLStandings();
    }

    loadPar3();
  }

  setupScreens();

  renderAll();

  startStandings();

  setInterval(
    refreshLeague,
    60000
  );

  document.addEventListener(
    "visibilitychange",
    () => {
      if (
        document.visibilityState ===
          "visible" &&
        Date.now() - lastRefresh >
          60000
      ) {
        refreshLeague();
      }
    }
  );
})();
