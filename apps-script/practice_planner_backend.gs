// ============================================================
// FOOTBALL PRACTICE PLANNER — Google Apps Script Backend
// ============================================================
// Two tabs:
//   Drill Library — the reusable catalog of drills (coach maintains this)
//   Practice Plan — ONE current/live practice: a small info block
//                    (Date, Start Time, Total Duration) filled in once,
//                    then a simple sequential list of drills — pick the
//                    first drill, then the next, and so on. Position
//                    Group, Duration, Start Time, and Notes all fill
//                    themselves in from the Library and from cascading
//                    off the practice Start Time.
// Old practices aren't archived yet — this sheet always reflects
// whichever practice was entered most recently.
// ============================================================

var LIBRARY_SHEET = 'Drill Library';
var PLAN_SHEET = 'Practice Plan';
var POSITION_GROUPS = ['QB', 'RB', 'WR', 'OL', 'DL', 'LB', 'DB', 'Special Teams', 'Full Team'];
var DRILL_TYPES = ['Blocking', 'Tackling', 'Route Running', 'Ball Security', 'Conditioning', 'Agility', 'Special Teams', 'Fundamentals'];

// Practice Plan layout (1-indexed rows/cols).
var ROW_PRACTICE_DATE = 1, ROW_START_TIME = 2, ROW_TOTAL_DURATION = 3, ROW_USED_REMAINING = 4;
var INFO_VALUE_COL = 2; // column B holds the values for the rows above
var TABLE_HEADER_ROW = 6, TABLE_START_ROW = 7;
var COL_DRILL_NAME = 1, COL_POSITION_GROUP = 2, COL_DURATION = 3, COL_START_TIME = 4, COL_NOTES = 5;

// ------------------------------------------------------------
// STEP 1 — Run this ONCE from the Apps Script editor
// (Select "setupSheetStructure" in the function dropdown, click Run)
// Rebuilds Practice Plan's layout. Leaves Drill Library alone if it
// already has content, so re-running this is safe.
// ------------------------------------------------------------
function setupSheetStructure() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // --- Drill Library --- (only initialized if empty; never wipes existing drills)
  var lib = ss.getSheetByName(LIBRARY_SHEET) || ss.insertSheet(LIBRARY_SHEET);
  if (lib.getLastRow() === 0) {
    var libHeaders = ['Drill Name', 'YouTube Link', 'Position Group', 'Drill Type', 'Typical Duration (min)', 'Equipment', 'Notes'];
    lib.getRange(1, 1, 1, libHeaders.length).setValues([libHeaders]);
    lib.getRange(1, 1, 1, libHeaders.length).setFontWeight('bold');
    lib.getRange(2, 3, 500, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(POSITION_GROUPS, true).build()
    );
    lib.getRange(2, 4, 500, 1).setDataValidation(
      SpreadsheetApp.newDataValidation().requireValueInList(DRILL_TYPES, true).build()
    );
    lib.setColumnWidths(1, libHeaders.length, 160);
  }

  // --- Practice Plan --- (always rebuilt to this layout; it's meant to be
  // overwritten each time you plan a new practice, so this is safe to re-run)
  var plan = ss.getSheetByName(PLAN_SHEET) || ss.insertSheet(PLAN_SHEET);
  plan.clear();

  plan.getRange(ROW_PRACTICE_DATE, 1).setValue('Practice Date');
  plan.getRange(ROW_START_TIME, 1).setValue('Start Time');
  plan.getRange(ROW_TOTAL_DURATION, 1).setValue('Total Duration (min)');
  plan.getRange(ROW_USED_REMAINING, 1).setValue('Time Used / Remaining');
  plan.getRange(1, 1, 4, 1).setFontWeight('bold');
  plan.getRange(ROW_USED_REMAINING, INFO_VALUE_COL).setValue('0 min used so far');

  var headers = ['Drill Name', 'Position Group', 'Duration (min)', 'Start Time', 'Notes'];
  plan.getRange(TABLE_HEADER_ROW, 1, 1, headers.length).setValues([headers]);
  plan.getRange(TABLE_HEADER_ROW, 1, 1, headers.length).setFontWeight('bold');

  plan.getRange(TABLE_START_ROW, COL_POSITION_GROUP, 500, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(POSITION_GROUPS, true).build()
  );
  plan.getRange(TABLE_START_ROW, COL_DRILL_NAME, 500, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(lib.getRange('A2:A500'), true).build()
  );
  plan.setColumnWidths(1, headers.length, 150);

  SpreadsheetApp.getUi().alert(
    'Setup complete!\n\nAt the top of "Practice Plan", fill in Practice Date, Start Time, and Total Duration (min) ' +
    'once per practice. Then just pick drills in order down the Drill Name column — Position Group, Duration, ' +
    'Notes, and Start Time all fill themselves in, and row 4 will show your used/remaining time as you go.'
  );
}

// ------------------------------------------------------------
// LIVE DATA-ENTRY AUTOMATION for Practice Plan
// (a "simple trigger" — runs automatically on every edit, no
// deployment or manual Run needed, just save the script.)
// ------------------------------------------------------------
function onEdit(e) {
  var sheet = e.range.getSheet();
  if (sheet.getName() !== PLAN_SHEET) return;
  var row = e.range.getRow();
  var col = e.range.getColumn();

  // Practice Start Time or Total Duration changed — recompute everything.
  if ((row === ROW_START_TIME || row === ROW_TOTAL_DURATION) && col === INFO_VALUE_COL) {
    recomputeSchedule(sheet);
    return;
  }

  if (row < TABLE_START_ROW) return;

  if (col === COL_DRILL_NAME) {
    fillDrillDefaults(sheet, row);
    advanceToNextRow(sheet, row);
  }

  if (col === COL_DRILL_NAME || col === COL_DURATION) {
    recomputeSchedule(sheet);
  }
}

// Picking a drill fills in its usual Position Group, Duration, and Notes
// from the Library. Only fires off the Drill Name cell, so a later manual
// tweak (e.g. shortening a drill today) is never clobbered unless the
// Drill Name itself changes again.
function fillDrillDefaults(sheet, row) {
  var drillName = sheet.getRange(row, COL_DRILL_NAME).getValue();
  if (!drillName) return;
  var match = getLibrary().filter(function (l) { return l['Drill Name'] === drillName; })[0];
  if (!match) return;
  sheet.getRange(row, COL_POSITION_GROUP).setValue(match['Position Group'] || '');
  sheet.getRange(row, COL_DURATION).setValue(match['Typical Duration (min)'] || '');
  sheet.getRange(row, COL_NOTES).setValue(match['Notes'] || '');
}

function advanceToNextRow(sheet, row) {
  sheet.setActiveSelection(sheet.getRange(row + 1, COL_DRILL_NAME));
}

// Cascades Start Time down the drill list from the practice's Start Time
// (row 2), each drill starting when the previous one's duration ends, and
// updates the used/remaining readout against Total Duration (row 3).
function recomputeSchedule(sheet) {
  var startTimeVal = sheet.getRange(ROW_START_TIME, INFO_VALUE_COL).getValue();
  var lastRow = sheet.getLastRow();
  var totalUsed = 0;
  var cursor = startTimeVal instanceof Date ? new Date(startTimeVal.getTime()) : null;

  for (var row = TABLE_START_ROW; row <= lastRow; row++) {
    var drillName = sheet.getRange(row, COL_DRILL_NAME).getValue();
    if (!drillName) continue;
    var startCell = sheet.getRange(row, COL_START_TIME);
    var duration = Number(sheet.getRange(row, COL_DURATION).getValue()) || 0;

    // Duration is the one field the schedule can't work without — flag it
    // clearly instead of silently collapsing every later drill onto the
    // same start time.
    if (!duration) {
      startCell.setNumberFormat('@').setFontColor('#c0392b').setValue('Needs duration');
      cursor = null;
      continue;
    }

    if (cursor) {
      startCell.setNumberFormat('h:mm am/pm').setFontColor(null).setValue(cursor);
      cursor = new Date(cursor.getTime() + duration * 60000);
    } else {
      startCell.setNumberFormat('h:mm am/pm').setFontColor(null).setValue('');
    }
    totalUsed += duration;
  }

  var totalDuration = Number(sheet.getRange(ROW_TOTAL_DURATION, INFO_VALUE_COL).getValue()) || 0;
  var summary;
  if (totalDuration) {
    var remaining = totalDuration - totalUsed;
    summary = remaining >= 0
      ? (totalUsed + ' / ' + totalDuration + ' min used (' + remaining + ' min remaining)')
      : (totalUsed + ' / ' + totalDuration + ' min used (' + Math.abs(remaining) + ' min OVER)');
  } else {
    summary = totalUsed + ' min used so far';
  }
  sheet.getRange(ROW_USED_REMAINING, INFO_VALUE_COL).setValue(summary);
}

// ------------------------------------------------------------
// WEB APP ENDPOINTS — called by the practice planner site
// ------------------------------------------------------------
function doGet(e) {
  var action = e.parameter.action || 'getPractice';
  if (action === 'getPractice') return jsonResponse(getPractice());
  if (action === 'getLibrary') return jsonResponse(getLibrary());
  return jsonResponse({ error: 'unknown action' });
}

function jsonResponse(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function sheetToObjects(sheet) {
  var data = sheet.getDataRange().getValues();
  var headers = data.shift();
  return data
    .filter(function (row) { return row[0] !== ''; })
    .map(function (row) {
      var obj = {};
      headers.forEach(function (h, i) { obj[h] = row[i]; });
      return obj;
    });
}

function getLibrary() {
  return sheetToObjects(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(LIBRARY_SHEET));
}

// Start Time may be a real Sheets time value (auto-computed) or still
// blank/plain text if nothing's cascaded yet — handle both gracefully.
function formatTimeValue(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'h:mm a');
  }
  return v || '';
}

function getPractice() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var plan = ss.getSheetByName(PLAN_SHEET);
  var library = getLibrary();
  var libByName = {};
  library.forEach(function (l) { libByName[l['Drill Name']] = l; });

  var practiceDate = plan.getRange(ROW_PRACTICE_DATE, INFO_VALUE_COL).getValue();
  var startTime = plan.getRange(ROW_START_TIME, INFO_VALUE_COL).getValue();
  var totalDuration = plan.getRange(ROW_TOTAL_DURATION, INFO_VALUE_COL).getValue();

  var lastRow = plan.getLastRow();
  var drills = [];
  if (lastRow >= TABLE_START_ROW) {
    var tableValues = plan.getRange(TABLE_START_ROW, 1, lastRow - TABLE_START_ROW + 1, 5).getValues();
    tableValues.forEach(function (r) {
      var drillName = r[COL_DRILL_NAME - 1];
      if (!drillName) return;
      var lib = libByName[drillName] || {};
      drills.push({
        drillName: drillName,
        positionGroup: r[COL_POSITION_GROUP - 1],
        duration: r[COL_DURATION - 1],
        startTime: formatTimeValue(r[COL_START_TIME - 1]),
        notes: r[COL_NOTES - 1],
        youtubeLink: lib['YouTube Link'] || '',
        drillType: lib['Drill Type'] || '',
        equipment: lib['Equipment'] || ''
      });
    });
  }

  return {
    date: practiceDate instanceof Date ? Utilities.formatDate(practiceDate, Session.getScriptTimeZone(), 'EEEE, MMM d') : (practiceDate || ''),
    startTime: formatTimeValue(startTime),
    totalDuration: totalDuration || null,
    drills: drills
  };
}
