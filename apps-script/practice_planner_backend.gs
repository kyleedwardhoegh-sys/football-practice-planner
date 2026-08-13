// ============================================================
// FOOTBALL PRACTICE PLANNER — Google Apps Script Backend
// ============================================================
// Read-only API in front of two sheet tabs:
//   Drill Library  — the reusable catalog of drills
//   Practice Plan  — which drills happen, when, for which period/group
// Coaches edit the sheet directly; the web app just displays it.
// ============================================================

var LIBRARY_SHEET = 'Drill Library';
var PLAN_SHEET = 'Practice Plan';
var POSITION_GROUPS = ['QB', 'RB', 'WR', 'OL', 'DL', 'LB', 'DB', 'Special Teams', 'Full Team'];
var DRILL_TYPES = ['Blocking', 'Tackling', 'Route Running', 'Ball Security', 'Conditioning', 'Agility', 'Special Teams', 'Fundamentals'];

// Practice Plan column numbers (1-indexed, matches the header row below).
var COL_DATE = 1, COL_PERIOD_ORDER = 2, COL_PERIOD_NAME = 3, COL_START_TIME = 4,
    COL_DURATION = 5, COL_POSITION_GROUP = 6, COL_DRILL_NAME = 7, COL_NOTES = 8;

// ------------------------------------------------------------
// STEP 1 — Run this ONCE from the Apps Script editor
// (Select "setupSheetStructure" in the function dropdown, click Run)
// ------------------------------------------------------------
function setupSheetStructure() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();

  // --- Drill Library ---
  var lib = ss.getSheetByName(LIBRARY_SHEET) || ss.insertSheet(LIBRARY_SHEET);
  lib.clear();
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

  // --- Practice Plan ---
  // One row per (period, position group) so a single time block can run
  // different drills for different groups at once (station-style periods).
  // Rows sharing the same Date + Period Order + Period Name are grouped
  // into one period by the app.
  var plan = ss.getSheetByName(PLAN_SHEET) || ss.insertSheet(PLAN_SHEET);
  plan.clear();
  var planHeaders = ['Date', 'Period Order', 'Period Name', 'Start Time', 'Duration (min)', 'Position Group', 'Drill Name', 'Notes'];
  plan.getRange(1, 1, 1, planHeaders.length).setValues([planHeaders]);
  plan.getRange(1, 1, 1, planHeaders.length).setFontWeight('bold');
  plan.getRange(2, 6, 1000, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInList(POSITION_GROUPS, true).build()
  );
  plan.getRange(2, 7, 1000, 1).setDataValidation(
    SpreadsheetApp.newDataValidation().requireValueInRange(lib.getRange('A2:A500'), true).build()
  );
  plan.setColumnWidths(1, planHeaders.length, 150);

  SpreadsheetApp.getUi().alert(
    'Setup complete!\n\nNext: fill in "Drill Library" with your drills (name, video link, position group, ' +
    'drill type, typical duration, equipment). Then use "Practice Plan" to build out each practice date, ' +
    'one row per period/position-group combo — give rows in the same period the same Period Order and Period Name.'
  );
}

// ------------------------------------------------------------
// LIVE DATA-ENTRY AUTOMATION for Practice Plan
// (a "simple trigger" — Apps Script runs this automatically on every
// edit in the sheet, no deployment or manual Run needed, just save.)
// ------------------------------------------------------------
function onEdit(e) {
  var sheet = e.range.getSheet();
  if (sheet.getName() !== PLAN_SHEET) return;
  var row = e.range.getRow();
  if (row === 1) return; // header
  var col = e.range.getColumn();

  if (col === COL_DRILL_NAME) {
    fillDrillDefaults(sheet, row);
    advanceToNextRow(sheet, row);
  }

  if (col === COL_DRILL_NAME || col === COL_START_TIME || col === COL_PERIOD_ORDER ||
      col === COL_PERIOD_NAME || col === COL_DURATION) {
    var dateVal = sheet.getRange(row, COL_DATE).getValue();
    if (dateVal) recomputeStartTimesForDate(sheet, dateVal);
  }
}

// Selecting a drill fills in its usual Position Group + Duration from the
// Library. Only fires off the Drill Name cell, so a later manual tweak to
// Position Group (e.g. running a normally-Full-Team drill with just WR
// today) is never clobbered unless the Drill Name itself changes again.
function fillDrillDefaults(sheet, row) {
  var drillName = sheet.getRange(row, COL_DRILL_NAME).getValue();
  if (!drillName) return;
  var match = getLibrary().filter(function (l) { return l['Drill Name'] === drillName; })[0];
  if (!match) return;
  sheet.getRange(row, COL_POSITION_GROUP).setValue(match['Position Group'] || '');
  sheet.getRange(row, COL_DURATION).setValue(match['Typical Duration (min)'] || '');
}

function advanceToNextRow(sheet, row) {
  sheet.setActiveSelection(sheet.getRange(row + 1, COL_DRILL_NAME));
}

// The first period of a date is the anchor — its Start Time is whatever the
// coach typed in. Every later period's Start Time is computed as the
// previous period's Start Time + the longest drill duration in that period
// (so the period can't be marked "over" before its slowest station finishes).
// Rows sharing the same Period Order + Period Name always end up with the
// same Start Time, since they run in parallel.
function recomputeStartTimesForDate(sheet, dateVal) {
  var data = sheet.getDataRange().getValues();
  var targetTime = normalizedDate(dateVal);

  var groups = [];
  var groupIndex = {};
  for (var i = 1; i < data.length; i++) {
    var r = data[i];
    if (!r[COL_DATE - 1]) continue;
    if (normalizedDate(r[COL_DATE - 1]).getTime() !== targetTime.getTime()) continue;
    var key = r[COL_PERIOD_ORDER - 1] + '|' + r[COL_PERIOD_NAME - 1];
    if (!(key in groupIndex)) {
      groupIndex[key] = groups.length;
      groups.push({ order: r[COL_PERIOD_ORDER - 1], rowIndexes: [] });
    }
    groups[groupIndex[key]].rowIndexes.push(i); // 0-based index into `data`
  }
  if (groups.length === 0) return;
  groups.sort(function (a, b) { return (Number(a.order) || 0) - (Number(b.order) || 0); });

  var anchor = null;
  groups[0].rowIndexes.forEach(function (idx) {
    var v = data[idx][COL_START_TIME - 1];
    if (!anchor && v instanceof Date) anchor = v;
  });
  if (!anchor) return; // no valid anchor time entered yet — nothing to cascade from

  var cursor = new Date(anchor.getTime());
  groups.forEach(function (group) {
    var maxDuration = 0;
    group.rowIndexes.forEach(function (idx) {
      var d = Number(data[idx][COL_DURATION - 1]) || 0;
      if (d > maxDuration) maxDuration = d;
      sheet.getRange(idx + 1, COL_START_TIME).setValue(cursor).setNumberFormat('h:mm am/pm');
    });
    cursor = new Date(cursor.getTime() + maxDuration * 60000);
  });
}

// ------------------------------------------------------------
// WEB APP ENDPOINTS — called by the practice planner site
// ------------------------------------------------------------
function doGet(e) {
  var action = e.parameter.action || 'getPractice';
  if (action === 'getPractice') return jsonResponse(getPractice(e.parameter.date));
  if (action === 'getLibrary') return jsonResponse(getLibrary());
  if (action === 'getPracticeDates') return jsonResponse(getPracticeDates());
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

function normalizedDate(v) {
  var d = new Date(v);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Start Time may be a real Sheets time value (auto-computed by onEdit) or
// still plain typed text if nothing's cascaded yet — handle both.
function formatTimeValue(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), 'h:mm a');
  }
  return v || '';
}

function getPracticeDates() {
  var plan = sheetToObjects(SpreadsheetApp.getActiveSpreadsheet().getSheetByName(PLAN_SHEET));
  var seen = {};
  var dates = [];
  plan.forEach(function (p) {
    var d = normalizedDate(p['Date']);
    var key = d.getTime();
    if (!seen[key]) {
      seen[key] = true;
      dates.push(d);
    }
  });
  dates.sort(function (a, b) { return a.getTime() - b.getTime(); });
  return dates.map(function (d) { return Utilities.formatDate(d, Session.getScriptTimeZone(), 'yyyy-MM-dd'); });
}

// Resolves which date to show: the exact date if given; otherwise today's
// practice if there is one; otherwise the next upcoming practice; otherwise
// the most recent past one. Returning the resolved date lets the frontend
// show "Next practice: Thu 8/14" instead of implying today when it isn't.
function getPractice(dateStr) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var plan = sheetToObjects(ss.getSheetByName(PLAN_SHEET));
  var library = getLibrary();
  var libByName = {};
  library.forEach(function (l) { libByName[l['Drill Name']] = l; });

  var targetDate;
  if (dateStr) {
    targetDate = normalizedDate(dateStr);
  } else {
    var today = normalizedDate(new Date());
    var allDates = plan.map(function (p) { return normalizedDate(p['Date']); });
    var hasToday = allDates.some(function (d) { return d.getTime() === today.getTime(); });
    if (hasToday) {
      targetDate = today;
    } else {
      var future = allDates.filter(function (d) { return d.getTime() > today.getTime(); })
        .sort(function (a, b) { return a.getTime() - b.getTime(); });
      var past = allDates.filter(function (d) { return d.getTime() < today.getTime(); })
        .sort(function (a, b) { return b.getTime() - a.getTime(); });
      targetDate = future.length ? future[0] : (past.length ? past[0] : today);
    }
  }

  var rows = plan.filter(function (p) { return normalizedDate(p['Date']).getTime() === targetDate.getTime(); });
  rows.sort(function (a, b) { return (Number(a['Period Order']) || 0) - (Number(b['Period Order']) || 0); });

  var periodsMap = {};
  var order = [];
  rows.forEach(function (r) {
    var key = r['Period Order'] + '|' + r['Period Name'];
    if (!periodsMap[key]) {
      periodsMap[key] = {
        order: r['Period Order'],
        name: r['Period Name'],
        startTime: formatTimeValue(r['Start Time']),
        duration: r['Duration (min)'],
        drills: []
      };
      order.push(key);
    }
    var lib = libByName[r['Drill Name']] || {};
    periodsMap[key].drills.push({
      positionGroup: r['Position Group'],
      drillName: r['Drill Name'],
      notes: r['Notes'],
      youtubeLink: lib['YouTube Link'] || '',
      drillType: lib['Drill Type'] || '',
      equipment: lib['Equipment'] || ''
    });
  });

  return {
    date: Utilities.formatDate(targetDate, Session.getScriptTimeZone(), 'yyyy-MM-dd'),
    periods: order.map(function (k) { return periodsMap[k]; })
  };
}
