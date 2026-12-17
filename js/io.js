// Import, export and the working copy. Import and Export are the only ways data enters or leaves the lab.
// Between them the working copy lives in this browser (one IndexedDB record), so a reload keeps it until the next
// Import replaces it. The Claude API key and your name are kept in localStorage. The key is never exported; the name
// is saved on each label you make, so it leaves with the labels.

const DB_NAME = 'tutor-prompt-lab', DB_STORE = 'work', DB_KEY = 'current';

function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
// IndexedDB can be missing, blocked or silent on file:// pages (Safari, private windows), so every call gives up
// after a few seconds instead of waiting for ever.
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, reject) => setTimeout(() => reject(new Error('This browser did not answer in time.')), ms))]);
async function idbDo(mode, fn) {
  if (!window.indexedDB) throw new Error('This browser has no IndexedDB here.');
  const db = await withTimeout(idb(), 3000);
  return withTimeout(new Promise((resolve, reject) => {
    const tx = db.transaction(DB_STORE, mode), req = fn(tx.objectStore(DB_STORE));
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  }), 5000);
}

// work: { lab, log, source, importedAt, exportedAt }. log: the change log since the import or last full export (core.js).
async function loadWork() {
  try { return (await idbDo('readonly', (s) => s.get(DB_KEY))) || null; } catch { return null; }
}
let saveTimer = null, savePending = null, workKept = null; // workKept: false once a save has failed
function saveWork(work) {
  savePending = work;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushWork, 300);
}
async function flushWork() {
  clearTimeout(saveTimer);
  if (!savePending) return;
  const w = savePending;
  savePending = null;
  try { await idbDo('readwrite', (s) => s.put(w, DB_KEY)); workKept = true; } catch (e) { workKept = false; console.warn('Could not keep the working copy in this browser', e); if (typeof render === 'function') render(); }
}

const readFile = (file) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsText(file);
});

function download(name, text, type = 'application/json') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// Per-viewer settings, not part of the lab file.
const LOCAL = { key: 'tutor-prompt-lab:apiKey', name: 'tutor-prompt-lab:name', exemplar: 'tutor-prompt-lab:exemplar' };
const localGet = (k) => { try { return localStorage.getItem(k) || ''; } catch { return ''; } };
const localSet = (k, v) => { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch {} };
