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
        startTime: r['Start Time'],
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
