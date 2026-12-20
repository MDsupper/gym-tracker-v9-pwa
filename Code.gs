/**
 * Google Apps Script backend v4 pre Treningovy_Tracker_FullBody-v9 (hárok: "Tréningový Log")
 *
 * Novinka vo v4 (Upsert — Update alebo Append):
 * - Aplikácia je hlavný zdroj pravdy. Ak ideš napr. v pondelok a odcvičíš Full Body B,
 *   skript automaticky nájde posledný blok typu B, skopíruje jeho štruktúru (farby aj vzorce!)
 *   pod koniec hárku, zmení deň v týždni a dátum v stĺpci B a zapíše tvoje série S1–S4.
 * - Ak pre rovnaký dátum + typ (A/B/C) už blok existuje, iba ho aktualizuje bez duplikátov.
 *
 * Nasadenie (ak už máš starý Code.gs):
 *   Rozšírenia -> Apps Script -> nahraď kód v Code.gs -> Uložiť ->
 *   Nasadiť -> Spravovať nasadenia -> Upraviť -> Verzia: Nová verzia -> Nasadiť
 *   (URL /exec zostane rovnaká!)
 */

const SHEET_NAME = 'Tréningový Log';
const API_TOKEN = ''; // Voliteľné: napr. 'moj-tajny-token-123' (rovnaký zadaj aj v PWA)

const COL = {
  NAME: 1,       // A - Cvik [Režim rozcvičky]
  MACHINE: 2,    // B - Nastavenie Matrix stroja / na riadku dátumu je DÁTUM
  TARGET: 3,     // C - Cieľ (S×Op)
  REST: 4,       // D - Pauza Pracovné
  EST_WEIGHT: 5, // E - Odhad. Váha (kg)
  W1_W: 6, W1_R: 7, W1_REST: 8,
  W2_W: 9, W2_R: 10, W2_REST: 11,
  W3_W: 12, W3_R: 13, W3_REST: 14,
  W4_W: 15, W4_R: 16, W4_REST: 17,
  S1_W: 18, S1_R: 19,
  S2_W: 20, S2_R: 21,
  S3_W: 22, S3_R: 23,
  S4_W: 24, S4_R: 25,
  MAX_W: 26,     // Z - Max Váha (vzorec - NEPREPISOVAŤ)
  VOLUME: 27,    // AA - Objem (kg) (vzorec - NEPREPISOVAŤ)
  NOTE: 28       // AB - Poznámka / RPE
};
const TOTAL_COLS = 28;

const SK_WEEKDAYS_UPPER = ['NEDEĽA', 'PONDELOK', 'UTOROK', 'STREDA', 'ŠTVRTOK', 'PIATOK', 'SOBOTA'];

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) throw new Error('Hárok "' + SHEET_NAME + '" nebol nájdený.');
  return sh;
}

function getTz_() {
  return SpreadsheetApp.getActiveSpreadsheet().getSpreadsheetTimeZone() || 'Europe/Bratislava';
}

function checkToken_(token) {
  if (!API_TOKEN) return true;
  return String(token || '') === String(API_TOKEN);
}

function jsonOut_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function parseSheetDate_(val, tz) {
  if (val instanceof Date && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, tz, 'yyyy-MM-dd');
  }
  const s = String(val || '').trim();
  if (!s) return '';
  let m = s.match(/^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/);
  if (m) {
    return m[3] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
  }
  m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) {
    return m[1] + '-' + String(m[2]).padStart(2, '0') + '-' + String(m[3]).padStart(2, '0');
  }
  return '';
}

function isoToDate_(iso) {
  const m = String(iso || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
}

function toNumOrNull_(v) {
  if (v === null || v === undefined || v === '' || v === '-') return null;
  if (typeof v === 'number') return isNaN(v) ? null : v;
  const s = String(v).trim().replace(',', '.');
  if (s === '' || s === '-') return null;
  const n = Number(s);
  return isNaN(n) ? null : n;
}

function detectSessionType_(title) {
  const t = String(title || '').toUpperCase();
  if (t.indexOf('FULL BODY A') !== -1 || t.indexOf('#1') !== -1) return 'A';
  if (t.indexOf('FULL BODY B') !== -1 || t.indexOf('#2') !== -1) return 'B';
  if (t.indexOf('FULL BODY C') !== -1 || t.indexOf('#3') !== -1) return 'C';
  return 'A';
}

function norm_(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/\[.*?\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function replaceWeekdayInTitle_(title, dateObj) {
  const dayName = SK_WEEKDAYS_UPPER[dateObj.getDay()];
  const re = /(PONDELOK|UTOROK|STREDA|ŠTVRTOK|PIATOK|SOBOTA|NEDEĽA)/i;
  if (re.test(title)) {
    return title.replace(re, dayName);
  }
  return title + ' — ' + dayName;
}

function parseAllSessions_(sheet) {
  const tz = getTz_();
  const lastRow = sheet.getLastRow();
  if (lastRow < 4) return [];

  const values = sheet.getRange(1, 1, lastRow, TOTAL_COLS).getValues();
  const displayValues = sheet.getRange(1, 1, lastRow, TOTAL_COLS).getDisplayValues();
  const sessions = [];

  for (let i = 0; i < values.length; i++) {
    const colA = String(displayValues[i][0] || '').trim();
    if (!/TRÉNING\s*#/i.test(colA)) continue;

    const titleRow = i + 1;
    const dateRow = i + 2;
    const colHeaderRow = i + 3;
    if (dateRow > lastRow || colHeaderRow > lastRow) continue;

    const rawDate = values[dateRow - 1][COL.MACHINE - 1];
    const displayDate = String(displayValues[dateRow - 1][COL.MACHINE - 1] || '').trim();
    const isoDate = parseSheetDate_(rawDate, tz) || parseSheetDate_(displayDate, tz);

    const exercises = [];
    let totalRow = null;
    let totalVolume = 0;
    let endRow = colHeaderRow;

    for (let r = colHeaderRow + 1; r <= lastRow; r++) {
      const rowVal = values[r - 1];
      const rowDisp = displayValues[r - 1];
      const name = String(rowDisp[COL.NAME - 1] || '').trim();

      if (!name) continue;
      if (/^SPOLU/i.test(name)) {
        totalRow = r;
        endRow = r;
        totalVolume = toNumOrNull_(rowVal[COL.VOLUME - 1]) || 0;
        break;
      }
      if (/TRÉNING\s*#/i.test(name)) {
        break;
      }

      endRow = r;
      const warmups = [
        { label: 'W1', weight: toNumOrNull_(rowVal[COL.W1_W - 1]), reps: toNumOrNull_(rowVal[COL.W1_R - 1]), rest: String(rowDisp[COL.W1_REST - 1] || '').trim() },
        { label: 'W2', weight: toNumOrNull_(rowVal[COL.W2_W - 1]), reps: toNumOrNull_(rowVal[COL.W2_R - 1]), rest: String(rowDisp[COL.W2_REST - 1] || '').trim() },
        { label: 'W3', weight: toNumOrNull_(rowVal[COL.W3_W - 1]), reps: toNumOrNull_(rowVal[COL.W3_R - 1]), rest: String(rowDisp[COL.W3_REST - 1] || '').trim() },
        { label: 'W4', weight: toNumOrNull_(rowVal[COL.W4_W - 1]), reps: toNumOrNull_(rowVal[COL.W4_R - 1]), rest: String(rowDisp[COL.W4_REST - 1] || '').trim() }
      ];

      const sets = [
        { weight: toNumOrNull_(rowVal[COL.S1_W - 1]), reps: toNumOrNull_(rowVal[COL.S1_R - 1]) },
        { weight: toNumOrNull_(rowVal[COL.S2_W - 1]), reps: toNumOrNull_(rowVal[COL.S2_R - 1]) },
        { weight: toNumOrNull_(rowVal[COL.S3_W - 1]), reps: toNumOrNull_(rowVal[COL.S3_R - 1]) },
        { weight: toNumOrNull_(rowVal[COL.S4_W - 1]), reps: toNumOrNull_(rowVal[COL.S4_R - 1]) }
      ];

      exercises.push({
        row: r,
        name: name,
        machine: String(rowDisp[COL.MACHINE - 1] || '').trim(),
        target: String(rowDisp[COL.TARGET - 1] || '').trim(),
        rest: String(rowDisp[COL.REST - 1] || '').trim(),
        estWeight: toNumOrNull_(rowVal[COL.EST_WEIGHT - 1]),
        warmups: warmups,
        sets: sets,
        maxWeight: toNumOrNull_(rowVal[COL.MAX_W - 1]),
        volume: toNumOrNull_(rowVal[COL.VOLUME - 1]) || 0,
        note: String(rowDisp[COL.NOTE - 1] || '').trim()
      });
    }

    sessions.push({
      blockIndex: sessions.length,
      title: colA,
      type: detectSessionType_(colA),
      titleRow: titleRow,
      dateRow: dateRow,
      endRow: endRow,
      date: isoDate,
      displayDate: displayDate,
      totalRow: totalRow,
      totalVolume: totalVolume,
      exercises: exercises
    });
  }

  return sessions;
}

function doGet(e) {
  try {
    const p = (e && e.parameter) ? e.parameter : {};
    if (!checkToken_(p.token)) {
      return jsonOut_({ ok: false, error: 'Neplatný API token.' });
    }
    const sheet = getSheet_();
    const tz = getTz_();
    const sessions = parseAllSessions_(sheet);
    const action = String(p.action || 'list').toLowerCase();

    if (action === 'get' && p.date) {
      const found = sessions.find(function (s) {
        return s.date === p.date && (!p.type || s.type === p.type);
      }) || null;
      return jsonOut_({ ok: true, tz: tz, sheetName: SHEET_NAME, session: found });
    }

    return jsonOut_({
      ok: true,
      tz: tz,
      sheetName: SHEET_NAME,
      updatedAt: new Date().toISOString(),
      sessions: sessions
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function writeIfNotFormula_(sheet, row, col, value, formulasRow, colOffset) {
  const f = formulasRow[colOffset];
  if (f && String(f).startsWith('=')) return false;
  if (value === null || value === undefined || value === '') {
    sheet.getRange(row, col).clearContent();
  } else {
    sheet.getRange(row, col).setValue(value);
  }
  return true;
}

/**
 * Skopíruje posledný existujúci blok daného typu (A/B/C) na koniec hárku (pod lastRow + 1 prázdny riadok).
 * Zachová formátovanie, farby aj všetky relatívne vzorce (W1–W4, Z, AA, SPOLU).
 */
function cloneTemplateBlockAtBottom_(sheet, sessions, desiredType, dateObj, tz) {
  const sameType = sessions.filter(function (s) { return s.type === desiredType; });
  const template = sameType.length > 0 ? sameType[sameType.length - 1] : sessions[sessions.length - 1];
  if (!template) {
    throw new Error('V hárku "' + SHEET_NAME + '" nebol nájdený žiadny vzorový blok pre typ ' + desiredType + '.');
  }

  const blockHeight = template.endRow - template.titleRow + 1;
  const lastRow = sheet.getLastRow();
  const destStartRow = lastRow + 2; // 1 prázdny oddeľovací riadok medzi tréningami

  // Zabezpeč dostatok riadkov v hárku
  const needed = destStartRow + blockHeight + 2;
  if (sheet.getMaxRows() < needed) {
    sheet.insertRowsAfter(sheet.getMaxRows(), needed - sheet.getMaxRows());
  }

  const srcRange = sheet.getRange(template.titleRow, 1, blockHeight, TOTAL_COLS);
  const dstRange = sheet.getRange(destStartRow, 1, blockHeight, TOTAL_COLS);
  srcRange.copyTo(dstRange, SpreadsheetApp.CopyPasteType.PASTE_NORMAL, false);

  // Skopíruj aj výšky riadkov pre čistý vzhľad
  for (let i = 0; i < blockHeight; i++) {
    try {
      sheet.setRowHeight(destStartRow + i, sheet.getRowHeight(template.titleRow + i));
    } catch (ignore) {}
  }

  // Uprav názov bloku so skutočným dňom v týždni podľa dateObj
  const newTitle = replaceWeekdayInTitle_(template.title, dateObj);
  sheet.getRange(destStartRow, COL.NAME).setValue(newTitle);

  // Nastav dátum v bunke B{destStartRow + 1}
  const newDateRow = destStartRow + 1;
  const dateCell = sheet.getRange(newDateRow, COL.MACHINE);
  dateCell.setValue(dateObj);
  dateCell.setNumberFormat('d.m.yyyy');

  // Vymaž staré pracovné série (R..Y) a staré poznámky (AB) v nových riadkoch cvikov (vzorec sa nikdy nevymaže)
  const firstExRow = destStartRow + 3;
  const lastExRow = template.totalRow ? (destStartRow + (template.totalRow - template.titleRow) - 1) : (destStartRow + blockHeight - 1);
  for (let r = firstExRow; r <= lastExRow; r++) {
    const formulas = sheet.getRange(r, 1, 1, TOTAL_COLS).getFormulas()[0];
    for (let c = COL.S1_W; c <= COL.S4_R; c++) {
      if (!formulas[c - 1] || !String(formulas[c - 1]).startsWith('=')) {
        sheet.getRange(r, c).clearContent();
      }
    }
    if (!formulas[COL.NOTE - 1] || !String(formulas[COL.NOTE - 1]).startsWith('=')) {
      sheet.getRange(r, COL.NOTE).clearContent();
    }
  }

  SpreadsheetApp.flush();
  const refreshed = parseAllSessions_(sheet);
  return refreshed.find(function (s) { return s.dateRow === newDateRow; }) || null;
}

/**
 * POST endpoint (Upsert):
 * - Ak pre zadaný dátum + typ (A/B/C) už existuje blok (alebo sedí blockDateRow), aktualizuje ho.
 * - Ak neexistuje, automaticky vytvorí nový blok pod posledný riadok hárku z najnovšej šablóny daného typu.
 */
function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(12000);
    const raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    const payload = JSON.parse(raw);

    if (!checkToken_(payload.token)) {
      return jsonOut_({ ok: false, error: 'Neplatný API token.' });
    }

    const sheet = getSheet_();
    const tz = getTz_();
    const sessions = parseAllSessions_(sheet);

    const desiredType = (payload.type && /^(A|B|C)$/i.test(payload.type))
      ? String(payload.type).toUpperCase()
      : 'A';
    const targetIso = payload.newDate || payload.originalDate || Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
    const targetDateObj = isoToDate_(targetIso) || new Date();

    // 1. Nájdenie existujúceho bloku pre rovnaký dátum + typ
    let target = null;
    let writeMode = 'updated';

    // Priorita A: presná zhoda dátumu aj typu tréningu
    target = sessions.find(function (s) {
      return s.date === targetIso && s.type === desiredType;
    }) || null;

    // Priorita B: explicitné blockDateRow (len ak sedí typ a používateľ menil dátum toho istého bloku)
    if (!target && payload.blockDateRow && payload.mode !== 'upsert') {
      const candidate = sessions.find(function (s) { return s.dateRow === Number(payload.blockDateRow); });
      if (candidate && candidate.type === desiredType) {
        target = candidate;
      }
    }

    // Ak blok ešte neexistuje -> vytvor nový blok na konci hárku
    if (!target) {
      target = cloneTemplateBlockAtBottom_(sheet, sessions, desiredType, targetDateObj, tz);
      writeMode = 'created';
      if (!target) {
        return jsonOut_({ ok: false, error: 'Nepodarilo sa vytvoriť nový blok v hárku.' });
      }
    } else if (payload.newDate && payload.newDate !== target.date) {
      const cell = sheet.getRange(target.dateRow, COL.MACHINE);
      cell.setValue(targetDateObj);
      cell.setNumberFormat('d.m.yyyy');
      sheet.getRange(target.titleRow, COL.NAME).setValue(replaceWeekdayInTitle_(target.title, targetDateObj));
    }

    const writtenDate = Utilities.formatDate(targetDateObj, tz, 'yyyy-MM-dd');

    // 2. Zápis cvikov (vzorec v W1-W4, Z, AA a SPOLU sa NIKDY neprepíše!)
    const incoming = Array.isArray(payload.exercises) ? payload.exercises : [];
    let updatedRows = 0;

    incoming.forEach(function (exPayload, idx) {
      let exRow = null;
      if (exPayload.row && writeMode === 'updated') {
        const byRow = target.exercises.find(function (x) { return x.row === Number(exPayload.row); });
        if (byRow && norm_(byRow.name) === norm_(exPayload.name || byRow.name)) {
          exRow = byRow;
        }
      }
      if (!exRow && exPayload.name) {
        exRow = target.exercises.find(function (x) { return norm_(x.name) === norm_(exPayload.name); });
      }
      if (!exRow && target.exercises[idx]) {
        exRow = target.exercises[idx];
      }
      if (!exRow) return;

      const r = exRow.row;
      const formulas = sheet.getRange(r, 1, 1, TOTAL_COLS).getFormulas()[0];

      // Nastavenie Matrix stroja (stĺpec B)
      if (typeof exPayload.machine === 'string' && exPayload.machine.trim() !== '') {
        writeIfNotFormula_(sheet, r, COL.MACHINE, exPayload.machine.trim(), formulas, COL.MACHINE - 1);
      }

      // Odhad. Váha (kg) (stĺpec E)
      if (exPayload.estWeight !== undefined) {
        const estVal = toNumOrNull_(exPayload.estWeight);
        if (estVal !== null) {
          writeIfNotFormula_(sheet, r, COL.EST_WEIGHT, estVal, formulas, COL.EST_WEIGHT - 1);
        }
      }

      // Pracovné série S1–S4 (stĺpce R..Y)
      const sets = Array.isArray(exPayload.sets) ? exPayload.sets : [];
      const setCols = [
        [COL.S1_W, COL.S1_R],
        [COL.S2_W, COL.S2_R],
        [COL.S3_W, COL.S3_R],
        [COL.S4_W, COL.S4_R]
      ];
      for (let s = 0; s < 4; s++) {
        const sd = sets[s] || {};
        const w = toNumOrNull_(sd.weight);
        const rep = toNumOrNull_(sd.reps);
        writeIfNotFormula_(sheet, r, setCols[s][0], w !== null ? w : '', formulas, setCols[s][0] - 1);
        writeIfNotFormula_(sheet, r, setCols[s][1], rep !== null ? rep : '', formulas, setCols[s][1] - 1);
      }

      // Poznámka / RPE (stĺpec AB)
      if (typeof exPayload.note === 'string') {
        writeIfNotFormula_(sheet, r, COL.NOTE, exPayload.note.trim(), formulas, COL.NOTE - 1);
      }

      updatedRows++;
    });

    SpreadsheetApp.flush();

    const recalculatedVolume = target.totalRow
      ? (toNumOrNull_(sheet.getRange(target.totalRow, COL.VOLUME).getValue()) || 0)
      : null;

    return jsonOut_({
      ok: true,
      mode: writeMode,
      savedAt: new Date().toISOString(),
      dateRow: target.dateRow,
      writtenDate: writtenDate,
      title: sheet.getRange(target.titleRow, COL.NAME).getDisplayValue(),
      updatedRows: updatedRows,
      recalculatedVolume: recalculatedVolume
    });
  } catch (err) {
    return jsonOut_({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (ignore) {}
  }
}
