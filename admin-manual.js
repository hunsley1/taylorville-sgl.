/* TAYLORVILLE SGL MANUAL SCORE ADMINISTRATION */

let manualRequest = 0;

function renderManualScores(el) {

  const allowed =
    session()?.status === "active" &&
    scoped("weeks").some(w => !w.finalized) &&
    scoped("players").length > 0;

  if (!allowed) {
    el.innerHTML = `
      <h2>Manual Score Entry</h2>
      <p class="muted">
        Manual scores require an active session,
        an open week and an existing golfer.
      </p>
    `;
    return;
  }

  el.innerHTML = `
    <h2>Manual Score Entry</h2>

    <p class="muted">
      Manually entered scores are protected
      from automatic SGT imports.
    </p>

    <label>Select Week</label>
    <select id="manualWeek">
      ${weekOptions(true)}
    </select>

    <label>Select Golfer</label>
    <select id="manualPlayer">
      <option value="">Select golfer</option>
      ${playerOptions()}
    </select>

    <div id="manualCourse"
      class="muted"
      style="margin-top:12px">
    </div>

    <div id="manualEntryStatus"
      class="week-card"
      style="margin-top:14px">
      Select a golfer to load their score.
    </div>

    <form id="manualScoreForm" hidden>

      <fieldset id="manualFields"
        style="border:0;padding:0;margin:0;min-width:0">

        <label>Entry Type</label>

        <select id="manualMode">
          <option value="total">
            Total Score Only
          </option>
          <option value="full">
            Full 18-Hole Scorecard
          </option>
        </select>

        <p id="manualModeHelp"
          class="muted"></p>

        <label>Tournament Handicap</label>

        <input id="manualHandicap"
          type="number"
          inputmode="numeric"
          min="-30"
          max="100"
          step="1"
          required>

        <div id="manualTotalSection">

          <label>Gross Stroke Total</label>

          <input id="manualGross"
            type="number"
            inputmode="numeric"
            min="18"
            max="540"
            step="1">

        </div>

        <div id="manualHoleSection" hidden>

          <h3>Front Nine</h3>

          <div style="
            display:grid;
            grid-template-columns:repeat(3,1fr);
            gap:8px">

            ${Array.from(
              {length:9},
              (_,i) => manualHoleInput(i+1)
            ).join("")}

          </div>

          <h3>Back Nine</h3>

          <div style="
            display:grid;
            grid-template-columns:repeat(3,1fr);
            gap:8px">

            ${Array.from(
              {length:9},
              (_,i) => manualHoleInput(i+10)
            ).join("")}

          </div>

          <div class="grid2"
            style="margin-top:14px">

            <div class="stat">
              <strong id="manualFront">0</strong>
              <span>Front Nine</span>
            </div>

            <div class="stat">
              <strong id="manualBack">0</strong>
              <span>Back Nine</span>
            </div>

          </div>

        </div>

        <div class="stats">

          <div class="stat">
            <strong id="manualGrossPreview">
              --
            </strong>
            <span>Gross</span>
          </div>

          <div class="stat">
            <strong id="manualHcpPreview">
              --
            </strong>
            <span>Handicap</span>
          </div>

          <div class="stat">
            <strong id="manualNetPreview">
              --
            </strong>
            <span>Net</span>
          </div>

        </div>

        <div id="manualRelativePreview"
          class="muted"
          style="text-align:center">
        </div>

        <button type="submit"
          id="manualSaveButton">
          Save Manual Score
        </button>

      </fieldset>

    </form>

    <button id="manualDeleteButton"
      class="danger"
      hidden>
      Delete Manual Score
    </button>

    <button id="manualReloadButton"
      class="secondary">
      Reload Selected Golfer
    </button>

    <p class="muted">
      Total-only scores count toward individual
      and team standings but do not participate
      in Gross Skins. Full scorecards participate
      in both.
    </p>

    <p class="muted">
      Par 3 Challenge results remain separate.
      Finalized weeks cannot be edited.
    </p>
  `;

  $("manualWeek").onchange =
    loadManualScore;

  $("manualPlayer").onchange =
    loadManualScore;

  $("manualReloadButton").onclick =
    loadManualScore;

  $("manualMode").onchange =
    updateManualMode;

  $("manualHandicap").oninput =
    updateManualPreview;

  $("manualGross").oninput =
    updateManualPreview;

  for (let i=1; i<=18; i++) {

    $("manualHole"+i).oninput =
      updateManualPreview;

  }

  $("manualScoreForm").onsubmit =
    saveManualScore;

  $("manualDeleteButton").onclick =
    deleteManualScore;

  updateManualMode();
  loadManualScore();
}

function manualHoleInput(hole) {

  return `
    <div>

      <label for="manualHole${hole}">
        Hole ${hole}
      </label>

      <input
        id="manualHole${hole}"
        type="number"
        inputmode="numeric"
        min="1"
        max="30"
        step="1"
        style="text-align:center">

    </div>
  `;
}

function manualSelection() {

  return {
    sessionId: Number(selectedSession),
    weekNumber: Number(
      $("manualWeek")?.value
    ),
    username: $("manualPlayer")?.value || ""
  };
}

function manualSameSelection(selection) {

  if (currentPage !== "manual") {
    return false;
  }

  const current = manualSelection();

  return (
    current.sessionId === selection.sessionId &&
    current.weekNumber === selection.weekNumber &&
    current.username === selection.username
  );
}

function manualSetLoading(value) {

  if (!$("manualWeek")) return;

  $("manualWeek").disabled = value;
  $("manualPlayer").disabled = value;
  $("manualFields").disabled = value;
  $("manualReloadButton").disabled = value;
  $("manualDeleteButton").disabled = value;

}

function updateManualMode() {

  if (!$("manualMode")) return;

  const full =
    $("manualMode").value === "full";

  $("manualTotalSection").hidden = full;
  $("manualHoleSection").hidden = !full;

  $("manualGross").disabled = full;
  $("manualGross").required = !full;

  for (let i=1; i<=18; i++) {

    const input = $("manualHole"+i);

    input.disabled = !full;
    input.required = full;

  }

  $("manualModeHelp").textContent = full
    ? "Counts toward standings and Gross Skins."
    : "Counts toward standings only. Any existing hole-by-hole scorecard for this golfer will be removed when saved.";

  updateManualPreview();
}

function manualRelative(value) {

  if (value === 0) return "E";

  return value > 0
    ? "+" + value
    : String(value);
}

function updateManualPreview() {

  if (!$("manualMode")) return;

  const full =
    $("manualMode").value === "full";

  const holes = Array.from(
    {length:18},
    (_,i) => numberOrNull(
      "manualHole"+(i+1)
    )
  );

  const front = holes
    .slice(0,9)
    .reduce((a,b) => a+(b || 0),0);

  const back = holes
    .slice(9)
    .reduce((a,b) => a+(b || 0),0);

  $("manualFront").textContent = front;
  $("manualBack").textContent = back;

  const complete = holes.every(
    n => Number.isInteger(n) &&
      n >= 1 && n <= 30
  );

  const gross = full
    ? (complete ? front+back : null)
    : numberOrNull("manualGross");

  const handicap =
    numberOrNull("manualHandicap");

  const week = selectedWeek("manualWeek");

  const par = week?.course_par;

  $("manualGrossPreview").textContent =
    gross ?? "--";

  $("manualHcpPreview").textContent =
    handicap ?? "--";

  $("manualNetPreview").textContent =
    gross !== null && handicap !== null
      ? gross-handicap
      : "--";

  $("manualRelativePreview").textContent =
    gross !== null &&
    handicap !== null &&
    par != null

      ? "Gross: " +
        manualRelative(gross-par) +
        " | Net: " +
        manualRelative(gross-par-handicap)

      : "";
}

async function loadManualScore() {

  if (busy || currentPage !== "manual") {
    return;
  }

  const request = ++manualRequest;

  const selection = manualSelection();

  const week = selectedWeek("manualWeek");

  $("manualCourse").textContent =
    (week?.course_name || "Course not assigned") +
    " | Par " +
    (week?.course_par ?? "Not configured");

  $("manualScoreForm").hidden = true;
  $("manualDeleteButton").hidden = true;

  $("manualHandicap").value = "";
  $("manualGross").value = "";
  $("manualMode").value = "total";

  for (let i=1; i<=18; i++) {
    $("manualHole"+i).value = "";
  }

  updateManualMode();

  if (!selection.username) {

    $("manualEntryStatus").textContent =
      "Select a golfer to load their score.";

    return;
  }

  if (!week || week.course_par == null) {

    $("manualEntryStatus").textContent =
      "Configure the course par in Manage Tournament Weeks first.";

    return;
  }

  $("manualEntryStatus").textContent =
    "Loading score...";

  manualSetLoading(true);

  try {

    const results = await Promise.all([

      db.from("sgl_scores")
        .select(
          "gross_relative,net_relative," +
          "handicap,status,manual_entry," +
          "manual_total_only,manual_updated_at"
        )
        .eq("session_id",selection.sessionId)
        .eq("week_number",selection.weekNumber)
        .eq("username",selection.username)
        .maybeSingle(),

      db.from("sgl_skins_player_scores")
        .select(
          "gross_total,hole_scores,manual_entry"
        )
        .eq("session_id",selection.sessionId)
        .eq("week_number",selection.weekNumber)
        .eq("username",selection.username)
        .maybeSingle()

    ]);

    if (
      request !== manualRequest ||
      !manualSameSelection(selection)
    ) return;

    for (const result of results) {

      if (result.error) {
        throw new Error(result.error.message);
      }

    }

    const score = results[0].data;
    const card = results[1].data;

    if (score?.status === "played") {

      $("manualGross").value =
        score.gross_relative + week.course_par;

      $("manualHandicap").value =
        score.handicap ??
        (score.gross_relative-score.net_relative);

      $("manualEntryStatus").textContent =
        score.manual_entry
          ? score.manual_total_only
            ? "Existing manual total-only score."
            : "Existing manual full scorecard."
          : "Existing automatic SGT score. Saving will replace it with a protected manual score.";

    } else if (score?.status === "penalty") {

      $("manualEntryStatus").textContent =
        "This golfer currently has a missed-round penalty. Saving a score will replace the penalty.";

    } else {

      $("manualEntryStatus").textContent =
        "No completed score recorded.";

    }

    if (
      card &&
      Array.isArray(card.hole_scores) &&
      card.hole_scores.length === 18 &&
      !score?.manual_total_only
    ) {

      $("manualMode").value = "full";

      card.hole_scores.forEach(
        (value,index) => {

          $("manualHole"+(index+1)).value =
            value;

        }
      );

    }

    $("manualDeleteButton").hidden =
      !score?.manual_entry;

    $("manualScoreForm").hidden = false;

    updateManualMode();

  } catch(error) {

    if (
      request === manualRequest &&
      manualSameSelection(selection)
    ) {

      $("manualEntryStatus").textContent =
        "Unable to load score.";

      message(error.message,true);

    }

  } finally {

    if (
      request === manualRequest &&
      manualSameSelection(selection)
    ) {

      manualSetLoading(false);

    }

  }
}

async function saveManualScore(event) {

  event.preventDefault();

  if (busy) return;

  const selection = manualSelection();

  const week = selectedWeek("manualWeek");

  if (
    session()?.status !== "active" ||
    !week ||
    week.finalized ||
    !selection.username
  ) {

    message(
      "Select an active session, open week and golfer.",
      true
    );

    return;
  }

  const full =
    $("manualMode").value === "full";

  const handicap =
    numberOrNull("manualHandicap");

  if (
    !Number.isInteger(handicap) ||
    handicap < -30 ||
    handicap > 100
  ) {

    message(
      "Enter a valid whole-number handicap.",
      true
    );

    return;
  }

  let holes = null;
  let gross = null;

  if (full) {

    holes = Array.from(
      {length:18},
      (_,i) => numberOrNull(
        "manualHole"+(i+1)
      )
    );

    if (!holes.every(
      n => Number.isInteger(n) &&
        n >= 1 && n <= 30
    )) {

      message(
        "Enter valid scores for all 18 holes.",
        true
      );

      return;
    }

    gross = holes.reduce((a,b) => a+b,0);

  } else {

    gross = numberOrNull("manualGross");

  }

  if (
    !Number.isInteger(gross) ||
    gross < 18 ||
    gross > 540
  ) {

    message(
      "Enter a valid gross stroke total.",
      true
    );

    return;
  }

  const confirmation =

    "Save manual score for " +
    selection.username +
    ", Week " + selection.weekNumber +
    "?\n\n" +

    "Gross: " + gross +
    "\nHandicap: " + handicap +
    "\nNet: " + (gross-handicap) +

    "\n\n" +

    (full
      ? "This score will participate in Gross Skins."
      : "Total-only entry. Any existing hole-by-hole scorecard will be removed.") +

    "\n\nAutomatic SGT imports will not overwrite this entry.";

  if (!confirm(confirmation)) return;

  clearMessage();

  setBusy(true);
  manualSetLoading(true);

  let saved = false;
  let result;

  try {

    result = await rpc(
      "sgl_admin_save_manual_score",
      {
        p_session_id: selection.sessionId,
        p_week_number: selection.weekNumber,
        p_username: selection.username,
        p_gross_total: gross,
        p_handicap: handicap,
        p_hole_scores: holes
      }
    );

    saved = true;

    message(
      selection.username +
      " saved successfully. Gross: " +
      result.gross_total +
      ", Handicap: " +
      result.handicap +
      ", Net: " +
      (
        result.net_relative +
        week.course_par
      ) +
      "."
    );

  } catch(error) {

    message(error.message,true);

  } finally {

    setBusy(false);

    if (manualSameSelection(selection)) {

      manualSetLoading(false);

    }

  }

  if (
    saved &&
    manualSameSelection(selection)
  ) {

    await loadManualScore();

  }
}

async function deleteManualScore() {

  if (busy) return;

  const selection = manualSelection();

  if (!selection.username) return;

  if (!confirm(

    "Delete the manual score for " +
    selection.username +
    ", Week " + selection.weekNumber +
    "?\n\n" +

    "This removes the manual score and any manual scorecard. Gross Skins will be recalculated.\n\n" +

    "If an SGT score exists, automatic imports may restore it."

  )) return;

  clearMessage();

  setBusy(true);
  manualSetLoading(true);

  let deleted = false;

  try {

    await rpc(
      "sgl_admin_delete_manual_score",
      {
        p_session_id: selection.sessionId,
        p_week_number: selection.weekNumber,
        p_username: selection.username
      }
    );

    deleted = true;

    message(
      "Manual score deleted. Gross Skins recalculated."
    );

  } catch(error) {

    message(error.message,true);

  } finally {

    setBusy(false);

    if (manualSameSelection(selection)) {

      manualSetLoading(false);

    }

  }

  if (
    deleted &&
    manualSameSelection(selection)
  ) {

    await loadManualScore();

  }
}

/* CONNECT TO EXISTING ADMINISTRATION PAGE */

const manualMenuButton =
  document.createElement("button");

manualMenuButton.textContent =
  "Manual Score Entry";

manualMenuButton.onclick =
  () => openPage("manual");

const manualFinalizeButton =
  document.querySelector(
    '#menu button[onclick="openPage(\'finalize\')"]'
  );

if (manualFinalizeButton) {

  manualFinalizeButton.before(
    manualMenuButton
  );

} else {

  $("menu").appendChild(
    manualMenuButton
  );

}

const originalAdminRenderPage = renderPage;

renderPage = function() {

  if (currentPage === "manual") {

    renderManualScores(
      $("editorContent")
    );

    return;
  }

  manualRequest++;

  originalAdminRenderPage();

};
