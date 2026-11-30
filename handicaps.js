"use strict";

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

    renderCurrentScores();

  } catch (error) {
    console.error(
      "Weekly handicap loading error:",
      error
    );

    if (
      version === handicapRequestVersion &&
      currentHandicapKey() === key
    ) {
      renderCurrentScores();
    }
  }
}

renderCurrentScores = function () {
  if (!db) return;

  const week = db.weeks.find(
    w => Number(w.week_number) ===
      Number(currentWeek)
  );

  const finalized =
    db.session?.status === "completed" ||
    week?.finalized;

  $("currentWeekLabel").textContent =
    (
      finalized
        ? "FINALIZED WEEK"
        : "CURRENT WEEK"
    ) + " • WEEK " + currentWeek;

  const field = view + "_strokes";

  $("scoreHead").textContent =
    view.toUpperCase();

  const scores = weekScores(currentWeek)
    .filter(s => isScore(s[field]))
    .sort((a, b) =>
      byScore(a, b, field)
    );

  const completedPlayers = new Set(
    scores.map(score =>
      handicapUsername(score.username)
    )
  );

  const completedRows = rowsWithRanks(
    scores,
    field,
    (score, rank) => `
<tr>
<td class="tag">${rank}</td>
<td>${esc(score.username)}</td>
<td class="handicap">${
  formatHandicap(
    score.handicap ??
    getWeeklyHandicap(score.username)
  )
}</td>
<td><strong>${score[field]}</strong></td>
</tr>`
  );

  const pendingPlayers = finalized
    ? []
    : db.players
        .filter(player =>
          !completedPlayers.has(
            handicapUsername(player.username)
          )
        )
        .sort((a, b) =>
          String(a.username).localeCompare(
            String(b.username)
          )
        );

  const pendingRows = pendingPlayers
    .map(player => `
<tr>
<td class="muted">—</td>
<td>${esc(player.username)}</td>
<td class="handicap">${
  formatHandicap(
    getWeeklyHandicap(player.username)
  )
}</td>
<td class="muted">—</td>
</tr>`)
    .join("");

  $("board").innerHTML =
    completedRows + pendingRows ||
    emptyRow(
      4,
      "No players available for this week."
    );
};

window.addEventListener(
  "sgl-standings-loaded",
  () => {
    loadWeeklyHandicaps();
  }
);

window.addEventListener(
  "sgl-standings-refreshed",
  () => {
    loadWeeklyHandicaps();
  }
);

if (db) {
  loadWeeklyHandicaps();
}
