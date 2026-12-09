'use strict';

/* =========================================================
   項目の定義
   項目を足すとき:
     1. ここに1行足す（key は半角英字）
     2. スプレッドシートの1行目に、同じ key の列を足す
   自動で入る項目: id, created（保存した日）, updated, deleted
   ========================================================= */
const FIELDS = [
  { key: 'text',   label: '文章', short: '文章', type: 'textarea', required: true },
  { key: 'source', label: '出典（論文・本の名前）', short: '出典', type: 'text', list: 'sources' },
  { key: 'page',   label: 'ページ', short: 'ページ', type: 'text' },
  { key: 'tags',   label: 'タグ（「,」か「、」で区切る）', short: 'タグ', type: 'text' },
  { key: 'memo',   label: 'ひとことメモ', short: 'メモ', type: 'textarea' },
];

/* ===== 端末内の保存 ===== */
const $ = (s) => document.querySelector(s);
function load(key, def) {
  try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; }
  catch (e) { return def; }
}
function store(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { toast('端末に保存できませんでした'); }
}

let settings = load('mb.settings', { url: '', token: '', size: 'm' });
let notes = load('mb.notes', []);    // 最後に表から読んだ内容
let outbox = load('mb.outbox', []);  // まだ表に送れていない変更
let editingId = null;
let prefill = null;

/* ===== 小さな道具 ===== */
function pad(n) { return String(n).padStart(2, '0'); }
function now() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ` +
         `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function splitTags(s) {
  return [...new Set(String(s || '').split(/[,、，]/).map((t) => t.trim()).filter(Boolean))];
}
function norm(s) { return String(s || '').normalize('NFKC').toLowerCase(); }
function sourceLine(n) {
  const p = String(n.page || '').trim();
  const page = p ? (/^\d+([-–~]\d+)?$/.test(p) ? 'p.' + p : p) : ''; // 数字だけなら p. を付ける
  return [n.source, page].filter(Boolean).join('　');
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2500);
}

/* ===== データ ===== */
function allNotes() {
  const map = new Map(notes.map((n) => [n.id, n]));
  for (const n of outbox) map.set(n.id, n);
  return [...map.values()];
}
function active() { return allNotes().filter((n) => !n.deleted); }
function findNote(id) { return allNotes().find((n) => n.id === id); }

function enqueue(note) {
  outbox = outbox.filter((n) => n.id !== note.id);
  outbox.push(note);
  store('mb.outbox', outbox);
  updatePending();
  sync();
}

/* ===== Apps Script との通信 ===== */
async function api(action, payload) {
  if (!settings.url || !settings.token) throw new Error('設定でURLと合言葉を入れてください');
  const res = await fetch(settings.url, {
    method: 'POST',
    // text/plain にすると Apps Script でも通信が通る
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(Object.assign({ token: settings.token, action }, payload)),
  });
  const j = await res.json();
  if (!j.ok) throw new Error(j.error || 'エラー');
  return j;
}

let syncing = false;
async function sync() {
  if (syncing || !settings.url || !settings.token) return;
  syncing = true;
  try {
    if (outbox.length) {
      const batch = outbox.slice();
      await api('upsert', { notes: batch });
      outbox = outbox.filter((n) => !batch.includes(n));
      store('mb.outbox', outbox);
    }
    const j = await api('list');
    notes = j.notes;
    store('mb.notes', notes);
  } catch (e) {
    console.warn('同期できませんでした:', e.message); // 電波がないときは、次の機会に送る
  } finally {
    syncing = false;
    updatePending();
    refresh();
  }
}

function updatePending() {
  const p = $('#pending');
  p.hidden = outbox.length === 0;
  p.textContent = `未送信 ${outbox.length}`;
}

/* ===== 画面の切り替え ===== */
function show(name) {
  for (const v of document.querySelectorAll('.view')) v.hidden = v.id !== 'v-' + name;
  window.scrollTo(0, 0);
}
function route() {
  const [name, id] = location.hash.slice(1).split('/');
  if (name === 'view' && findNote(id)) { renderView(findNote(id)); show('view'); }
  else if (name === 'edit' && findNote(id)) { openForm(findNote(id)); show('edit'); }
  else if (name === 'new') { openForm(null, prefill || {}); prefill = null; show('edit'); }
  else if (name === 'settings') { renderSettings(); show('settings'); }
  else { renderList(); show('list'); }
}
function refresh() {
  const name = location.hash.slice(1).split('/')[0];
  if (name === 'settings') renderTrash();
  else if (name !== 'edit' && name !== 'new') route();
}

/* ===== 一覧 ===== */
function fillSelect(sel, values, allLabel) {
  const cur = sel.value;
  sel.innerHTML = '';
  sel.append(new Option(allLabel, ''));
  for (const v of values) sel.append(new Option(v, v));
  sel.value = values.includes(cur) ? cur : '';
}
function counted(arr, getList) {
  const c = new Map();
  for (const n of arr) for (const v of getList(n)) c.set(v, (c.get(v) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).map((e) => e[0]);
}
function allTags() { return counted(active(), (n) => splitTags(n.tags)); }
function allSources() { return counted(active(), (n) => (n.source ? [n.source] : [])); }

function renderList() {
  const arr0 = active();
  fillSelect($('#f-tag'), allTags(), 'タグ');
  fillSelect($('#f-source'), allSources(), '出典');

  const q = norm($('#q').value.trim());
  const tag = $('#f-tag').value;
  const src = $('#f-source').value;
  const dir = $('#sort').value === 'old' ? 1 : -1;

  const arr = arr0.filter((n) => {
    if (tag && !splitTags(n.tags).includes(tag)) return false;
    if (src && n.source !== src) return false;
    if (q && !norm(FIELDS.map((f) => n[f.key]).join(' ')).includes(q)) return false;
    return true;
  }).sort((a, b) => dir * (String(a.created).localeCompare(String(b.created)) || String(a.id).localeCompare(String(b.id))));

  const ul = $('#list');
  ul.innerHTML = '';
  for (const n of arr) {
    const li = el('li');
    const a = el('a');
    a.href = '#view/' + n.id;
    a.append(el('span', 'one-line', String(n.text).replace(/\s+/g, ' ')));
    a.append(el('span', 'sub', sourceLine(n) || ' '));
    li.append(a);
    ul.append(li);
  }
  $('#count').textContent = arr0.length ? `${arr.length} / ${arr0.length} 件` : '';
  const empty = $('#empty');
  empty.hidden = arr0.length > 0;
  empty.textContent = settings.url ? 'まだ保存した文章はありません。'
    : '右上の「設定」で、Apps Script のURLと合言葉を入れてください。';
}
for (const id of ['#q', '#f-tag', '#f-source', '#sort']) {
  $(id).addEventListener('input', renderList);
}

/* ===== 全文 ===== */
function renderView(n) {
  $('#d-text').textContent = n.text;
  $('#d-source').textContent = sourceLine(n);
  const tags = $('#d-tags');
  tags.innerHTML = '';
  for (const t of splitTags(n.tags)) tags.append(el('span', '', t));
  $('#d-memo').textContent = n.memo || '';
  $('#d-date').textContent = '保存した日 ' + String(n.created).slice(0, 10);
  // 追加した項目も表示
  const extra = FIELDS.filter((f) => !['text', 'source', 'page', 'tags', 'memo'].includes(f.key) && n[f.key]);
  if (extra.length) $('#d-date').textContent += '　' + extra.map((f) => `${f.short}: ${n[f.key]}`).join('　');

  $('#d-edit').onclick = () => { location.hash = '#edit/' + n.id; };
  $('#d-copy').onclick = async () => {
    const s = n.text + (sourceLine(n) ? '\n— ' + sourceLine(n) : '');
    try { await navigator.clipboard.writeText(s); toast('コピーしました'); }
    catch (e) { toast('コピーできませんでした'); }
  };
  $('#d-del').onclick = () => {
    if (!confirm('この文章を削除しますか？\n（設定画面から元に戻せます）')) return;
    enqueue(Object.assign({}, n, { deleted: '1', updated: now() }));
    location.hash = '#list';
  };
}

/* ===== 入力・編集 ===== */
function buildForm() {
  const box = $('#fields');
  const dl = el('datalist'); dl.id = 'sources';
  box.append(dl);
  for (const f of FIELDS) {
    const label = el('label', '', f.label);
    const input = el(f.type === 'textarea' ? 'textarea' : 'input');
    input.name = f.key;
    if (f.type !== 'textarea') input.type = 'text';
    if (f.required) input.required = true;
    if (f.list) input.setAttribute('list', f.list);
    if (f.key === 'memo') input.style.minHeight = '4em';
    label.append(input);
    box.append(label);
    if (f.key === 'text') {
      // PDFからコピーしたときの途中の改行をつなぐ
      const b = el('button', 'btn small', '改行をつなぐ');
      b.type = 'button';
      b.onclick = () => { input.value = joinLines(input.value); };
      box.append(b);
    }
  }
  $('#form').tags.addEventListener('input', markChips);
}
function joinLines(s) {
  return s.replace(/-\n(?=[a-z])/g, '')            // 英語のハイフン区切り
    .replace(/([^\n])\n(?=[^\n])/g, (m, a, off, all) => {
      const b = all[off + 2];
      const latin = /[A-Za-z0-9.,;:!?)]/.test(a) && /[A-Za-z0-9(]/.test(b);
      const hangul = /[가-힣]/.test(a) || /[가-힣]/.test(b);
      return a + (latin || hangul ? ' ' : '');
    });
}
function markChips() {
  const cur = splitTags($('#form').tags.value);
  for (const b of document.querySelectorAll('#tag-suggest button')) {
    b.classList.toggle('on', cur.includes(b.textContent));
  }
}
function openForm(note, pre) {
  const form = $('#form');
  editingId = note ? note.id : null;
  const data = note || Object.assign({ source: load('mb.lastSource', '') }, pre);
  for (const f of FIELDS) form[f.key].value = data[f.key] || '';

  const dl = $('#sources');
  dl.innerHTML = '';
  for (const s of allSources()) dl.append(new Option(s));

  const box = $('#tag-suggest');
  box.innerHTML = '';
  for (const t of allTags().slice(0, 30)) {
    const b = el('button', '', t);
    b.type = 'button';
    b.onclick = () => {
      let cur = splitTags(form.tags.value);
      cur = cur.includes(t) ? cur.filter((x) => x !== t) : cur.concat(t);
      form.tags.value = cur.join(', ');
      markChips();
    };
    box.append(b);
  }
  markChips();
}
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  const form = e.target;
  const vals = {};
  for (const f of FIELDS) vals[f.key] = form[f.key].value.trim();
  vals.tags = splitTags(vals.tags).join(', ');
  if (!vals.text) return;
  const t = now();
  let note;
  if (editingId) {
    note = Object.assign({}, findNote(editingId), vals, { updated: t });
  } else {
    note = Object.assign({ id: newId() }, vals, { created: t, updated: t, deleted: '' });
  }
  store('mb.lastSource', vals.source);
  enqueue(note);
  toast(navigator.onLine ? '保存しました' : '端末に保存しました（つながったら送ります）');
  location.hash = editingId ? '#view/' + note.id : '#list';
});

/* ===== 設定 ===== */
function applySize() { document.documentElement.dataset.size = settings.size || 'm'; }
function renderSettings() {
  $('#s-url').value = settings.url;
  $('#s-token').value = settings.token;
  $('#s-size').value = settings.size || 'm';
  $('#s-status').textContent = '';
  renderTrash();
}
$('#s-save').addEventListener('click', async () => {
  settings.url = $('#s-url').value.trim();
  settings.token = $('#s-token').value.trim();
  store('mb.settings', settings);
  const st = $('#s-status');
  st.textContent = '確認中…';
  try {
    const j = await api('list');
    notes = j.notes; store('mb.notes', notes);
    st.textContent = `接続できました（${j.notes.length} 件）`;
    sync();
  } catch (e) {
    st.textContent = '接続できませんでした: ' + e.message;
  }
});
$('#s-size').addEventListener('input', () => {
  settings.size = $('#s-size').value;
  store('mb.settings', settings);
  applySize();
});
function renderTrash() {
  const ul = $('#trash');
  ul.innerHTML = '';
  const del = allNotes().filter((n) => n.deleted);
  for (const n of del) {
    const li = el('li');
    const row = el('div', 'item');
    row.append(el('span', 'one-line', String(n.text).replace(/\s+/g, ' ')));
    const b = el('button', 'btn small', '元に戻す');
    b.onclick = () => enqueue(Object.assign({}, n, { deleted: '', updated: now() }));
    row.append(b);
    li.append(row);
    ul.append(li);
  }
  $('#trash-empty').hidden = del.length > 0;
}

/* ===== Markdown 書き出し ===== */
$('#s-export').addEventListener('click', () => {
  const arr = active().sort((a, b) => String(a.created).localeCompare(String(b.created)));
  const out = [`# Memoel（${now().slice(0, 10)} 書き出し・${arr.length} 件）`, ''];
  for (const n of arr) {
    out.push(...String(n.text).split('\n').map((l) => '> ' + l), '');
    for (const f of FIELDS) {
      if (f.key !== 'text' && n[f.key]) out.push(`- ${f.short}: ${String(n[f.key]).replace(/\n/g, ' ')}`);
    }
    out.push(`- 保存した日: ${String(n.created).slice(0, 10)}`, '', '---', '');
  }
  const blob = new Blob([out.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const a = el('a');
  a.href = URL.createObjectURL(blob);
  a.download = `memoel-${now().slice(0, 10)}.md`;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

/* =========================================================
   外から文章を受け取る
   - Androidの「共有」: ?title=…&text=…&url=…
   - 注釈リーダーなど: ?text=…&source=…&page=…&tags=…&memo=…
     （FIELDS の key ならどれでも入れられる）
   ========================================================= */
function handleIncoming() {
  const p = new URLSearchParams(location.search);
  if (![...p.keys()].some((k) => k === 'text' || k === 'url' || k === 'title')) return false;
  const pre = {};
  for (const f of FIELDS) if (p.get(f.key)) pre[f.key] = p.get(f.key);
  let text = (pre.text || '').trim();
  let url = p.get('url') || '';
  const m = text.match(/\s*(https?:\/\/\S+)\s*$/);   // 文章の最後についたURLは分ける
  if (m && m.index > 0) { url = url || m[1]; text = text.slice(0, m.index); }
  text = text.replace(/^["“「](.*)["”」]$/s, '$1').trim(); // 前後の引用符を外す
  pre.text = text;
  if (!pre.source && p.get('title')) pre.source = p.get('title');
  if (url && !pre.memo) pre.memo = url;
  prefill = pre;
  history.replaceState(null, '', location.pathname + '#new');
  return true;
}

/* ===== はじめに ===== */
applySize();
buildForm();
updatePending();
handleIncoming();
route();
window.addEventListener('hashchange', route);
window.addEventListener('online', sync);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
sync();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('sw.js');
}
