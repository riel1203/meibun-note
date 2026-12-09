/**
 * 名文ノート — Google Apps Script（スプレッドシートの「拡張機能 → Apps Script」に貼る）
 *
 * 合言葉は、このコードには書かない。
 *   Apps Script の「プロジェクトの設定（歯車）→ スクリプト プロパティ」に
 *   プロパティ名 TOKEN、値に自分で決めた合言葉 を入れる。
 *
 * データはシート「notes」に入る。1行目が項目名。
 * 項目を足すときは、1行目の右端に列を足す（アプリの FIELDS の key と同じ名前）。
 */
const SHEET_NAME = 'notes';
const HEADERS = ['id', 'text', 'source', 'page', 'tags', 'memo', 'created', 'updated', 'deleted'];

function doGet() {
  return ContentService.createTextOutput('名文ノート API は動いています');
}

function doPost(e) {
  let out;
  try {
    const req = JSON.parse(e.postData.contents);
    const token = PropertiesService.getScriptProperties().getProperty('TOKEN');
    if (!token) throw new Error('TOKEN が未設定です（プロジェクトの設定 → スクリプト プロパティ）');
    if (req.token !== token) throw new Error('合言葉が違います');

    if (req.action === 'list') {
      out = { ok: true, notes: listNotes() };
    } else if (req.action === 'upsert') {
      upsertNotes(req.notes || []);
      out = { ok: true };
    } else {
      throw new Error('不明な操作です');
    }
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out))
    .setMimeType(ContentService.MimeType.JSON);
}

function getSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET_NAME);
  if (!sh) sh = ss.insertSheet(SHEET_NAME);
  if (sh.getLastRow() === 0) {
    sh.getRange(1, 1, 1, HEADERS.length).setNumberFormat('@').setValues([HEADERS]);
    sh.setFrozenRows(1);
  }
  return sh;
}

function getHeaders(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getDisplayValues()[0].map(String);
}

function listNotes() {
  const sh = getSheet();
  const h = getHeaders(sh);
  const n = sh.getLastRow() - 1;
  if (n <= 0) return [];
  const rows = sh.getRange(2, 1, n, h.length).getDisplayValues();
  const idCol = h.indexOf('id');
  return rows.filter((r) => r[idCol]).map((r) => {
    const o = {};
    h.forEach((k, i) => { if (k) o[k] = r[i]; });
    return o;
  });
}

function upsertNotes(items) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sh = getSheet();
    const h = getHeaders(sh);
    const idCol = h.indexOf('id');
    const updCol = h.indexOf('updated');
    const last = sh.getLastRow();
    const ids = last > 1
      ? sh.getRange(2, idCol + 1, last - 1, 1).getDisplayValues().map((r) => r[0])
      : [];

    items.forEach((item) => {
      if (!item || !item.id) return;
      const i = ids.indexOf(String(item.id));
      let rowNum, old = null;
      if (i >= 0) {
        rowNum = i + 2;
        old = sh.getRange(rowNum, 1, 1, h.length).getDisplayValues()[0];
        // 表のほうが新しければ上書きしない
        if (updCol >= 0 && old[updCol] && item.updated && String(item.updated) < old[updCol]) return;
      } else {
        rowNum = sh.getLastRow() + 1;
        ids.push(String(item.id));
      }
      // 送られてこなかった項目は、表の値をそのまま残す
      const row = h.map((k, j) =>
        (k && k in item) ? (item[k] == null ? '' : String(item[k])) : (old ? old[j] : ''));
      const range = sh.getRange(rowNum, 1, 1, h.length);
      range.setNumberFormat('@'); // 「12-15」などが日付に化けないように文字として保存
      range.setValues([row]);
    });
  } finally {
    lock.releaseLock();
  }
}
