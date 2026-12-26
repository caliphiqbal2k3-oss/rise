// Rise — personal app for prayers, Quran, study, languages, fitness and daily habits
import { calcTimes } from './praycalc.js';
import morphdom from './morphdom.js';
import { AZKAR, DUAS, AZKAR_QUOTE } from './azkar-data.js';
import { prepareAudio, startRecording, stopRecording, isRecording, audioUrl, playUrl, stopPlayback } from './audio.js';

const CFG = {
  url: 'https://xqlexvdshrkceguozfsc.supabase.co',
  key: 'sb_publishable_TKOn0esFhNFyVP_V-IRzng_9jLX0nuC',
  vapid: 'BNUbiXDUvBrCQ9jNINz3HB-l6SWbhPnO6JKPRXx0rdt_162OHddmY5YdWBjgbwhgrMbxLo58N2fykMe9_1c0r4A'
};
const APP_VERSION = '29';
const SB_LIB = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
const AUTH_KEY = 'sb-' + new URL(CFG.url).hostname.split('.')[0] + '-auth-token';
// Every request to Supabase gives up after a while, so a weak signal can never freeze syncing
function timedFetch(input, init = {}) {
  const u = typeof input === 'string' ? input : input.url, ms = /\/storage\/v1\//.test(u) ? 90000 : 20000;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), ms);
  if (init.signal) init.signal.addEventListener('abort', () => ctl.abort());
  return fetch(input, { ...init, signal: ctl.signal }).finally(() => clearTimeout(t));
}
// The Supabase library is loaded when needed; if it can't be loaded (offline), Rise still opens from what is saved
let sb = null, sbLoading = null;
function ensureSb() {
  if (sb) return Promise.resolve(true);
  if (!sbLoading) sbLoading = import(SB_LIB).then(m => {
    sb = m.createClient(CFG.url, CFG.key, { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: timedFetch } });
    wireAuth(); return true;
  }).catch(e => { console.warn('supabase lib', e); sbLoading = null; return false; });
  return sbLoading;
}
async function hasSession() { try { const { data } = await sb.auth.getSession(); return !!data.session; } catch { return false; } }
const withTimeout = (p, ms, v) => Promise.race([p, new Promise(r => setTimeout(() => r(v), ms))]);

/* ---------------- small helpers ---------------- */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
const calToday = () => ymd(new Date());
// Rise's day runs from Fajr to Fajr: between midnight and Fajr it is still the previous day
let _tdCache = { k: '', v: '' };
const today = () => { const n = new Date(), c = ymd(n), k = c + ':' + n.getHours() + ':' + n.getMinutes(); if (_tdCache.k === k) return _tdCache.v; let v = c; try { if (n < adhan(c, 'fajr')) v = addDays(c, -1); } catch { } _tdCache = { k, v }; return v; };
const diffDays = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5);
const toMin = t => { if (!t) return 0; const [h, m] = t.split(':').map(Number); return h * 60 + m; };
const at = (date, time) => { const d = parseYmd(date); const m = toMin(time); d.setHours(Math.floor(m / 60), m % 60, 0, 0); return d; };
const fmt12 = t => { if (!t) return ''; let [h, m] = t.split(':').map(Number); const ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return `${h}:${pad(m)} ${ap}`; };
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DOWL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const fmtDate = s => { const d = parseYmd(s); return `${DOW[d.getDay()]} ${d.getDate()} ${MON[d.getMonth()]}`; };
const fmtDateY = s => { const d = parseYmd(s); return `${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()}`; };
const round = (n, p = 2) => Math.round(n * 10 ** p) / 10 ** p;
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function toast(msg, undo) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('undo', !!undo);
  if (undo) { const b = document.createElement('button'); b.textContent = 'Undo'; b.onclick = () => { t.classList.remove('show'); undo(); }; t.appendChild(b); }
  t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), undo ? 5000 : 2400);
}
function deleteWithUndo(id, msg = 'Deleted') { const it = item(id); if (!it) return; const copy = structuredClone(it); delItem(id); toast(msg, () => { S.items.push(copy); putItem(copy); render(); }); }
function dayWithUndo(date, fn, isUntick, msg = 'Unticked') { const prev = structuredClone(day(date)); setDay(date, fn); if (isUntick) toast(msg, () => { setDay(date, x => { for (const k of Object.keys(x)) delete x[k]; Object.assign(x, prev); }); render(); }); }
function countdownText(days) { return days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : `${days} days remaining`; }

/* ---------------- icons ---------------- */
const imgSrc = p => (p && p.startsWith('assets/') ? p.replace(/\.jpg$/, '.webp') : p);
const P = d => `<svg viewBox="0 0 24 24"><path d="${d}"/></svg>`;
const I = {
  tasks: P('M7 4h10a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM9 4V3h6v1M8.5 11l1.5 1.5L13 9.5M8.5 17l1.5 1.5L13 15.5'),
  mosque: P('M4 21V11a8 8 0 0 1 16 0v10M2 21h20M9 21v-4a3 3 0 0 1 6 0v4M12 3V1'),
  book: P('M12 6c-2-1.5-5-2-8-1.5v14c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5v-14c-3-.5-6 0-8 1.5zM12 6v14'),
  drop: P('M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z'),
  dumbbell: P('M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12'),
  moon: P('M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z'),
  cap: P('M2 9l10-5 10 5-10 5zM6 11v5c3 2 9 2 12 0v-5M22 9v6'),
  doc: P('M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9zM14 3v6h6M8 13h8M8 17h5'),
  crescent: P('M12 3a6 6 0 0 0 0 12 6 6 0 0 1 0-12zM17 8l1 2 2 .3-1.5 1.4.4 2.3-1.9-1-1.9 1 .4-2.3L14 10.3l2-.3z'),
  bell: P('M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 0 0 4 0'),
  home: P('M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z'),
  more: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M15 6l-6 6 6 6"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12l4 4 10-10"/></svg>',
  walk: P('M13 4a1.5 1.5 0 1 0 0-.01M10 21l2-6 3 3v3M8 12l2-4 4 1 2 3 3 1M12 8l-1 5'),
  calendar: P('M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM3 10h18M8 3v4M16 3v4'),
  gift: P('M4 11h16v10H4zM2 7h20v4H2zM12 7v14M12 7c-2-4-6-4-6-1s4 1 6 1zM12 7c2-4 6-4 6-1s-4 1-6 1z'),
  note: P('M5 4h14v16H5zM8 9h8M8 13h8M8 17h5'),
  hand: P('M7 11V6a1.5 1.5 0 0 1 3 0v5M10 10V4.5a1.5 1.5 0 0 1 3 0V10M13 10V5.5a1.5 1.5 0 0 1 3 0V12M16 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a6 6 0 0 1-5-3l-2.5-4.5a1.5 1.5 0 0 1 2.5-1.5L7 13'),
  plate: P('M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10z'),
  settings: P('M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z'),
  chart: P('M4 20V10M10 20V4M16 20v-7M22 20H2'),
  body: P('M12 4a2 2 0 1 0 0-.01M6 8h12M12 8v6M9 21l3-7 3 7'),
  lang: P('M3 5h10M8 3v2M5 5c0 4 3 7 7 8M11 5c0 4-3 7-7 8M13 21l4-10 4 10M14.5 17h5'),
  plus: P('M12 5v14M5 12h14'),
  fajr: P('M3 17h18M6 13a6 6 0 0 1 12 0M12 4v2M4.5 8l1.5 1.5M19.5 8L18 9.5M8 21h8'),
  sunrise: P('M3 18h18M7 14a5 5 0 0 1 10 0M12 3v4M9 5l3-3 3 3M4 11l1.5 1M20 11l-1.5 1'),
  dhuhr: P('M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4'),
  asr: P('M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 3v2M12 19v2M5 12H3M21 12h-2M6.3 6.3l1.4 1.4M16.3 16.3l1.4 1.4M6.3 17.7l1.4-1.4M16.3 7.7l1.4-1.4'),
  maghrib: P('M3 18h18M7 14a5 5 0 0 1 10 0M12 3v6M9 6l3 3 3-3M4 11l1.5 1M20 11l-1.5 1'),
  isha: P('M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5zM17 4l.6 1.4L19 6l-1.4.6L17 8l-.6-1.4L15 6l1.4-.6z'),
  beads: P('M12 3a2 2 0 1 0 0 .01M7 5.5a2 2 0 1 0 0 .01M17 5.5a2 2 0 1 0 0 .01M4.5 10a2 2 0 1 0 0 .01M19.5 10a2 2 0 1 0 0 .01M6 15a2 2 0 1 0 0 .01M18 15a2 2 0 1 0 0 .01M12 14v4M10 20h4l-2 2z'),
  search: P('M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.5-4.5'),
  trash: P('M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3'),
  film: P('M4 4h16v16H4zM8 4v16M16 4v16M4 8h4M4 12h4M4 16h4M16 8h4M16 12h4M16 16h4'),
  dice: P('M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5'),
  heart: P('M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z'),
  lock: P('M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3'),
  pin: '<svg viewBox="0 0 24 24" width="20" height="20" fill="#8A6A2E"><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5z"/></svg>'
};

/* ---------------- constants ---------------- */
const PR = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
const PN = { fajr: 'Fajr', sunrise: 'Sunrise', dhuhr: 'Dhuhr', asr: 'Asr', maghrib: 'Maghrib', isha: 'Isha' };
const HM = ['Muharram', 'Safar', 'Rabi al-Awwal', 'Rabi al-Thani', 'Jumada al-Awwal', 'Jumada al-Thani', 'Rajab', 'Shaban', 'Ramadan', 'Shawwal', 'Dhu al-Qadah', 'Dhu al-Hijjah'];
const SURAH = ['Al-Fatihah', 'Al-Baqarah', 'Al-Imran', 'An-Nisa', 'Al-Maidah', 'Al-Anam', 'Al-Araf', 'Al-Anfal', 'At-Tawbah', 'Yunus', 'Hud', 'Yusuf', 'Ar-Rad', 'Ibrahim', 'Al-Hijr', 'An-Nahl', 'Al-Isra', 'Al-Kahf', 'Maryam', 'Ta-Ha', 'Al-Anbiya', 'Al-Hajj', 'Al-Muminun', 'An-Nur', 'Al-Furqan', 'Ash-Shuara', 'An-Naml', 'Al-Qasas', 'Al-Ankabut', 'Ar-Rum', 'Luqman', 'As-Sajdah', 'Al-Ahzab', 'Saba', 'Fatir', 'Ya-Sin', 'As-Saffat', 'Sad', 'Az-Zumar', 'Ghafir', 'Fussilat', 'Ash-Shura', 'Az-Zukhruf', 'Ad-Dukhan', 'Al-Jathiyah', 'Al-Ahqaf', 'Muhammad', 'Al-Fath', 'Al-Hujurat', 'Qaf', 'Adh-Dhariyat', 'At-Tur', 'An-Najm', 'Al-Qamar', 'Ar-Rahman', 'Al-Waqiah', 'Al-Hadid', 'Al-Mujadilah', 'Al-Hashr', 'Al-Mumtahanah', 'As-Saff', 'Al-Jumuah', 'Al-Munafiqun', 'At-Taghabun', 'At-Talaq', 'At-Tahrim', 'Al-Mulk', 'Al-Qalam', 'Al-Haqqah', 'Al-Maarij', 'Nuh', 'Al-Jinn', 'Al-Muzzammil', 'Al-Muddaththir', 'Al-Qiyamah', 'Al-Insan', 'Al-Mursalat', 'An-Naba', 'An-Naziat', 'Abasa', 'At-Takwir', 'Al-Infitar', 'Al-Mutaffifin', 'Al-Inshiqaq', 'Al-Buruj', 'At-Tariq', 'Al-Ala', 'Al-Ghashiyah', 'Al-Fajr', 'Al-Balad', 'Ash-Shams', 'Al-Layl', 'Ad-Duha', 'Ash-Sharh', 'At-Tin', 'Al-Alaq', 'Al-Qadr', 'Al-Bayyinah', 'Az-Zalzalah', 'Al-Adiyat', 'Al-Qariah', 'At-Takathur', 'Al-Asr', 'Al-Humazah', 'Al-Fil', 'Quraysh', 'Al-Maun', 'Al-Kawthar', 'Al-Kafirun', 'An-Nasr', 'Al-Masad', 'Al-Ikhlas', 'Al-Falaq', 'An-Nas'];
// first page of each surah in the standard 604-page Madinah mushaf
const SURAH_PAGE = [1, 2, 50, 77, 106, 128, 151, 177, 187, 208, 221, 235, 249, 255, 262, 267, 282, 293, 305, 312, 322, 332, 342, 350, 359, 367, 377, 385, 396, 404, 411, 415, 418, 428, 434, 440, 446, 453, 458, 467, 477, 483, 489, 496, 499, 502, 507, 511, 515, 518, 520, 523, 526, 528, 531, 534, 537, 542, 545, 549, 551, 553, 554, 556, 558, 560, 562, 564, 566, 568, 570, 572, 574, 575, 577, 578, 580, 582, 583, 585, 586, 587, 587, 589, 590, 591, 591, 592, 593, 594, 595, 595, 596, 596, 597, 597, 598, 598, 599, 599, 600, 600, 601, 601, 601, 602, 602, 602, 603, 603, 603, 604, 604, 604];
const surahForPage = p => { let s = 0; for (let i = 0; i < 114; i++) if (SURAH_PAGE[i] <= p) s = i; return s; };
const TRAINED = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Legs', 'Abs', 'Full body'];

const DEF = {
  name: 'Khalifa', theme: 'auto', startDate: null, hideCheck: [],
  iqamah: { fajr: 25, dhuhr: 20, asr: 20, maghrib: 5, isha: 20 },
  gymDays: [0, 1, 2, 3, 4], gymTimes: { 0: '18:30', 1: '18:30', 2: '18:30', 3: '18:30', 4: '18:30' }, gymNudge: 30,
  quranGoal: 30, quranTime: '21:00', waterGoal: 3, bodyDay: 5, bodyTime: '10:00', weeklyTime: '20:00', remindTime: '09:00',
  hijriAdjust: 0, hijriAnchor: null, fastDays: [1, 4],
  reminders: { rel: true, relNeutral: true, azkar: true, custom: true, prayers: true, gym: true, quran: true, languages: true, study: true, exams: true, assignments: true, dates: true, zakat: true, body: true, import: true, weekly: true, fasts: false }
};

/* ---------------- state ---------------- */
const S = { user: null, settings: structuredClone(DEF), days: {}, items: [], times: {}, view: 'today', back: null, prayerDate: null, calMonth: null, histTab: 'week', showPast: {}, online: navigator.onLine };
const cacheKey = () => 'rise-cache-' + (S.user?.id || '');
const queueKey = () => 'rise-queue-' + (S.user?.id || '');
const failedKey = () => 'rise-failed-' + (S.user?.id || '');

/* ---------------- saved copy on the phone (IndexedDB: much more room than localStorage) ---------------- */
let _idb = null;
function idb() {
  if (_idb) return _idb;
  _idb = new Promise((res, rej) => { const r = indexedDB.open('rise', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); })
    .catch(e => { _idb = null; throw e; });
  return _idb;
}
async function idbGet(k) { const db = await idb(); return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); }); }
async function idbSet(k, v) { const db = await idb(); return new Promise((res, rej) => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').put(v, k); tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); }); }
async function idbDel(k) { try { const db = await idb(); await new Promise(res => { const tx = db.transaction('kv', 'readwrite'); tx.objectStore('kv').delete(k); tx.oncomplete = tx.onerror = () => res(); }); } catch { } }
let _cacheT = null;
function saveCache() { clearTimeout(_cacheT); _cacheT = setTimeout(writeCache, 250); }
async function writeCache() {
  if (!S.user) return;
  const snap = JSON.parse(JSON.stringify({ settings: S.settings, days: S.days, items: S.items, times: S.times, savedAt: Date.now() }));
  try { await idbSet(cacheKey(), snap); try { localStorage.removeItem(cacheKey()); } catch { } }
  catch (e) { try { localStorage.setItem(cacheKey(), JSON.stringify(snap)); } catch { } }
}
async function loadCache() {
  let c = null;
  try { c = await idbGet(cacheKey()); } catch { }
  if (!c) try { c = JSON.parse(localStorage.getItem(cacheKey()) || 'null'); } catch { }
  if (!c) return false;
  S.settings = mergeDef(c.settings); S.days = c.days || {}; S.items = c.items || []; S.times = c.times || {};
  srv['settings:me'] = structuredClone(c.settings || {}); for (const [k, v] of Object.entries(S.days)) srv['days:' + k] = v; for (const i of S.items) srv['items:' + i.id] = i.data;
  applyPending(queue); // changes made after the copy was saved
  return true;
}
function mergeDef(s) { const o = { ...structuredClone(DEF), ...(s || {}) }; o.iqamah = { ...DEF.iqamah, ...(s?.iqamah || {}) }; o.reminders = { ...DEF.reminders, ...(s?.reminders || {}) }; o.gymTimes = { ...(s?.gymTimes || DEF.gymTimes) }; return o; }
// put changes that have not reached Supabase yet on top of the data on screen
function applyPending(ops) {
  for (const op of ops) {
    if (op.table === 'days' && op.type === 'upsert') S.days[op.row.day] = op.row.data;
    else if (op.table === 'settings' && op.type === 'upsert') S.settings = mergeDef(op.row.data);
    else if (op.table === 'items' && op.type === 'upsert') { const r = op.row, it = { id: r.id, kind: r.kind, data: r.data, created_at: r.created_at }, i = S.items.findIndex(x => x.id === r.id); if (i >= 0) S.items[i] = it; else S.items.push(it); }
    else if (op.table === 'items' && op.type === 'delete') S.items = S.items.filter(i => i.id !== op.match.id);
    else if (op.table === 'prayer_times' && op.type === 'upsert') for (const r of [].concat(op.row)) S.times[r.day] = { fajr: r.fajr, sunrise: r.sunrise, dhuhr: r.dhuhr, asr: r.asr, maghrib: r.maghrib, isha: r.isha };
  }
}

/* ---------------- sync queue: every change is kept on the phone until Supabase confirms it ---------------- */
let queue = [], recentSent = [];
let queueInIdb = false; // true when the phone's small storage was full and the list had to go to the bigger one
async function loadQueue() {
  try { const big = await idbGet(queueKey()); if (Array.isArray(big) && big.length) { queue = big; queueInIdb = true; return; } } catch { }
  try { queue = JSON.parse(localStorage.getItem(queueKey()) || '[]'); } catch { queue = []; }
}
function saveQueue() {
  const txt = JSON.stringify(queue);
  const small = () => { localStorage.setItem(queueKey(), txt); if (queueInIdb) { queueInIdb = false; idbDel(queueKey()); } };
  try { small(); }
  catch { // phone storage full: drop the old-style copy of the data (it lives in IndexedDB now) and try again
    try { for (const k of Object.keys(localStorage)) if (k.startsWith('rise-cache-')) localStorage.removeItem(k); small(); }
    catch { queueInIdb = true; idbSet(queueKey(), JSON.parse(txt)).then(() => localStorage.removeItem(queueKey())).catch(() => { }); }
  }
}
function keepFailed(op, err) { // Supabase refused this change for good: keep it on the phone instead of throwing it away
  try { const f = JSON.parse(localStorage.getItem(failedKey()) || '[]'); f.push({ op, err: err?.message || String(err), at: new Date().toISOString() }); localStorage.setItem(failedKey(), JSON.stringify(f.slice(-200))); } catch { }
  toast('A change could not be saved · see Settings → Your data');
}
const failedList = () => { try { return JSON.parse(localStorage.getItem(failedKey()) || '[]'); } catch { return []; } };
const KIND_TXT = { exam: 'Exam', assignment: 'Assignment', session: 'Study session', reminder: 'Reminder', person: 'Relationships', event: 'Important date', zakat: 'Zakat date', fast: 'Fasts', nazr: 'Nazr', note: 'Note', movie: 'Movie', task: 'Task', body: 'Measurement', quran: 'Quran reading', khatam: 'Quran round', qada_done: 'Qada prayed', qada_add: 'Older qada', language: 'Language', langlog: 'Language session', phrase: 'Phrase', zikr: 'Zikr', dua: "Du'a" };
const failedText = o => o.table === 'days' ? 'Your day · ' + fmtDate(o.row.day) : o.table === 'settings' ? 'Settings' : o.table === 'prayer_times' ? 'Prayer times' : o.type === 'delete' ? 'Something you deleted' : KIND_TXT[o.row?.kind] || 'Saved item';

/* ---------------- two devices: a change only touches what you changed, the rest is kept from the other device ---------------- */
const srv = {}; // last version known to be on Supabase
const plain = v => v && typeof v === 'object' && !Array.isArray(v);
const canon = v => Array.isArray(v) ? '[' + v.map(canon).join() + ']' : plain(v) ? '{' + Object.keys(v).filter(k => v[k] !== undefined).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join() + '}' : JSON.stringify(v ?? null);
const same = (a, b) => canon(a) === canon(b);
function merge3(base, mine, theirs) {
  const out = {};
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const b = base[k], m = mine[k], t = theirs[k];
    const v = same(m, b) ? t : plain(m) && plain(t) ? merge3(plain(b) ? b : {}, m, t) : m;
    if (v !== undefined) out[k] = v;
  }
  return out;
}
function baseFor(op) { // what this row looked like before the change
  const k = op.table + ':' + op.key, waiting = queue.find(q => q !== inflight && q.type === 'upsert' && q.table + ':' + q.key === k);
  if (waiting) return waiting.base;
  if (inflight && inflight.type === 'upsert' && inflight.table + ':' + inflight.key === k) return inflight.mine || inflight.row.data;
  return srv[k] || (op.table === 'days' ? {} : undefined);
}
async function mergeServer(op) { // returns an answer only if Supabase could not be read
  if (!op.base) return null;
  let q = sb.from(op.table).select('data'); q = op.table === 'items' ? q.eq('id', op.row.id) : q.eq('user_id', op.row.user_id); if (op.table === 'days') q = q.eq('day', op.row.day);
  const r = await q; if (r.error) return r;
  const cur = r.data?.[0]?.data; if (!cur || same(cur, op.base)) return null;
  const m = merge3(op.base, op.row.data, cur);
  if (!same(m, op.row.data)) { op.mine = op.row.data; op.row = { ...op.row, data: m }; }
  return null;
}
function enqueue(op) {
  if (op.type === 'upsert' && ['days', 'items', 'settings'].includes(op.table)) { const b = baseFor(op); if (b && JSON.stringify(b).length < 50000) op.base = structuredClone(b); }
  // collapse repeated writes to the same row
  if (op.type === 'upsert') { const k = op.table + ':' + op.key; queue = queue.filter(q => q === inflight || !(q.type === 'upsert' && q.table + ':' + q.key === k)); }
  op.t = Date.now();
  queue.push(op); saveQueue(); saveCache(); flushSoon(); scheduleReminderSync(op.table === 'days' ? 1200 : 150);
}
let flushTimer = null, flushing = null, inflight = null, retryTimer = null, retryWait = 5000;
function flushSoon(ms = 600) { clearTimeout(flushTimer); flushTimer = setTimeout(flush, ms); }
function retryLater() { clearTimeout(retryTimer); retryTimer = setTimeout(() => { if (S.online) flush(); else checkNet(); }, retryWait); retryWait = Math.min(retryWait * 2, 60000); }
const isNetErr = r => !r || r.status === 0 || /fetch|network|load failed|abort|timed? ?out|offline/i.test(r.error?.message || '');
const isAuthErr = r => r.status === 401 || ['PGRST301', 'PGRST302', 'PGRST303'].includes(r.error?.code) || /jwt/i.test(r.error?.message || '');
const isLaterErr = r => r.status >= 500 || r.status === 408 || r.status === 429;
function flush() {
  if (flushing) return flushing;
  if (!queue.length || !S.user || navigator.onLine === false) return Promise.resolve();
  flushing = (async () => {
    if (!(await ensureSb())) { setNet(false); return; }
    if (!(await hasSession())) { retryLater(); return; }
    while (queue.length) {
      const op = queue[0]; inflight = op;
      let res;
      try {
        if (op.type === 'upsert') res = await mergeServer(op) || await sb.from(op.table).upsert(op.row, op.onConflict ? { onConflict: op.onConflict } : undefined);
        else if (op.type === 'delete') { let q = sb.from(op.table).delete(); for (const [k, v] of Object.entries(op.match)) q = q.eq(k, v); res = await q; }
        else res = { error: null };
      } catch (e) { res = { error: { message: String(e?.message || e) }, status: 0 }; }
      inflight = null;
      if (res.error) {
        console.warn('sync', res.error);
        if (isNetErr(res)) { setNet(false); break; }               // no internet: keep it, try again when back
        if (isAuthErr(res) || isLaterErr(res)) { retryLater(); break; } // sign-in needs refreshing or Supabase is busy: keep it
        keepFailed(op, res.error);                                   // refused for good: set aside, not lost
      } else {
        setNet(true); recentSent.push({ op, t: Date.now() });
        if (op.type === 'upsert' && op.row.data) srv[op.table + ':' + op.key] = op.row.data; else if (op.type === 'delete') delete srv['items:' + op.match.id];
      }
      queue = queue.filter(q => q !== op);
      if (!res.error && op.mine && !queue.some(q => q.table === op.table && (q.key === op.key || q.match?.id === op.key))) { applyPending([op]); saveCache(); if (!$('#sheet-root').innerHTML) render(); }
      saveQueue();
    }
    if (!queue.length) retryWait = 5000;
    const cutoff = Date.now() - 120000; recentSent = recentSent.filter(r => r.t > cutoff);
  })().finally(() => { flushing = null; inflight = null; });
  return flushing;
}

/* ---------------- online / offline (checks Supabase itself, because iPhones often say "online" when they aren't) ---------------- */
let netTimer = null, checking = null;
function setNet(ok) {
  const was = S.online;
  S.online = ok && navigator.onLine !== false;
  clearTimeout(netTimer);
  if (!S.online) { S.wasOffline = true; netTimer = setTimeout(checkNet, 15000); }
  if (was !== S.online) { render(); if (S.online) backOnline(); }
}
function checkNet() {
  if (checking) return checking;
  if (navigator.onLine === false) { setNet(false); return Promise.resolve(false); }
  checking = withTimeout(fetch(CFG.url + '/auth/v1/health', { headers: { apikey: CFG.key }, cache: 'no-store' }).then(() => true).catch(() => false), 8000, false)
    .then(ok => { setNet(ok); return ok; }).finally(() => { checking = null; });
  return checking;
}
// coming back to Rise: get what the other device changed while this one was asleep
let refreshing = null;
function refresh() {
  if (refreshing || reviving || !S.user || Date.now() - (S.loadedAt || 0) < 30000) return refreshing || reviving || Promise.resolve();
  refreshing = loadAll().then(() => { S.loaded = true; if (!$('#sheet-root').innerHTML) render(); }).catch(e => console.warn('refresh', e)).finally(() => { refreshing = null; });
  return refreshing;
}
let reviving = null;
function backOnline() { // runs by itself when the connection returns: send saved changes, then fetch the newest data
  if (reviving || !S.user) return reviving;
  reviving = (async () => {
    if (!(await ensureSb())) return;
    try { navigator.serviceWorker?.controller?.postMessage('cache-ext'); } catch { }
    const hadQueue = queue.length;
    await flush();
    if (!S.online) return;
    try { await loadAll(); S.loaded = true; seedAzkar(); migrateDuaOrder(); } catch (e) { console.warn('refresh', e); }
    if (!$('#sheet-root').innerHTML) render();
    startRealtime(); resyncReminders();
    if (S.wasOffline) { S.wasOffline = false; toast(hadQueue ? 'Back online · your changes are saved' : 'Back online · up to date'); }
  })().finally(() => { reviving = null; });
  return reviving;
}
window.addEventListener('online', () => checkNet());
window.addEventListener('offline', () => setNet(false));

/* ---------------- data operations ---------------- */
function saveSettings() { enqueue({ type: 'upsert', table: 'settings', key: 'me', row: { user_id: S.user.id, data: structuredClone(S.settings), updated_at: new Date().toISOString() } }); }
function day(date) { return S.days[date] || {}; }
function setDay(date, fn) {
  const d = structuredClone(day(date)); fn(d); S.days[date] = d;
  enqueue({ type: 'upsert', table: 'days', key: date, onConflict: 'user_id,day', row: { user_id: S.user.id, day: date, data: d, updated_at: new Date().toISOString() } });
}
const items = kind => S.items.filter(i => i.kind === kind);
const item = id => S.items.find(i => i.id === id);
function addItem(kind, data) { const it = { id: uid(), kind, data, created_at: new Date().toISOString() }; S.items.push(it); putItem(it); return it; }
function updItem(id, patch) { const it = item(id); if (!it) return; it.data = { ...it.data, ...patch }; putItem(it); }
function putItem(it) { enqueue({ type: 'upsert', table: 'items', key: it.id, row: { id: it.id, user_id: S.user.id, kind: it.kind, data: it.data, created_at: it.created_at, updated_at: new Date().toISOString() } }); }
function delItem(id) { S.items = S.items.filter(i => i.id !== id); enqueue({ type: 'delete', table: 'items', match: { id } }); }

let loadOlderDays = async () => { };
async function loadAll() {
  if (!(await ensureSb())) throw new Error('offline');
  if (!(await hasSession())) throw new Error('sign-in not refreshed yet'); // never replace saved data with an empty answer
  const started = Date.now();
  const all = async (table, sel = '*') => { let out = [], from = 0; for (; ;) { const { data, error } = await sb.from(table).select(sel).range(from, from + 999); if (error) throw error; out = out.concat(data); if (data.length < 1000) break; from += 1000; } return out; };
  const cut = addDays(calToday(), -120); S.daysCut = cut; S.allDays = false;
  const allF = async (table, f) => { let out = [], from = 0; for (; ;) { const { data, error } = await f(sb.from(table).select('*')).range(from, from + 999); if (error) throw error; out = out.concat(data); if (data.length < 1000) break; from += 1000; } return out; };
  let st, ds, its, tms;
  try { [st, ds, its, tms] = await Promise.all([all('settings'), allF('days', q => q.gte('day', cut)), all('items'), all('prayer_times')]); }
  catch (e) { if (isNetErr({ error: e })) setNet(false); throw e; }
  setNet(true); S.loadedAt = Date.now();
  if (st[0]) srv['settings:me'] = structuredClone(st[0].data); for (const r of ds) srv['days:' + r.day] = r.data; for (const r of its) srv['items:' + r.id] = r.data;
  for (const r of recentSent) if (r.t >= started - 2000 && r.op.type === 'upsert' && r.op.row.data) srv[r.op.table + ':' + r.op.key] = r.op.row.data;
  S.settings = mergeDef(st[0]?.data);
  const days = {}; for (const [k, v] of Object.entries(S.days)) if (k < cut) days[k] = v; for (const r of ds) days[r.day] = r.data; S.days = days;
  loadOlderDays = async () => { try { const old = await allF('days', q => q.lt('day', cut)); for (const r of old) { srv['days:' + r.day] = r.data; if (!queue.some(o => o.table === 'days' && o.key === r.day)) S.days[r.day] = r.data; } S.allDays = true; saveCache(); render(); } catch (e) { console.warn('older days', e); } };
  setTimeout(() => loadOlderDays(), 1500);
  S.items = its.map(r => ({ id: r.id, kind: r.kind, data: r.data, created_at: r.created_at }));
  const times = {}; for (const r of tms) times[r.day] = { fajr: r.fajr, sunrise: r.sunrise, dhuhr: r.dhuhr, asr: r.asr, maghrib: r.maghrib, isha: r.isha }; S.times = times;
  // keep local edits that have not reached the server yet (and ones sent while this was loading)
  applyPending([...recentSent.filter(r => r.t >= started - 2000).map(r => r.op), ...queue]);
  S.items.sort((a, b) => a.created_at < b.created_at ? -1 : 1);
  if (!st.length) firstRun();
  S.ready = true; saveCache();
}
function firstRun() {
  S.settings.startDate = prayerDay();
  saveSettings();
  if (!items('language').length) addItem('language', { name: 'High Valyrian', minutes: 20, time: '20:00', icon: 'dragon', active: true });
}

/* ---------------- Hijri dates ---------------- */
const hijriFmt = new Intl.DateTimeFormat('en-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric' });
function uq(s) { const p = hijriFmt.formatToParts(new Date(parseYmd(s).getTime() + 12 * 3600e3)); const g = t => +p.find(x => x.type === t).value; return { d: g('day'), m: g('month'), y: parseInt(p.find(x => x.type === 'year').value) }; }
function hijri(s) {
  const adj = S.settings.hijriAdjust || 0;
  if (adj) return uq(addDays(s, adj)); // + moves the Islamic date forward
  const a = S.settings.hijriAnchor;
  if (a && a.off) { const u = uq(s); if (u.m === a.m && u.y === a.y) { const sh = uq(addDays(s, -a.off)); if (sh.m === a.m) return sh; } }
  return uq(s);
}
const hijriText = s => { const h = hijri(s); return `${h.d} ${HM[h.m - 1]} ${h.y}`; };
function findGregorian(hd, hm, fromDate) { for (let i = 0; i < 400; i++) { const s = addDays(fromDate, i); const h = hijri(s); if (h.m === hm && (h.d === hd || (hd === 30 && h.d === 29 && hijri(addDays(s, 1)).d === 1))) return s; } /* the 30th in a 29-day month: its last day */ return null; }

/* ---------------- prayer times ---------------- */
function timesFor(date) { const t = S.times[date]; return t ? { ...t, est: false } : { ...calcTimes(date), est: true }; }
function adhan(date, p) { return at(date, timesFor(date)[p]); }
function prayerEnd(date, p) { const n = { fajr: ['sunrise', date], dhuhr: ['asr', date], asr: ['maghrib', date], maghrib: ['isha', date], isha: ['fajr', addDays(date, 1)] }[p]; return at(n[1], timesFor(n[1])[n[0]]); }
function prayerState(now = new Date()) {
  const t = today(), y = addDays(t, -1), tm = addDays(t, 1);
  const list = [];
  for (const d of [y, t, tm]) for (const p of PR) list.push({ p, date: d, at: adhan(d, p) });
  let cur = null, next = null;
  for (let i = 0; i < list.length; i++) { if (list[i].at <= now) cur = list[i]; else { next = list[i]; break; } }
  const iq = cur ? new Date(cur.at.getTime() + (S.settings.iqamah[cur.p] || 0) * 60e3) : null;
  return { cur, next, iqamahAt: iq, inIqamah: !!(cur && iq > now) };
}
function prayerDay() { return today(); }
function hms(ms) { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; }
function hm(ms) { const m = Math.max(0, Math.ceil(ms / 60000)); const h = Math.floor(m / 60); return h ? `${h}h ${m % 60}m` : `${m} min`; }
function isEnded(date, p, now = new Date()) { return prayerEnd(date, p) <= now; }
function prayedCount(date) { const d = day(date).prayers || {}; return PR.filter(p => d[p]).length; }

function qadaCounts() {
  const c = { fajr: 0, dhuhr: 0, asr: 0, maghrib: 0, isha: 0 }, now = new Date(), t = today();
  const start = S.settings.startDate || t;
  for (let d = start; d <= t; d = addDays(d, 1)) { const pr = day(d).prayers || {}; for (const p of PR) if (!pr[p] && isEnded(d, p, now)) c[p]++; }
  for (const it of items('qada_add')) c[it.data.prayer] += +it.data.count || 0;
  for (const it of items('qada_done')) c[it.data.prayer] -= 1;
  for (const p of PR) c[p] = Math.max(0, c[p]);
  return c;
}
const qadaLog = () => [...items('qada_done'), ...items('qada_add')].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
function prayerStreak() {
  let d = prayerDay(), n = 0; if (prayedCount(d) < 5) d = addDays(d, -1);
  while (prayedCount(d) === 5) { n++; d = addDays(d, -1); }
  return n;
}
function prayerStats(from, to) {
  let done = 0, total = 0; const now = new Date(), start = S.settings.startDate || today();
  for (let d = from < start ? start : from; d <= to && d <= today(); d = addDays(d, 1)) { const pr = day(d).prayers || {}; for (const p of PR) { if (pr[p]) { done++; total++; } else if (isEnded(d, p, now)) total++; } }
  return { done, missed: total - done, pct: total ? Math.round(done / total * 100) : 0 };
}

/* ---------------- daily checklist & score ---------------- */
const langs = () => items('language').filter(l => l.data.active !== false);
const langMinutes = (id, date) => items('langlog').filter(l => l.data.langId === id && l.data.date === date).reduce((a, l) => a + (+l.data.minutes || 0), 0);
const quranLogs = () => items('quran').sort((a, b) => (a.data.date + a.created_at < b.data.date + b.created_at ? -1 : 1));
const quranToday = date => quranLogs().filter(q => q.data.date === date);
const quranMinutes = date => quranToday(date).reduce((a, q) => a + (+q.data.minutes || 0), 0);
const quranLast = () => { const rs = roundStart(); return quranLogs().filter(q => q.created_at > rs).at(-1); }; // last reading of the current round
const quranDone = date => { const l = quranToday(date); return l.length > 0 && (quranMinutes(date) >= S.settings.quranGoal || l.some(q => !q.data.minutes)); };
const isGymDay = date => S.settings.gymDays.includes(parseYmd(date).getDay());
function tasksFor(date) { const wd = parseYmd(date).getDay(); return items('task').filter(t => t.data.repeat === 'daily' || (t.data.repeat === 'weekdays' && (t.data.weekdays || []).includes(wd)) || (t.data.repeat === 'once' && t.data.date === date)); }
/* own reminders: once, every day, chosen weekdays or specific dates, one or more times a day */
const remRep = m => m.data.repeat || 'once';
const remTimes = m => [...(m.data.times || (m.data.time ? [m.data.time] : []))].sort((a, b) => toMin(a) - toMin(b));
function remOn(m, d) {
  const r = remRep(m), x = m.data;
  if (r === 'once') return x.date === d;
  if (r === 'dates') return (x.dates || []).includes(d);
  if (x.date && d < x.date) return false; if (x.until && d > x.until) return false;
  return r === 'daily' || (x.weekdays || []).includes(parseYmd(d).getDay());
}
const remDone = (m, d, tm) => !!m.data.done || !!(m.data.doneAt || {})[d + ' ' + tm];
// a one-time reminder waits until you tick it; a repeating one moves on by itself once its time has passed
const remOpen = (m, d, tm) => !remDone(m, d, tm) && ((remRep(m) === 'once' && remTimes(m).length === 1) || at(d, tm) > new Date());
function remNext(m, from) { // first date from `from` that still has an open time
  const r = remRep(m), lim = r === 'dates' ? Math.max(0, ...(m.data.dates || []).map(d => diffDays(from, d))) : r === 'once' ? Math.max(0, diffDays(from, m.data.date)) : 400;
  for (let i = 0; i <= lim; i++) { const d = addDays(from, i); if (remOn(m, d) && remTimes(m).some(tm => remOpen(m, d, tm))) return d; }
  return null;
}
const remTimeRow = v => `<div class="rtime"><input class="inp" type="time" name="rtime" value="${v}"><button type="button" class="ses-del" data-act="delRemTime" aria-label="Remove time">${I.trash}</button></div>`;
function remWhen(m) {
  const r = remRep(m), x = m.data, tt = remTimes(m).map(fmt12).join(', ');
  const rng = (x.date ? ' from ' + fmtDate(x.date) : '') + (x.until ? ' until ' + fmtDate(x.until) : '');
  if (r === 'once') return `${fmtDate(x.date)} · ${tt}`;
  if (r === 'dates') return `on ${datesText(x.dates || [])} · ${tt}`;
  if (r === 'daily') return `Every day${x.date && x.date > today() ? ' from ' + fmtDate(x.date) : ''}${x.until ? ' until ' + fmtDate(x.until) : ''} · ${tt}`;
  return `Every ${(x.weekdays || []).slice().sort().map(w => DOW[w]).join(', ')}${x.date && x.date > today() ? ' from ' + fmtDate(x.date) : ''}${x.until ? ' until ' + fmtDate(x.until) : ''} · ${tt}`;
}
function sessionsFor(date) { const wd = parseYmd(date).getDay(); return items('session').filter(s => ((s.data.weekdays || []).includes(wd) || (s.data.dates || []).includes(date)) && !(s.data.skip || []).includes(date)).sort((a, b) => toMin(a.data.start) - toMin(b.data.start)); }
const sesMode = s => s.data.mode || ((s.data.dates || []).length && !(s.data.weekdays || []).length ? 'dates' : 'week');
function datesText(ds, from) {
  const L = [...ds].filter(d => !from || d >= from).sort(), g = [];
  for (const d of L) { const dt = parseYmd(d), k = MON[dt.getMonth()]; if (g.length && g[g.length - 1][0] === k) g[g.length - 1][1].push(dt.getDate()); else g.push([k, [dt.getDate()]]); }
  return g.map(([m, n]) => n.join(', ') + ' ' + m).join(' · ');
}
const sesRepeat = (s, from) => sesMode(s) === 'dates' ? (datesText(s.data.dates || [], from) ? 'on ' + datesText(s.data.dates || [], from) : 'no dates left') : 'every ' + (s.data.weekdays || []).map(w => DOW[w]).join(', ');
function calPicker(name, sel, nMonths = 4) {
  const t = calToday(), td = parseYmd(t), examDays = new Set(items('exam').map(e => e.data.date));
  let out = '';
  for (let i = 0; i < nMonths; i++) {
    const first = new Date(td.getFullYear(), td.getMonth() + i, 1), last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    let cells = DOW.map(d => `<span class="calh">${d[0]}</span>`).join('') + '<span></span>'.repeat(first.getDay());
    for (let d = 1; d <= last; d++) { const v = ymd(new Date(first.getFullYear(), first.getMonth(), d)), past = v < t;
      cells += `<button type="button" class="pick calday ${sel.includes(v) ? 'on' : ''} ${examDays.has(v) ? 'exam' : ''}" data-pick="${name}" data-multi="1" data-v="${v}" ${past ? 'disabled' : ''}>${d}</button>`; }
    out += `<div class="calmo" data-m="${i}" ${i ? 'hidden' : ''}><div class="calhd"><button type="button" class="calnav" data-cal="-1" ${i ? '' : 'disabled'} aria-label="Previous month">‹</button><b>${MONL[first.getMonth()]} ${first.getFullYear()}</b><button type="button" class="calnav" data-cal="1" ${i < nMonths - 1 ? '' : 'disabled'} aria-label="Next month">›</button></div><div class="calgrid">${cells}</div></div>`;
  }
  return `<div class="cal-pick">${out}<p class="small muted" style="margin:6px 2px 0">Tap every date you will study this subject. Dates with a dot have an exam.</p></div>`;
}
const checkGroup = k => k.startsWith('ses') ? 'ses' : k;
function checkGroups() { // everything that can be shown or hidden on the Today checklist
  const G = [['prayers', 'mosque', 'c2', 'Prayers'], ['gym', 'dumbbell', 'c1', 'Gym (on gym days)'], ['quran', 'book', 'c3', 'Quran']];
  for (const l of langs()) G.push(['lang' + l.id, 'lang', 'c5', l.data.name]);
  if (items('session').length) G.push(['ses', 'cap', 'c2', 'Study sessions']);
  if (items('zikr').length) G.push(['azs', 'beads', 'c3', 'Morning azkar'], ['azm', 'beads', 'c2', 'Evening azkar']);
  G.push(['cardio', 'walk', 'c5', 'Cardio'], ['sleep', 'moon', 'c2', 'Sleep'], ['water', 'drop', 'c4', 'Water']);
  for (const t of items('task')) G.push(['task' + t.id, 'tasks', 'c1', t.data.title]);
  return G;
}
function checklist(date) {
  const d = day(date), L = [];
  const pdte = date === today() ? prayerDay() : date, pc = prayedCount(pdte);
  L.push({ key: 'prayers', icon: 'mosque', c: 'c2', title: 'Prayers', sub: `${pc} of 5 prayed${pdte !== date ? ' · ' + DOWL[parseYmd(pdte).getDay()] + ' until Fajr' : ''}`, done: pc === 5, act: 'go', arg: 'prayers' });
  if (isGymDay(date)) { const g = d.gym || {}; L.push({ key: 'gym', icon: 'dumbbell', c: 'c1', title: 'Gym', sub: g.status === 'went' ? (g.trained?.length ? g.trained.join(', ') : 'Went') : g.status === 'skipped' ? "Didn't go" : fmt12(S.settings.gymTimes[parseYmd(date).getDay()]), done: g.status === 'went', act: 'sheetGym', arg: date }); }
  const qm = quranMinutes(date), last = quranLast();
  L.push({ key: 'quran', icon: 'book', c: 'c3', title: `Quran · ${S.settings.quranGoal} min`, sub: quranToday(date).length ? `${qm} min today` : last ? `Continue from page ${last.data.page} · ${SURAH[last.data.surah]}` : 'Start reading', done: quranDone(date), act: 'sheetQuran', arg: date });
  for (const l of langs()) { const m = langMinutes(l.id, date); L.push({ key: 'lang' + l.id, dragon: l.data.icon === 'dragon', icon: 'lang', c: 'c5', title: `${l.data.name} · ${l.data.minutes} min`, sub: m ? `${m} min today` : `Streak ${langStreak(l)} days`, done: m >= l.data.minutes, act: 'sheetLangLog', arg: l.id }); }
  for (const s of sessionsFor(date)) L.push({ key: 'ses' + s.id, icon: 'cap', c: 'c2', title: s.data.subject, sub: `Study · ${fmt12(s.data.start)}${s.data.end ? '–' + fmt12(s.data.end) : ''}`, done: !!(d.sessions || {})[s.id], act: 'toggleSession', arg: s.id + '|' + date, tick: true });
  const cm = (d.cardio || []).reduce((a, c) => a + (+c.min || 0), 0);
  if (items('zikr').length) { const ad = day(date).azkar || {}; const isNow = date !== today() || new Date() >= adhan(date, 'maghrib');
    L.push({ key: 'azs', icon: 'beads', c: 'c3', title: 'Morning azkar', sub: ad.sabahDone ? 'Done' : 'After Fajr · ' + zikrProgress(date, 'sabah'), done: !!ad.sabahDone, act: 'goAzkar', arg: 'sabah' });
    L.push({ key: 'azm', icon: 'beads', c: 'c2', title: 'Evening azkar', sub: ad.masaDone ? 'Done' : (isNow ? 'After Maghrib · ' + zikrProgress(date, 'masa') : 'After Maghrib'), done: !!ad.masaDone, act: 'goAzkar', arg: 'masa' }); }
  L.push({ key: 'cardio', icon: 'walk', c: 'c5', title: 'Cardio', sub: cm ? `${cm} min` : 'Walk or bike', done: cm > 0, act: 'sheetCardio', arg: date });
  L.push({ key: 'sleep', icon: 'moon', c: 'c2', title: 'Sleep', sub: d.sleep != null ? `${d.sleep} hours` : 'How long did you sleep?', done: d.sleep != null, act: 'sheetSleep', arg: date });
  L.push({ key: 'water', icon: 'drop', c: 'c4', title: 'Water', sub: `${round(d.water || 0)} of ${S.settings.waterGoal} L`, done: (d.water || 0) >= S.settings.waterGoal, act: 'sheetWater', arg: date });
  for (const t of tasksFor(date)) L.push({ key: 'task' + t.id, icon: 'tasks', c: 'c1', title: t.data.title, sub: t.data.repeat === 'once' ? 'Today' : t.data.repeat === 'daily' ? 'Every day' : (t.data.weekdays || []).map(w => DOW[w]).join(', '), done: !!(d.tasks || {})[t.id], act: 'toggleTask', arg: t.id + '|' + date, tick: true });
  const hid = S.settings.hideCheck || [];
  return hid.length ? L.filter(x => !hid.includes(checkGroup(x.key))) : L;
}
function dailyScore(date) {
  const d = day(date); let got = 0, max = 0;
  got += prayedCount(date === today() ? prayerDay() : date) * 8; max += 40;
  max += 15; if (quranDone(date)) got += 15; else got += Math.min(15, quranMinutes(date) / S.settings.quranGoal * 15);
  if (isGymDay(date)) { max += 15; if ((d.gym || {}).status === 'went') got += 15; }
  const ls = langs(); if (ls.length) { max += 10; got += ls.reduce((a, l) => a + Math.min(1, langMinutes(l.id, date) / l.data.minutes), 0) / ls.length * 10; }
  max += 10; if (d.sleep != null) got += Math.min(1, d.sleep / 7) * 10;
  max += 10; got += Math.min(1, (d.water || 0) / S.settings.waterGoal) * 10;
  return Math.round(got / max * 100);
}
function langStreak(l) { let d = today(), n = 0; if (langMinutes(l.id, d) < l.data.minutes) d = addDays(d, -1); while (langMinutes(l.id, d) >= l.data.minutes) { n++; d = addDays(d, -1); } return n; }
function gymStreak() { let d = today(), n = 0, guard = 0; if (!((day(d).gym || {}).status === 'went')) d = addDays(d, -1); while (guard++ < 400) { if (!isGymDay(d)) { d = addDays(d, -1); continue; } if ((day(d).gym || {}).status === 'went') { n++; d = addDays(d, -1); } else break; } return n; }

/* ---------------- countdown items ---------------- */
function nextYearly(month, dayN) { const t = parseYmd(today()); let d = new Date(t.getFullYear(), month - 1, dayN); if (d < t) d = new Date(t.getFullYear() + 1, month - 1, dayN); return ymd(d); }
function zakatDates() { const z = items('zakat')[0]; if (!z) return null; const first = findGregorian(z.data.hd, z.data.hm, today()); const second = first ? findGregorian(z.data.hd, z.data.hm, addDays(first, 300)) : null; return { z, first, second }; }
function countdowns() {
  const t = today(), L = [];
  for (const e of items('exam')) if (e.data.date >= t) L.push({ days: diffDays(t, e.data.date), icon: 'cap', cls: 'g', title: `${e.data.subject} ${e.data.type}`, sub: `${e.data.chapters ? e.data.chapters + ' · ' : ''}${fmtDate(e.data.date)}`, act: 'go', arg: 'study' });
  for (const a of items('assignment')) if (!a.data.submitted && a.data.due >= t) L.push({ days: diffDays(t, a.data.due), icon: 'doc', cls: 's', title: a.data.title, sub: `${a.data.subject ? a.data.subject + ' · ' : ''}Due ${fmtDate(a.data.due)}`, act: 'go', arg: 'study' });
  for (const p of relPeople()) if (p.data.bday?.d && p.data.status !== 'Ended') { const n = nextYearly(p.data.bday.m, p.data.bday.d); L.push({ days: diffDays(t, n), icon: 'gift', cls: 'b', title: S.settings.relPin ? 'Birthday' : `${p.data.name}'s birthday`, sub: fmtDate(n), act: 'go', arg: 'rel' }); }
  for (const e of items('event')) { const n = nextYearly(e.data.month, e.data.day); L.push({ days: diffDays(t, n), icon: 'gift', cls: 'b', title: e.data.title, sub: fmtDate(n), act: 'go', arg: 'dates' }); }
  const z = zakatDates(); if (z?.first) L.push({ days: diffDays(t, z.first), icon: 'crescent', cls: 'b', title: 'Zakat date', sub: `${z.z.data.hd} ${HM[z.z.data.hm - 1]} · ${fmtDate(z.first)}`, act: 'go', arg: 'zakat' });
  return L.sort((a, b) => a.days - b.days);
}

/* ================= RENDERING ================= */
function applyTheme() {
  const m = S.settings.theme; let night;
  if (m === 'dark') night = true; else if (m === 'light') night = false;
  else { const t = today(), tt = timesFor(t), now = new Date(); night = now < at(t, tt.sunrise) || now >= at(t, tt.maghrib); }
  document.body.classList.toggle('night', night);
  const meta = document.querySelector('meta[name=theme-color]'); if (meta) meta.content = night ? '#0F1030' : '#FBF6EE';
}
const NAV = [['today', 'home', 'Today'], ['faith', 'crescent', 'Faith'], ['study', 'cap', 'Study'], ['rel', 'heart', 'People'], ['fitness', 'dumbbell', 'Fitness'], ['more', 'more', 'More']];
const TAB_OF = { lang: 'study', prayers: 'faith', azkar: 'faith',  search: 'more', reports: 'more', notifs: 'today', person: 'rel', azkarEdit: 'faith', duaEdit: 'faith', reminders: 'more', quran: 'faith', summary: 'more', dates: 'more', zakat: 'faith', fasts: 'faith', nazr: 'faith', notes: 'more', movies: 'more', tasks: 'today', settings: 'more', importTimes: 'more', langs: 'study' };
const MAIN = ['today', 'faith', 'study', 'rel', 'fitness', 'more'];
function nav() { const cur = TAB_OF[S.view] || S.view; return `${MAIN.includes(S.view) && !(S.view === 'rel' && relLocked()) ? '<button class="fab" data-act="quickAdd" aria-label="Quick add">+</button>' : ''}<nav class="nav">${NAV.map(([v, ic, l]) => `<button data-act="go" data-arg="${v}" class="${cur === v ? 'on' : ''}">${I[ic]}${l}</button>`).join('')}</nav>`; }
function pageTop(title, backTo) { return `<div class="ph-top">${backTo ? `<button class="back" data-act="go" data-arg="${backTo}" aria-label="Back">${I.back}</button>` : ''}<h1>${esc(title)}</h1></div>`; }
function ck(done) { return `<span class="ck ${done ? 'on' : ''}">${I.check}</span>`; }
function icon(name, c) { return `<span class="ic ${c}">${I[name]}</span>`; }

// when a new day starts (Fajr), a Prayers page that was showing "today" moves on to the new day; a past day you opened stays
function rollDay() { const t = today(); if (S.day && S.day !== t && S.prayerDate === S.day) S.prayerDate = t; S.day = t; }
function render() {
  if (!S.user) return;
  rollDay();
  applyTheme();
  const v = VIEWS[S.view] || VIEWS.today;
  const html = (S.online ? '' : `<div class="offline">Offline · ${queue.length ? plural(queue.length, 'change') + ' saved on this phone' : 'showing your saved data'}</div>`) + v() + nav();
  const viewChanged = S._lastView !== S.view; S._lastView = S.view;
  const app = $('#app'), next = document.createElement('div'); next.id = 'app'; next.innerHTML = html;
  if (!app.firstElementChild || app.querySelector('.boot') || app.querySelector('.auth')) app.innerHTML = html;
  else morphdom(app, next, {
    onBeforeElUpdated(from, to) {
      if (from === document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(from.tagName)) return false;
      if (from.id && ['pc-cd', 'disc-cd', 'arc-dot', 'arc-prog'].includes(from.id) && from.id === to.id) return false;
      if (from.classList?.contains('nav') || from.classList?.contains('fab')) to.classList.toggle('hide', !viewChanged && from.classList.contains('hide'));
      if (from.isEqualNode(to)) return false;
      return true;
    }
  });
  if (['today', 'prayers', 'faith'].includes(S.view)) tick();
  hydrateShots();
}

/* ---------- Today ---------- */
function vToday() {
  const t = today(), d = parseYmd(t), dd = day(t);
  const L = checklist(t), done = L.filter(x => x.done).length, share = L.length ? done / L.length * 100 : 0;
  const pdT = prayerDay(), pc = prayedCount(pdT), qc = qadaCounts(), qadaTotal = PR.reduce((a, p) => a + qc[p], 0);
  const last = quranLogs().at(-1), page = currentPage();
  const water = round(dd.water || 0), wg = S.settings.waterGoal;
  const score = dailyScore(t), ps = prayerState();
  const gymT = isGymDay(t) ? `Gym at ${fmt12(S.settings.gymTimes[d.getDay()])} today` : 'Rest day from the gym';
  const cds = countdowns();
  return `<div class="page">
  <div class="hero"><div class="top"><div class="logo">RISE</div><button class="circ" data-act="go" data-arg="notifs" aria-label="Notifications">${I.bell.replace('<svg', '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.8"')}${hasDueToday() ? '<span class="badge"></span>' : ''}</button></div>
  <div class="greet"><span class="chip">${DOW[d.getDay()]}, ${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} · ${esc(hijriText(t))}</span><h1>Rise today,<br><span>${esc(S.settings.name)}</span></h1></div></div>
  <div class="wrap">
   <button class="prayer" data-act="go" data-arg="prayers"><small id="pc-label">${ps.inIqamah ? 'Iqamah in' : 'Next prayer'}</small><div class="n" id="pc-name">${ps.inIqamah ? PN[ps.cur.p] + ' · Adhan ' + fmt12(timesFor(ps.cur.date)[ps.cur.p]) : PN[ps.next.p] + ' · ' + fmt12(timesFor(ps.next.date)[ps.next.p])}</div><div class="cd" id="pc-cd">--:--:--</div>
    <div class="pills">${PR.map(p => { const nxt = (ps.inIqamah ? ps.cur.p : ps.next.p) === p; const dn = (day(pdT).prayers || {})[p]; return `<span class="${nxt ? 'on' : dn ? 'done' : ''}">${PN[p]}</span>`; }).join('')}</div></button>
   <div class="grid">
    <div class="card">${icon('tasks', 'c1')}<div class="pct">${Math.round(share)}%</div><div class="lbl">Today's tasks</div><div class="big">${done} <span>/${L.length}</span></div><div class="bar"><i style="width:${share}%;background:#4E7A4F"></i></div></div>
    <button class="card" data-act="go" data-arg="prayers">${icon('mosque', 'c2')}<div class="pct v">${pc * 20}%</div><div class="lbl">Prayers</div><div class="big">${pc} <span>/5</span></div><div class="bar"><i style="width:${pc * 20}%;background:#7B4FE0"></i></div></button>
    <button class="card" data-act="go" data-arg="quran">${icon('book', 'c3')}<div class="pct">${Math.round(page / 604 * 100)}%</div><div class="lbl">Quran pages</div><div class="big">${page} <span>/604</span></div><div class="bar"><i style="width:${page / 604 * 100}%;background:#F0A43A"></i></div></button>
    <button class="card" data-act="sheetWater" data-arg="${t}">${icon('drop', 'c4')}<div class="pct b">${Math.min(100, Math.round(water / wg * 100))}%</div><div class="lbl">Water today</div><div class="big">${water} <span>L</span></div><div class="bar"><i style="width:${Math.min(100, water / wg * 100)}%;background:#3B82E8"></i></div></button>
   </div>
   <button class="score" data-act="go" data-arg="summary">${ring(score)}<div><h3>Daily score</h3><p>${prayerStreak()}-day prayer streak · ${qadaTotal} qada left<br>${gymT}</p></div></button>
   <div class="panel"><div class="panel-h"><h2>Today's checklist</h2><span><button class="link" data-act="sheetReminder" style="margin-right:14px">+ Reminder</button><button class="link" data-act="go" data-arg="tasks">Edit</button></span></div>
    ${L.map(x => `<button class="it" data-act="${x.act}" data-arg="${esc(x.arg)}">${x.dragon ? '<span class="dr"></span>' : icon(x.icon, x.c)}<span class="t"><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></span>${ck(x.done)}</button>`).join('') || '<div class="empty">Everything is hidden. Tap Edit to choose what to show.</div>'}
   </div>
   <div class="sec"><h2>Countdowns</h2><button class="link" data-act="go" data-arg="study">See all</button></div>
   ${cds.length ? `<div class="cds">${cds.map(c => `<button class="cdc ${c.cls}" data-act="${c.act}" data-arg="${c.arg}"><div class="d">${I[c.icon]}${c.days}<small>${c.days === 1 ? 'day' : 'days'}</small></div><b>${esc(c.title)}</b><span>${esc(c.sub)}</span></button>`).join('')}</div>` : `<div class="list"><div class="empty">Add exams, assignments, important dates or your zakat date to see countdowns here.</div></div>`}
   <div class="panel"><div class="panel-h"><h2>Notes for today</h2></div><textarea class="note-box" data-on="dayNote" data-arg="${t}" placeholder="Anything about today…">${esc(dd.note || '')}</textarea></div>
  </div></div>`;
}
function ring(score, size = 82) {
  const r = 34, c = 2 * Math.PI * r;
  return `<svg width="${size}" height="${size}" viewBox="0 0 82 82"><defs><linearGradient id="sg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#C99A45"/><stop offset="1" stop-color="#1F4D3A"/></linearGradient></defs><circle cx="41" cy="41" r="${r}" fill="none" stroke="rgba(120,100,80,.15)" stroke-width="8"/><circle cx="41" cy="41" r="${r}" fill="none" stroke="url(#sg)" stroke-width="8" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c * (1 - score / 100)}" transform="rotate(-90 41 41)"/><text x="41" y="48" text-anchor="middle" font-size="22" font-weight="600" font-family="Inter,sans-serif" fill="currentColor">${score}</text></svg>`;
}

/* ---------- live countdown ---------- */
let tickTimer = null, lastState = '';
function tick() {
  clearInterval(tickTimer);
  const run = () => {
    const ps = prayerState(), now = new Date();
    const key = (ps.inIqamah ? 'i' + ps.cur.p : 'n' + ps.next.p) + today();
    if (lastState && key !== lastState) { lastState = key; render(); return; }
    lastState = key;
    const target = ps.inIqamah ? ps.iqamahAt : ps.next.at;
    const ms = target - now;
    const el = $('#pc-cd'); if (el) el.textContent = hms(ms);
    const d = $('#disc-cd'); if (d) d.textContent = hms(ms);
    const arc = $('#arc-dot');
    if (arc) {
      const from = ps.inIqamah ? ps.cur.at : (ps.cur ? (ps.cur.at) : new Date(ps.next.at - 6 * 3600e3)), to = target;
      // like Awqaf: the dot sits at the share of time remaining and slides left toward the start as the time gets closer
      let f = (to - now) / (to - from); f = Math.max(0, Math.min(1, f));
      const ang = (-210 + f * 240) * Math.PI / 180, R = 132, cx = 150, cy = 150;
      arc.setAttribute('cx', cx + R * Math.cos(ang)); arc.setAttribute('cy', cy + R * Math.sin(ang));
      const pr = $('#arc-prog'); if (pr) { const L = +pr.dataset.len; pr.setAttribute('stroke-dasharray', `0 ${L * f} ${L * (1 - f)} ${L}`); }
    }
  };
  run(); tickTimer = setInterval(run, 1000);
}

/* ---------- Prayers (Awqaf style) ---------- */
function vPrayers() {
  const ps = prayerState(), date = S.prayerDate, tt = timesFor(date), hd = hijri(date), d = parseYmd(date);
  const nextP = date === today() ? (ps.inIqamah ? ps.cur.p : (ps.next.date === date ? ps.next.p : null)) : null;
  const dp = day(date).prayers || {}, now = new Date();
  const qc = qadaCounts(), qt = PR.reduce((a, p) => a + qc[p], 0);
  const R = 132, len = (240 / 360) * 2 * Math.PI * R;
  const arcPath = (() => { const a1 = -210 * Math.PI / 180, a2 = 30 * Math.PI / 180; return `M ${150 + R * Math.cos(a1)} ${150 + R * Math.sin(a1)} A ${R} ${R} 0 1 1 ${150 + R * Math.cos(a2)} ${150 + R * Math.sin(a2)}`; })();
  const order = ['fajr', 'asr', 'sunrise', 'maghrib', 'dhuhr', 'isha'];
  const icons = { fajr: 'fajr', sunrise: 'sunrise', dhuhr: 'dhuhr', asr: 'asr', maghrib: 'maghrib', isha: 'isha' };
  return `<div class="pscreen"><div class="page" style="padding-bottom:0">${pageTop('Prayers', 'faith')}
  <div class="arcwrap"><svg viewBox="0 0 300 300"><path d="${arcPath}" fill="none" stroke="rgba(255,255,255,.4)" stroke-width="10" stroke-linecap="round"/><path id="arc-prog" data-len="${len}" d="${arcPath}" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-dasharray="0 ${len}"/><circle id="arc-dot" cx="0" cy="0" r="11" fill="#fff" style="filter:drop-shadow(0 0 8px rgba(255,255,255,.9))"/></svg>
   <div class="disc"><div class="s1">${ps.inIqamah ? 'Iqamah' : 'Next salah'}</div><div class="s2">${PN[ps.inIqamah ? ps.cur.p : ps.next.p]}</div><div class="s3">${fmt12(ps.inIqamah ? new Date(ps.iqamahAt).toTimeString().slice(0, 5) : timesFor(ps.next.date)[ps.next.p])}</div><div class="s4">${ps.inIqamah ? 'Time until iqamah' : 'Time until Adhan'}</div><div class="s5" id="disc-cd">--:--:--</div></div></div>
  <div class="wrap">
   <div class="glass loc">${I.pin}<b style="flex:1;font-weight:500">Sharjah · ${tt.est ? 'estimated times' : 'Awqaf times'}</b>${tt.est ? '<button class="btn sm" data-act="go" data-arg="importTimes">Import</button>' : ''}</div>
   <div class="glass"><div class="dnav"><button data-act="pDay" data-arg="-1" aria-label="Previous day">‹</button><div><b>${DOWL[d.getDay()]}${date === today() ? ' · Today' : date === prayerDay() ? ' · until Fajr' : ''}</b><span>${d.getDate()} ${MON[d.getMonth()]} ${d.getFullYear()} | ${hd.d} ${HM[hd.m - 1]} ${hd.y}</span></div><button data-act="pDay" data-arg="1" aria-label="Next day">›</button></div>
    <div class="ptimes mt">${order.map(p => `<div class="pt ${p === nextP ? 'next' : ''}">${I[icons[p]]}<b>${PN[p]}</b><span>${fmt12(tt[p])}</span></div>`).join('')}</div></div>
   <div class="glass"><h3>${date === today() ? "Today's prayers" : date === prayerDay() ? DOWL[parseYmd(date).getDay()] + "'s prayers · Isha until Fajr" : 'Prayers on ' + fmtDate(date)} · ${prayedCount(date)} of 5</h3>
    <div class="ptick">${PR.map(p => { const on = dp[p], miss = !on && isEnded(date, p, now) && date >= (S.settings.startDate || today()); return `<button class="${on ? 'on' : miss ? 'miss' : ''}" data-act="togglePrayer" data-arg="${p}"><span class="bx">${I.check}</span>${PN[p]}</button>`; }).join('')}</div>
    <p class="small" style="color:#5a5070;margin-top:8px">Tap to tick. Use the arrows above to correct any past day.</p></div>
   <div class="glass"><div class="hstack" style="justify-content:space-between"><h3 style="margin:0">Qada to make up · ${qt}</h3><button class="btn sm" data-act="sheetQadaAdd">Add older</button></div>
    <div class="mt">${PR.map(p => `<div class="qrow"><b>${PN[p]}</b><span class="n">${qc[p]}</span><button class="btn sm ${qc[p] ? '' : 'sec2'}" data-act="qadaDone" data-arg="${p}" ${qc[p] ? '' : 'disabled style="opacity:.5"'}>Prayed qada</button></div>`).join('')}</div>${qadaLog().length ? '<button class="link mt" style="color:#7a5a20" data-act="sheetQadaLog">See and correct qada entries</button>' : ''}</div>
   ${historyCard()}
   ${calendarCard()}
  </div></div></div>`;
}
function historyCard() {
  const t = today(), tab = S.histTab, d = parseYmd(t);
  const ranges = { week: [addDays(t, -6), t], month: [ymd(new Date(d.getFullYear(), d.getMonth(), 1)), t], year: [`${d.getFullYear()}-01-01`, t], all: [S.settings.startDate || t, t] };
  const s = prayerStats(...ranges[tab]);
  const per = PR.map(p => { let done = 0, tot = 0; const now = new Date(), start = S.settings.startDate || t; for (let x = ranges[tab][0] < start ? start : ranges[tab][0]; x <= t; x = addDays(x, 1)) { if ((day(x).prayers || {})[p]) { done++; tot++; } else if (isEnded(x, p, now)) tot++; } return { p, pct: tot ? Math.round(done / tot * 100) : null }; });
  return `<div class="glass"><h3>History</h3><div class="tabs">${['week', 'month', 'year', 'all'].map(k => `<button class="${tab === k ? 'on' : ''}" data-act="histTab" data-arg="${k}">${k === 'all' ? 'All time' : k[0].toUpperCase() + k.slice(1)}</button>`).join('')}</div>
  <div class="stat"><div><b>${s.pct}%</b><span>prayed</span></div><div><b>${s.done}</b><span>on record</span></div><div><b>${s.missed}</b><span>missed</span></div><div><b>${prayerStreak()}</b><span>day streak</span></div></div>
  <div class="mt">${per.map(x => `<div class="prog"><span style="width:62px;font-size:13px">${PN[x.p]}</span><div class="bar"><i style="width:${x.pct || 0}%;background:#7B4FE0"></i></div><span style="width:38px;text-align:right;font-size:13px">${x.pct == null ? '–' : x.pct + '%'}</span></div>`).join('')}</div></div>`;
}
function calendarCard() {
  const t = parseYmd(today()); const cm = S.calMonth || [t.getFullYear(), t.getMonth()];
  const first = new Date(cm[0], cm[1], 1), dim = new Date(cm[0], cm[1] + 1, 0).getDate(), start = S.settings.startDate || today();
  let cells = ''; for (let i = 0; i < first.getDay(); i++) cells += '<div></div>';
  for (let i = 1; i <= dim; i++) { const s = ymd(new Date(cm[0], cm[1], i)); const pc0 = prayedCount(s); const c = s > today() || s < start || (s === today() && !pc0) ? 'lvx' : 'lv' + pc0; cells += `<button class="c ${c}" data-act="pGoDate" data-arg="${s}">${i}</button>`; }
  return `<div class="glass"><div class="dnav"><button data-act="calMove" data-arg="-1">‹</button><b>${MONL[cm[1]]} ${cm[0]}</b><button data-act="calMove" data-arg="1">›</button></div>
  <div class="cal mt">${DOW.map(x => `<div class="h">${x[0]}</div>`).join('')}${cells}</div>
  <p class="small" style="color:#5a5070;margin-top:8px">Green = all 5 prayed, red = none. Tap a day to see or correct it.</p></div>`;
}

/* ---------- Study ---------- */
function vStudy() {
  const t = today();
  const exams = items('exam').sort((a, b) => a.data.date < b.data.date ? -1 : 1), up = exams.filter(e => e.data.date >= t), past = exams.filter(e => e.data.date < t);
  const asg = items('assignment').sort((a, b) => a.data.due < b.data.due ? -1 : 1), aOpen = asg.filter(a => !a.data.submitted && a.data.due >= t), aOther = asg.filter(a => a.data.submitted || a.data.due < t);
  const ses = items('session'), lastDate = ses.flatMap(x => x.data.dates || []).filter(d => d >= t).sort().pop(), schedN = Math.min(60, Math.max(7, lastDate ? diffDays(t, lastDate) + 1 : 7));
  const tagFor = n => n <= 3 ? 'red' : n <= 7 ? '' : 'green';
  return `<div class="page">${pageTop('Study')}<div class="wrap">
  <div class="h2">Exams</div><div class="list">${up.length ? up.map(e => { const n = diffDays(t, e.data.date); return `<button class="row" data-act="sheetExam" data-arg="${e.id}">${icon('cap', 'c5')}<span class="t"><b>${esc(e.data.subject)} · ${esc(e.data.type)}</b><span>${fmtDate(e.data.date)}${e.data.time ? ' · ' + fmt12(e.data.time) : ''}${e.data.chapters ? ' · ' + esc(e.data.chapters) : ''}</span></span><span class="tag ${tagFor(n)}">${countdownText(n)}</span></button>`; }).join('') : '<div class="empty">No upcoming exams</div>'}</div>
  ${past.length ? `<button class="link mt" style="margin-left:6px" data-act="togglePast" data-arg="exam">${S.showPast.exam ? 'Hide' : 'Show'} past exams (${past.length})</button>${S.showPast.exam ? `<div class="list">${past.reverse().map(e => `<button class="row" data-act="sheetExam" data-arg="${e.id}"><span class="t"><b>${esc(e.data.subject)} · ${esc(e.data.type)}</b><span>${fmtDateY(e.data.date)}</span></span></button>`).join('')}</div>` : ''}` : ''}
  <button class="btn sec2 add" data-act="sheetExam">${I.plus.replace('<svg', '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"')} Add exam</button>
  <button class="link mt" style="margin-left:6px" data-act="sheetExamImport">Import several exams at once</button>

  <div class="h2">Assignments</div><div class="list">${aOpen.length ? aOpen.map(a => { const n = diffDays(t, a.data.due); return `<div class="row"><button class="ck" data-act="submitAsg" data-arg="${a.id}">${I.check}</button><button class="t" style="text-align:left" data-act="sheetAsg" data-arg="${a.id}"><b>${esc(a.data.title)}</b><span>${a.data.subject ? esc(a.data.subject) + ' · ' : ''}Due ${fmtDate(a.data.due)}${a.data.time ? ' · ' + fmt12(a.data.time) : ''}</span></button><span class="tag ${tagFor(n)}">${countdownText(n)}</span></div>`; }).join('') : '<div class="empty">No open assignments</div>'}</div>
  ${aOther.length ? `<button class="link mt" style="margin-left:6px" data-act="togglePast" data-arg="asg">${S.showPast.asg ? 'Hide' : 'Show'} submitted and past (${aOther.length})</button>${S.showPast.asg ? `<div class="list">${aOther.reverse().map(a => `<div class="row"><button class="ck ${a.data.submitted ? 'on' : ''}" data-act="submitAsg" data-arg="${a.id}">${I.check}</button><button class="t" style="text-align:left" data-act="sheetAsg" data-arg="${a.id}"><b>${esc(a.data.title)}</b><span>${a.data.submitted ? 'Submitted' : 'Not submitted'} · ${fmtDateY(a.data.due)}</span></button></div>`).join('')}</div>` : ''}` : ''}
  <button class="btn sec2 add" data-act="sheetAsg">${I.plus.replace('<svg', '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"')} Add assignment</button>

  <div class="h2">Study schedule${schedN > 7 ? '' : ' · next 7 days'}</div><div class="list">${[...Array(schedN).keys()].map(k => { const d = addDays(t, k), dt = parseYmd(d), L = sessionsFor(d); return L.length ? `<div class="row" style="align-items:flex-start"><span style="width:62px;padding-top:2px"><b style="color:var(--gold)">${k === 0 ? 'Today' : k === 1 ? 'Tmrw' : DOW[dt.getDay()]}</b><span class="small muted" style="display:block">${dt.getDate()} ${MON[dt.getMonth()]}</span></span><div class="t" style="flex:1;min-width:0">${L.map(s => { const dn = !!(day(d).sessions || {})[s.id]; return `<div style="display:flex;align-items:center;padding:3px 0;gap:10px"><button class="t" style="text-align:left" data-act="sheetSession" data-arg="${s.id}"><b style="${dn ? 'text-decoration:line-through;opacity:.6' : ''}">${esc(s.data.subject)}</b><span>${fmt12(s.data.start)}${s.data.end ? '–' + fmt12(s.data.end) : ''} · ${sesRepeat(s, t)}</span></button><button class="ses-del" data-act="askDelSession" data-arg="${s.id}|${d}" aria-label="Delete">${I.trash}</button></div>`; }).join('')}</div></div>` : ''; }).join('') || '<div class="empty">Plan which subject to study on which days</div>'}</div>
  <button class="btn sec2 add" data-act="sheetSession">${I.plus.replace('<svg', '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"')} Add study session</button>

  <div class="h2">Languages</div><div class="list">${items('language').length ? items('language').map(l => { const wk = [0, 1, 2, 3, 4, 5, 6].reduce((a, i) => a + langMinutes(l.id, addDays(t, -i)), 0); return `<button class="row" data-act="openLang" data-arg="${l.id}">${l.data.icon === 'dragon' ? '<span class="dr"></span>' : icon('lang', 'c5')}<span class="t"><b>${esc(l.data.name)}${l.data.active === false ? ' · paused' : ''}</b><span>${l.data.minutes} min a day · reminder ${fmt12(l.data.time)} · ${wk} min this week</span></span><span class="tag">${langStreak(l)}-day streak</span>${I.chev}</button>`; }).join('') : '<div class="empty">No languages yet</div>'}</div>
  <div class="two"><button class="btn sec2 add" data-act="sheetLang">Add language</button>${items('language').length ? '<button class="btn sec2 add" data-act="go" data-arg="langs">Edit languages</button>' : ''}</div>
  </div></div>`;
}
function vLang() {
  const l = item(S.langId); if (!l) { S.view = 'study'; return vStudy(); }
  const t = today(), m = langMinutes(l.id, t), q = (S.phq || '').trim().toLowerCase();
  const all = items('phrase').filter(x => x.data.langId === l.id).sort((a, b) => (b.created_at || '') > (a.created_at || '') ? 1 : -1);
  const L = q ? all.filter(x => [x.data.text, x.data.meaning, x.data.note].some(v => (v || '').toLowerCase().includes(q))) : all;
  const pct = Math.min(100, Math.round(m / (l.data.minutes || 1) * 100));
  return `<div class="page">${pageTop(l.data.name, 'study')}<div class="wrap">
  <div class="list" style="padding:16px"><div class="hstack" style="gap:14px;align-items:center">${l.data.icon === 'dragon' ? '<span class="dr"></span>' : icon('lang', 'c5')}<div style="flex:1;min-width:0"><b>${m} of ${l.data.minutes} min today</b><div class="small muted">${langStreak(l)}-day streak · reminder ${fmt12(l.data.time)}</div><div class="bar mt" style="height:6px;border-radius:4px;background:var(--line);overflow:hidden"><i style="display:block;height:100%;width:${pct}%;background:var(--gold)"></i></div></div></div>
  <div class="two mt"><button class="btn" data-act="sheetLangLog" data-arg="${l.id}">Log study</button><button class="btn sec2" data-act="sheetLang" data-arg="${l.id}">Settings</button></div></div>
  <div class="h2">Phrases · ${all.length}</div>
  ${all.length > 4 ? `<input class="inp" type="search" placeholder="Search phrases" value="${esc(S.phq || '')}" data-on="phq" style="margin-bottom:10px">` : ''}
  <div class="list">${L.length ? L.map(x => `<div class="row ph-row"><button class="t" style="text-align:left;flex:1;min-width:0" data-act="sheetPhrase" data-arg="${x.id}"><b class="ph-text" dir="auto">${esc(x.data.text)}</b>${x.data.meaning ? `<span>${esc(x.data.meaning)}</span>` : ''}${x.data.note ? `<span class="small muted">${esc(x.data.note)}</span>` : ''}</button>${x.data.audio ? `<button class="ph-play" id="pp-${x.id}" data-act="playPhrase" data-arg="${x.id}" aria-label="Play">${PLAY}</button>` : ''}</div>`).join('') : `<div class="empty">${q ? 'No phrase matches' : 'Save phrases you want to remember, with a voice note for the pronunciation'}</div>`}</div>
  <button class="btn sec2 add" data-act="sheetPhrase" data-arg="|${l.id}">${I.plus.replace('<svg', '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2"')} Add phrase</button>
  </div></div>`;
}
const PLAY = '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>';
const STOP = '<svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
const MIC = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
let PH = null; // voice note waiting to be saved in the phrase sheet
const durTxt = d => d ? `${Math.floor(d / 60)}:${pad(Math.round(d % 60) % 60)}` : '';
function phAudioBox(x) {
  if (PH && PH.rec) return `<div class="ph-audio"><span class="rec-dot"></span><b style="flex:1">Recording… <span id="rec-t">0:00</span></b><button type="button" class="btn sec2" data-act="phStop">${STOP} Stop</button></div>`;
  if (PH && PH.blob) return `<div class="ph-audio"><button type="button" class="ph-play" id="pp-new" data-act="phPlayNew" aria-label="Play">${PLAY}</button><b style="flex:1">New voice note${PH.dur ? ' · ' + durTxt(PH.dur) : ''}</b><button type="button" class="link" data-act="phClear">Remove</button></div>`;
  if (x?.data.audio && !(PH && PH.removed)) return `<div class="ph-audio"><button type="button" class="ph-play" id="pp-${x.id}" data-act="playPhrase" data-arg="${x.id}" aria-label="Play">${PLAY}</button><b style="flex:1">Voice note${x.data.dur ? ' · ' + durTxt(x.data.dur) : ''}</b><button type="button" class="link" data-act="phClear">Remove</button></div>`;
  return `<div class="two"><button type="button" class="btn sec2" data-act="phRecord">${MIC} Record</button><label class="btn sec2" style="display:flex;align-items:center;justify-content:center;gap:6px;cursor:pointer">Choose file<input type="file" id="ph-file" accept="audio/*,video/mp4,.opus,.ogg,.oga,.m4a,.mp3,.aac,.wav,.webm,.caf" hidden data-on="phFile"></label></div><p class="small muted" style="margin:6px 2px 0">WhatsApp: hold the voice note → Forward → Share → Save to Files, then Choose file. For Instagram (it doesn't let you save voice notes), play it on speaker and tap Record.</p>`;
}
function phRefresh() { const b = $('#ph-audio-box'); if (b) b.innerHTML = phAudioBox(item($('#ph-audio-box').dataset.id)); }
function vLangs() {
  return `<div class="page">${pageTop('Languages', 'study')}<div class="wrap"><div class="list">${items('language').map(l => `<button class="row" data-act="sheetLang" data-arg="${l.id}">${l.data.icon === 'dragon' ? '<span class="dr"></span>' : icon('lang', 'c5')}<span class="t"><b>${esc(l.data.name)}</b><span>${l.data.minutes} min a day · reminder ${fmt12(l.data.time)}${l.data.active === false ? ' · paused' : ''}</span></span>${I.chev}</button>`).join('') || '<div class="empty">No languages</div>'}</div>
  <button class="btn sec2 add" data-act="sheetLang">Add language</button></div></div>`;
}

/* ---------- Fitness ---------- */
function vFitness() {
  const t = today(), dd = day(t), wd = parseYmd(t).getDay();
  const sun = addDays(t, -wd);
  const week = [0, 1, 2, 3, 4, 5, 6].map(i => { const d = addDays(sun, i); const g = (day(d).gym || {}).status; const gd = isGymDay(d); return `<div>${DOW[i]}<i class="${!gd ? 'rest' : g === 'went' ? 'ok' : g === 'skipped' ? 'no' : ''}">${!gd ? '–' : g === 'went' ? '✓' : g === 'skipped' ? '✕' : parseYmd(d).getDate()}</i></div>`; }).join('');
  const cw = [0, 1, 2, 3, 4, 5, 6].reduce((a, i) => a + (day(addDays(sun, i)).cardio || []).reduce((b, c) => b + (+c.min || 0), 0), 0);
  const body = items('body').sort((a, b) => a.data.date < b.data.date ? -1 : 1), lb = body.at(-1), pb = body.at(-2);
  const delta = (k, u) => lb && pb && lb.data[k] != null && pb.data[k] != null ? ` <span class="small muted">(${round(lb.data[k] - pb.data[k], 1) > 0 ? '+' : ''}${round(lb.data[k] - pb.data[k], 1)} ${u})</span>` : '';
  const g = dd.gym || {};
  const last7 = [6, 5, 4, 3, 2, 1, 0].map(i => addDays(t, -i));
  return `<div class="page">${pageTop('Fitness')}<div class="wrap">
  <div class="h2">Gym</div><div class="list" style="padding:14px">
   <div class="hstack" style="justify-content:space-between"><div><b style="font-size:17px">${isGymDay(t) ? 'Today · ' + fmt12(S.settings.gymTimes[wd]) : 'Rest day'}</b><div class="small muted">${gymStreak()}-day gym streak</div></div>${isGymDay(t) ? `<button class="btn sm ${g.status ? 'sec2' : ''}" data-act="sheetGym" data-arg="${t}">${g.status === 'went' ? 'Went ✓' : g.status === 'skipped' ? "Didn't go" : 'Check in'}</button>` : ''}</div>
   <div class="weekstrip mt">${week}</div>
   <button class="link mt" data-act="sheetGymTimes">Change gym days and times</button></div>

  <div class="h2">Cardio</div><div class="list" style="padding:14px"><div class="hstack" style="justify-content:space-between"><div><b style="font-size:17px">${cw} min this week</b><div class="small muted">Today: ${(dd.cardio || []).map(c => `${c.type} ${c.min} min${c.incline ? ' · incline ' + c.incline : ''}`).join(', ') || 'nothing yet'}</div></div><button class="btn sm" data-act="sheetCardio" data-arg="${t}">Add</button></div></div>

  <div class="h2">Body · weekly</div><div class="list" style="padding:14px">
   ${lb ? `<div class="three center"><div><div class="small muted">Weight</div><b style="font-size:18px">${lb.data.weight ?? '–'} kg</b>${delta('weight', 'kg')}</div><div><div class="small muted">Navel</div><b style="font-size:18px">${lb.data.navel ?? '–'} cm</b>${delta('navel', 'cm')}</div><div><div class="small muted">Lower belly</div><b style="font-size:18px">${lb.data.belly ?? '–'} cm</b>${delta('belly', 'cm')}</div></div><div class="small muted center mt">Last measured ${fmtDateY(lb.data.date)}</div>
   ${body.length > 1 ? lineChart(body, 'weight', 'Weight (kg)', '#A87A2A') + lineChart(body, 'navel', 'Waist at navel (cm)', '#7B4FE0') + lineChart(body, 'belly', 'Lower belly (cm)', '#3B82E8') : ''}` : '<div class="empty">No measurements yet</div>'}
   <button class="btn full mt" data-act="sheetBody">Add measurement</button>${body.length ? '<button class="link mt" data-act="sheetBodyList">See all measurements</button>' : ''}</div>

  <div class="h2">Sleep and water · last 7 days</div><div class="list" style="padding:14px">
   ${miniBars(last7.map(d => day(d).sleep || 0), last7, 10, '#7B4FE0', 'Sleep (hours)')}
   ${miniBars(last7.map(d => day(d).water || 0), last7, Math.max(S.settings.waterGoal, 4), '#3B82E8', 'Water (litres)')}
   <div class="two mt"><button class="btn sec2" data-act="sheetSleep" data-arg="${t}">Sleep today</button><button class="btn sec2" data-act="sheetWater" data-arg="${t}">Water today</button></div></div>
  </div></div>`;
}
function lineChart(rows, key, label, color) {
  const pts = rows.filter(r => r.data[key] != null && r.data[key] !== '').map(r => ({ d: r.data.date, v: +r.data[key] }));
  if (pts.length < 2) return '';
  const W = 320, H = 110, pd = 22, min = Math.min(...pts.map(p => p.v)), max = Math.max(...pts.map(p => p.v)), span = max - min || 1;
  const x = i => pd + i * (W - pd * 2) / (pts.length - 1), y = v => H - 20 - (v - min) / span * (H - 40);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.v)}`).join(' ');
  return `<div class="mt"><div class="small muted">${label}</div><svg class="chart" viewBox="0 0 ${W} ${H}"><path d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>${pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="3.5" fill="${color}"/>`).join('')}<text x="${x(0)}" y="${H - 4}" font-size="10" fill="currentColor" opacity=".6">${fmtDate(pts[0].d)}</text><text x="${x(pts.length - 1)}" y="${H - 4}" font-size="10" text-anchor="end" fill="currentColor" opacity=".6">${fmtDate(pts.at(-1).d)}</text><text x="${x(pts.length - 1)}" y="${y(pts.at(-1).v) - 8}" font-size="11" font-weight="600" text-anchor="end" fill="currentColor">${pts.at(-1).v}</text></svg></div>`;
}
function miniBars(vals, dates, max, color, label) {
  return `<div class="small muted">${label}</div><div style="display:flex;gap:6px;align-items:flex-end;height:80px;margin:6px 0 12px">${vals.map((v, i) => `<div style="flex:1;text-align:center"><div style="font-size:10px;margin-bottom:2px">${v ? round(v, 1) : ''}</div><div style="height:${Math.max(3, v / max * 56)}px;background:${color};border-radius:6px;opacity:${v ? 1 : .2}"></div><div style="font-size:10px;color:var(--sub);margin-top:3px">${DOW[parseYmd(dates[i]).getDay()][0]}</div></div>`).join('')}</div>`;
}

/* ---------- More ---------- */
function vMore() {
  const rows = [['search', 'search', 'c2', 'Search', 'Notes, people, reminders, azkar…'], ['reports', 'chart', 'c5', 'Reports', 'Monthly, yearly and year in review'], ['summary', 'chart', 'c2', 'Weekly summary', 'This week at a glance'], ['dates', 'gift', 'c6', 'Important dates', `${items('event').length} saved`], ['notes', 'note', 'c3', 'Notes', `${items('note').length} notes`], ['movies', 'film', 'c2', 'Movies', `${movies().filter(m => (m.data.status || 'want') === 'want').length} to watch${mvInbox().length ? ' · ' + mvInbox().length + ' in inbox' : ''}`], ['reminders', 'bell', 'c6', 'My reminders', `${items('reminder').filter(m => remNext(m, calToday())).length} upcoming`], ['tasks', 'tasks', 'c1', 'Checklist and tasks', 'Choose what shows on Today, add your own tasks'], ['settings', 'settings', 'c2', 'Settings', 'Reminders, times, backup']];
  return `<div class="page">${pageTop('More')}<div class="wrap"><div class="list">${rows.map(r => `<button class="row" data-act="go" data-arg="${r[0]}">${icon(r[1], r[2])}<span class="t"><b>${r[3]}</b><span>${r[4]}</span></span>${I.chev}</button>`).join('')}</div></div></div>`;
}

/* ---------- Quran ---------- */
function roundStart() { const k = items('khatam').sort((a, b) => a.created_at < b.created_at ? -1 : 1).at(-1); return k ? k.created_at : ''; }
function currentPage() { const rs = roundStart(); const L = quranLogs().filter(q => q.created_at > rs); return L.length ? Math.max(...L.map(q => +q.data.page || 0)) : 0; }
function vQuran() {
  const rs = roundStart(), L = quranLogs().filter(q => q.created_at > rs), page = currentPage(), last = L.at(-1);
  let est = '';
  if (L.length > 1) { const first = L[0].data.date, days = diffDays(first, today()), read = page - (+L[0].data.page || 0); if (days >= 3 && read > 0 && page < 604) est = fmtDateY(addDays(today(), Math.ceil((604 - page) / (read / days)))); }
  const wk = [0, 1, 2, 3, 4, 5, 6].reduce((a, i) => a + quranMinutes(addDays(today(), -i)), 0);
  return `<div class="page">${pageTop('Quran', 'faith')}<div class="wrap">
  <div class="list" style="padding:18px"><div class="small muted">You stopped at</div><div style="font-size:22px;font-weight:600;margin-top:4px">${last ? `Page ${last.data.page} · ${SURAH[last.data.surah]}${last.data.ayah ? ' · Ayah ' + last.data.ayah : ''}` : 'Not started yet'}</div>
   <div class="prog mt"><div class="bar" style="height:10px"><i style="width:${page / 604 * 100}%;background:#F0A43A"></i></div><b>${Math.round(page / 604 * 100)}%</b></div>
   <div class="three center mt"><div><b style="font-size:20px">${page}</b><div class="small muted">pages read</div></div><div><b style="font-size:20px">${604 - page}</b><div class="small muted">remaining</div></div><div><b style="font-size:20px">${wk}</b><div class="small muted">min this week</div></div></div>
   ${est ? `<p class="small muted center mt">At your current pace you will finish around <b>${est}</b>.</p>` : page < 604 ? '<p class="small muted center mt">Your estimated finish date appears after a few days of reading.</p>' : ''}
   <button class="btn full mt" data-act="sheetQuran" data-arg="${today()}">Log reading</button></div>
  <div class="list" style="padding:14px"><div class="hstack" style="justify-content:space-between"><div><b>Daily goal</b><div class="small muted">${S.settings.quranGoal} min · reminder at ${fmt12(S.settings.quranTime)}</div></div><button class="btn sm sec2" data-act="sheetQuranGoal">Change</button></div></div>
  ${page >= 604 ? '<button class="btn full mt" data-act="khatam">Completed the Quran · start a new round</button>' : ''}
  <div class="h2">Reading log</div><div class="list">${L.length ? L.slice().reverse().slice(0, 40).map(q => `<button class="row" data-act="sheetQuran" data-arg="${q.data.date}|${q.id}"><span class="t"><b>Page ${q.data.page} · ${SURAH[q.data.surah]}${q.data.ayah ? ' · Ayah ' + q.data.ayah : ''}</b><span>${fmtDateY(q.data.date)}${q.data.minutes ? ' · ' + q.data.minutes + ' min' : ''}</span></span></button>`).join('') : '<div class="empty">Your readings will appear here</div>'}</div>
  ${items('khatam').length ? `<p class="small muted center mt">Completed the Quran ${plural(items('khatam').length, 'time')} with Rise.</p>` : ''}
  </div></div>`;
}

/* ---------- Weekly summary ---------- */
function vSummary() {
  const t = today(), from = addDays(t, -6), ds = [0, 1, 2, 3, 4, 5, 6].map(i => addDays(from, i));
  const ps = prayerStats(from, t), qc = qadaCounts();
  const qmin = ds.reduce((a, d) => a + quranMinutes(d), 0), gd = ds.filter(isGymDay), gw = gd.filter(d => (day(d).gym || {}).status === 'went').length;
  const cm = ds.reduce((a, d) => a + (day(d).cardio || []).reduce((b, c) => b + (+c.min || 0), 0), 0);
  const sl = ds.map(d => day(d).sleep).filter(x => x != null), wt = ds.map(d => day(d).water).filter(Boolean);
  const avg = a => a.length ? round(a.reduce((x, y) => x + y, 0) / a.length, 1) : 0;
  const sc = avg(ds.map(dailyScore));
  const rows = [['Prayers prayed', `${ps.done} (${ps.pct}%)`], ['Prayers missed', ps.missed], ['Qada remaining', PR.reduce((a, p) => a + qc[p], 0)], ['Quran', `${qmin} min · now on page ${currentPage()}`], ['Gym', `${gw} of ${gd.length} days`], ['Cardio', `${cm} min`], ...langs().map(l => [l.data.name, `${ds.reduce((a, d) => a + langMinutes(l.id, d), 0)} min`]), ['Average sleep', sl.length ? `${avg(sl)} hours` : '–'], ['Average water', wt.length ? `${avg(wt)} L` : '–']];
  return `<div class="page">${pageTop('This week', 'more')}<div class="wrap"><p class="muted" style="margin:0 6px">${fmtDate(from)} – ${fmtDate(t)}</p>
  <div class="score" style="margin-top:12px">${ring(Math.round(sc))}<div><h3>Average daily score</h3><p>Best day: ${fmtDate(ds.reduce((a, d) => dailyScore(d) > dailyScore(a) ? d : a, ds[0]))}</p></div></div>
  <div class="list">${rows.map(r => `<div class="row"><span class="t"><b>${esc(r[0])}</b></span><span class="r" style="color:var(--ink);font-weight:600">${esc(r[1])}</span></div>`).join('')}</div></div></div>`;
}

/* ---------- Dates, zakat, fasts, nazr, notes, tasks ---------- */
function vDates() {
  const L = items('event').map(e => ({ e, n: nextYearly(e.data.month, e.data.day) })).sort((a, b) => a.n < b.n ? -1 : 1);
  return `<div class="page">${pageTop('Important dates', 'more')}<div class="wrap"><div class="list">${L.length ? L.map(({ e, n }) => { const k = diffDays(today(), n); return `<button class="row" data-act="sheetEvent" data-arg="${e.id}">${icon('gift', 'c6')}<span class="t"><b>${esc(e.data.title)}</b><span>${e.data.day} ${MONL[e.data.month - 1]} · every year</span></span><span class="tag ${k <= 7 ? 'red' : ''}">${k === 0 ? 'Today' : k === 1 ? 'Tomorrow' : k + ' days'}</span></button>`; }).join('') : '<div class="empty">Birthdays and other yearly dates</div>'}</div>
  <button class="btn sec2 add" data-act="sheetEvent">Add date</button><p class="small muted center mt">Reminders 2 weeks and 1 week before.</p></div></div>`;
}
function vZakat() {
  const z = zakatDates();
  return `<div class="page">${pageTop('Zakat', 'faith')}<div class="wrap">${z?.first ? `<div class="list" style="padding:18px"><div class="small muted">Your zakat date</div><div style="font-size:24px;font-weight:600;margin-top:4px">${z.z.data.hd} ${HM[z.z.data.hm - 1]}</div>
   <div class="mt"><div class="row"><span class="t"><b>Next</b><span>${hijriText(z.first)}</span></span><span class="r" style="color:var(--ink)"><b>${fmtDateY(z.first)}</b>${diffDays(today(), z.first)} days</span></div>
   ${z.second ? `<div class="row"><span class="t"><b>The year after</b><span>${hijriText(z.second)}</span></span><span class="r" style="color:var(--ink)"><b>${fmtDateY(z.second)}</b></span></div>` : ''}</div>
   <p class="small muted mt">Reminders 1 month and 1 week before. The Islamic date is calculated, so it can be one day off from the UAE moon sighting; you can adjust it in Settings.</p>
   <div class="two mt"><button class="btn sec2" data-act="sheetZakat">Change date</button><button class="btn danger" data-act="delZakat">Remove date</button></div></div>`
    : `<div class="list" style="padding:18px"><p>Set the Islamic date your zakat is due, and Rise will show the matching Gregorian date for this year and next year, with reminders.</p><button class="btn full mt" data-act="sheetZakat">Set zakat date</button></div>`}</div></div>`;
}
function vFasts() {
  const L = items('fast');
  return `<div class="page">${pageTop('Fasts to make up', 'faith')}<div class="wrap"><div class="list">${L.length ? L.map(f => `<div class="row"><span class="t"><b>${esc(f.data.title)}</b><span>${f.data.done} of ${f.data.total} done · ${Math.max(0, f.data.total - f.data.done)} remaining</span></span>${f.data.done < f.data.total ? `<button class="btn sm" data-act="fastDone" data-arg="${f.id}">Made up 1</button>` : '<span class="tag green">Done</span>'}<button class="link" style="margin-left:6px" data-act="sheetFast" data-arg="${f.id}">Edit</button></div>`).join('') : '<div class="empty">No fasts to make up</div>'}</div>
  <button class="btn sec2 add" data-act="sheetFast">Add fasts owed</button>
  <div class="list" style="padding:14px"><div class="hstack" style="justify-content:space-between"><div><b>Reminders</b><div class="small muted">The evening before ${S.settings.fastDays.map(d => DOWL[d]).join(' and ')}</div></div><button class="toggle ${S.settings.reminders.fasts ? 'on' : ''}" data-act="toggleRem" data-arg="fasts" aria-label="Fast reminders"></button></div></div></div></div>`;
}
function vNazr() {
  const open = items('nazr').filter(n => n.data.done < n.data.total), closed = items('nazr').filter(n => n.data.done >= n.data.total);
  const row = n => `<div class="row"><span class="t"><b>${esc(n.data.title)}</b><span>${n.data.done} of ${n.data.total} done${n.data.done < n.data.total ? ' · ' + (n.data.total - n.data.done) + ' remaining' : ' · fulfilled ' + (n.data.doneAt ? fmtDateY(n.data.doneAt) : '')}${n.data.note ? ' · ' + esc(n.data.note) : ''}</span></span>${n.data.done < n.data.total ? `<button class="btn sm" data-act="nazrDone" data-arg="${n.id}">+1 done</button>` : ''}<button class="link" style="margin-left:6px" data-act="sheetNazr" data-arg="${n.id}">Edit</button></div>`;
  return `<div class="page">${pageTop('Nazr', 'faith')}<div class="wrap"><div class="list">${open.length ? open.map(row).join('') : '<div class="empty">No open vows</div>'}</div>
  <button class="btn sec2 add" data-act="sheetNazr">Add nazr</button>${closed.length ? `<div class="h2">Fulfilled</div><div class="list">${closed.map(row).join('')}</div>` : ''}</div></div>`;
}
function vNotes() {
  const L = items('note').sort((a, b) => (b.data.updated || '') > (a.data.updated || '') ? 1 : -1);
  return `<div class="page">${pageTop('Notes', 'more')}<div class="wrap"><div class="list">${L.length ? L.map(n => `<button class="row" data-act="sheetNote" data-arg="${n.id}">${icon('note', 'c3')}<span class="t"><b>${esc(n.data.title || 'Untitled')}</b><span>${esc((n.data.body || '').slice(0, 80))}</span></span></button>`).join('') : '<div class="empty">Write anything you want to keep</div>'}</div><button class="btn sec2 add" data-act="sheetNote">New note</button></div></div>`;
}
function vReminders() {
  const t = calToday(), all = items('reminder').map(m => [m, remNext(m, t)]);
  const rep = items('reminder').filter(m => !(remRep(m) === 'once' && remTimes(m).length === 1) && remOn(m, t)).flatMap(m => remTimes(m).map(tm => [m, tm])).sort((a, b) => toMin(a[1]) - toMin(b[1]));
  const up = all.filter(x => x[1]).sort((a, b) => a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0).map(x => x[0]), rest = all.filter(x => !x[1]).map(x => x[0]).reverse();
  const row = m => { const nx = remNext(m, t), n = nx ? diffDays(t, nx) : -1, rr = remRep(m) !== 'once'; if (rr || remTimes(m).length > 1) return `<div class="row">${icon('bell', 'c6')}<button class="t" style="text-align:left" data-act="sheetReminder" data-arg="${m.id}"><b>${esc(m.data.title)}</b><span>${esc(remWhen(m))}${m.data.note ? ' · ' + esc(m.data.note) : ''}</span></button>${n >= 0 ? `<span class="tag ${n <= 1 ? 'red' : ''}">${n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n + ' days'}</span>` : ''}</div>`; return `<div class="row"><button class="ck ${m.data.done ? 'on' : ''}" data-act="toggleReminder" data-arg="${m.id}">${I.check}</button><button class="t" style="text-align:left" data-act="sheetReminder" data-arg="${m.id}"><b>${esc(m.data.title)}</b><span>${fmtDate(m.data.date)} · ${fmt12(m.data.time)}${m.data.note ? ' · ' + esc(m.data.note) : ''}</span></button>${!m.data.done && n >= 0 ? `<span class="tag ${n <= 1 ? 'red' : ''}">${n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n + ' days'}</span>` : ''}</div>`; };
  return `<div class="page">${pageTop('My reminders', 'more')}<div class="wrap">${rep.length ? `<div class="h2">Today</div><div class="list">${rep.map(([m, tm]) => { const dn = remDone(m, t, tm); return `<div class="row"><button class="ck ${dn ? 'on' : ''}" data-act="toggleRemAt" data-arg="${m.id}|${t}|${tm}" aria-label="Done">${I.check}</button><button class="t" style="text-align:left" data-act="sheetReminder" data-arg="${m.id}"><b>${esc(m.data.title)}</b><span>${fmt12(tm)}${m.data.note ? ' · ' + esc(m.data.note) : ''}</span></button></div>`; }).join('')}</div><div class="h2">Coming up</div>` : ''}<div class="list">${up.length ? up.map(row).join('') : '<div class="empty">Add something you want to be reminded about</div>'}</div>
  <button class="btn add" data-act="sheetReminder">Add reminder</button>
  ${rest.length ? `<div class="h2">Done and past</div><div class="list">${rest.slice(0, 30).map(row).join('')}</div>` : ''}</div></div>`;
}
/* ---------- Azkar ---------- */
// the azkar and du'as are built into the app (azkar-data.js); they show even before your list has ever been loaded
const zikrs = () => { const L = items('zikr'); if (!L.length && !S.settings.azkarSeeded) return AZKAR.map((z, i) => ({ id: 'az-' + i, kind: 'zikr', data: { ...z, order: i + 1 } })); return L.sort((a, b) => a.data.order - b.data.order); };
const duasList = () => { const L = items('dua'); if (!L.length && !S.settings.azkarSeeded) return DUAS.map((d, i) => ({ id: 'du-' + i, kind: 'dua', data: { ...d, order: i + 1 } })); return L.sort((a, b) => a.data.order - b.data.order); };
function zikrProgress(date, part) { const c = ((day(date).azkar || {})[part] || {}); const L = zikrs(); return `${L.filter(z => (c[z.id] || 0) >= z.data.count).length} of ${L.length}`; }
function vAzkar() {
  const tab = S.azTab || (new Date() >= adhan(today(), 'maghrib') ? 'masa' : 'sabah');
  S.azTab = tab;
  const head = `<div class="page">${pageTop('Azkar', 'faith')}<div class="wrap"><div class="tabs az-tabs">${[['sabah', 'Sabah · الصباح'], ['masa', 'Masa · المساء'], ['duas', "Du'as · الأدعية"]].map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="azTab" data-arg="${k}">${l}</button>`).join('')}</div>`;
  if (tab === 'duas') {
    const L = duasList();
    return head + `<div class="hstack" style="justify-content:space-between;margin:2px 4px 10px"><span class="small muted">${L.length} du'as · tap a page to enlarge</span><button class="link" data-act="go" data-arg="duaEdit">Edit</button></div>
    ${L.map(d => d.data.img ? `<button class="dua-img" data-act="viewDua" data-arg="${d.id}"><img loading="lazy" decoding="async" src="${esc(imgSrc(d.data.img))}" ${d.data.w ? `width="${d.data.w}" height="${d.data.h}"` : ''} alt="Du'a"></button>` : `<div class="dua-text" dir="rtl">${esc(d.data.text || '')}</div>`).join('') || '<div class="list"><div class="empty">No du\'as yet</div></div>'}
    <button class="btn sec2 add" data-act="sheetDuaAdd">Add du'a</button></div></div>`;
  }
  const t = today(), ad = day(t).azkar || {}, c = ad[tab] || {}, L = zikrs(), doneN = L.filter(z => (c[z.id] || 0) >= z.data.count).length, isDone = ad[tab + 'Done'];
  return head + `<p class="az-quote" dir="rtl">${esc(AZKAR_QUOTE)}</p>
  <div class="list az-prog"><div class="hstack" style="justify-content:space-between"><b>${tab === 'sabah' ? 'Morning' : 'Evening'} azkar · ${doneN} of ${L.length}</b>${isDone ? '<span class="tag green">Done ✓</span>' : `<button class="btn sm" data-act="azFinish" data-arg="${tab}">Mark all done</button>`}</div><div class="bar mt"><i style="width:${L.length ? doneN / L.length * 100 : 0}%;background:#C99A45"></i></div></div>
  ${L.map((z, i) => { const n = c[z.id] || 0, full = n >= z.data.count; const txt = tab === 'masa' && z.data.masa ? z.data.masa : z.data.text;
    return `<button class="zk ${full ? 'full' : ''}" data-act="zikrTap" data-arg="${z.id}">${z.data.title ? `<div class="zk-t" dir="rtl">${esc(z.data.title)}</div>` : ''}<div class="zk-x" dir="rtl">${esc(txt)}</div>
    <div class="zk-f"><span class="zk-n">${i + 1}</span><span class="zk-c">${full ? '✓ ' : ''}${Math.min(n, z.data.count)} / ${z.data.count}</span></div><i class="zk-bar" style="width:${Math.min(1, n / z.data.count) * 100}%"></i></button>`; }).join('')}
  <div class="two mt"><button class="btn sec2" data-act="azReset" data-arg="${tab}">Reset counters</button><button class="btn sec2" data-act="go" data-arg="azkarEdit">Edit azkar</button></div>
  <button class="link mt" style="display:block;margin:14px auto" data-act="viewSheet">View the original sheet</button></div></div>`;
}
function vAzkarEdit() {
  const L = zikrs();
  return `<div class="page">${pageTop('Edit azkar', 'azkar')}<div class="wrap"><p class="small muted" style="margin:0 6px">The same list is used for morning and evening. Use the arrows to change the order.</p><div class="list">${L.map((z, i) => `<div class="row"><div class="mv"><button data-act="mvZikr" data-arg="${z.id}|-1" ${i ? '' : 'disabled'}>▲</button><button data-act="mvZikr" data-arg="${z.id}|1" ${i < L.length - 1 ? '' : 'disabled'}>▼</button></div><button class="t" style="text-align:right" dir="rtl" data-act="sheetZikr" data-arg="${z.id}"><b>${esc(z.data.title || z.data.text.slice(0, 60))}${z.data.title || z.data.text.length <= 60 ? '' : '…'}</b><span>×${z.data.count}${z.data.masa ? ' · different evening wording' : ''}</span></button></div>`).join('')}</div>
  <button class="btn sec2 add" data-act="sheetZikr">Add zikr</button></div></div>`;
}
function vDuaEdit() {
  const L = duasList();
  return `<div class="page">${pageTop("Edit du'as", 'azkar')}<div class="wrap"><p class="small muted" style="margin:0 6px">Move pages up or down, or delete ones you don't need.</p><div class="list">${L.map((d, i) => `<div class="row"><div class="mv"><button data-act="mvDua" data-arg="${d.id}|-1" ${i ? '' : 'disabled'}>▲</button><button data-act="mvDua" data-arg="${d.id}|1" ${i < L.length - 1 ? '' : 'disabled'}>▼</button></div>${d.data.img ? `<img class="dua-thumb" loading="lazy" src="${esc(imgSrc(d.data.img))}" alt="">` : `<span class="t" dir="rtl" style="text-align:right">${esc((d.data.text || '').slice(0, 70))}</span>`}<span style="flex:1"></span><span class="small muted">${i + 1}</span><button class="link" style="color:var(--danger);margin-left:10px" data-act="delDua" data-arg="${d.id}">Delete</button></div>`).join('')}</div>
  <button class="btn sec2 add" data-act="sheetDuaAdd">Add du'a</button></div></div>`;
}
/* ---------- Relationships ---------- */
const REL_STATUS = ['Talking', 'Dating', 'Paused', 'Ended'];
const REL_INFO = [['met', 'How we met'], ['from', 'Where she is from'], ['work', 'Studies or work'], ['family', 'Family'], ['likes', 'Likes'], ['dislikes', 'Dislikes']];
const relPeople = () => items('person');
function since(dateStr) {
  if (!dateStr) return '';
  const n = diffDays(dateStr, today()); if (n < 0) return 'starts ' + fmtDate(dateStr);
  if (n < 14) return plural(n, 'day'); if (n < 60) return plural(Math.floor(n / 7), 'week');
  const m = Math.floor(n / 30.44); return m < 24 ? plural(m, 'month') : `${Math.floor(m / 12)} years ${m % 12 ? plural(m % 12, 'month') : ''}`.trim();
}
const agoText = d => { if (!d) return 'not logged'; const n = diffDays(d, today()); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n + ' days ago'; };
async function pinHash(pin) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('rise:' + S.user.id + ':' + pin)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
function relLocked() { return S.settings.relPin && !S.relOpen; }
function vRelLock() {
  return `<div class="page">${pageTop('Relationships')}<div class="wrap"><div class="list center" style="padding:26px 18px"><div style="font-size:34px">🔒</div><p class="mt">Enter your PIN</p>
  <input id="rel-pin" class="inp mt center" type="password" inputmode="numeric" maxlength="8" autocomplete="off" style="font-size:24px;letter-spacing:8px">
  <button class="btn full mt" data-act="relUnlock">Unlock</button><p class="small muted mt">Forgot it? <button class="link" data-act="sheetPinForgot">Remove it with your Rise password</button></p></div></div></div>`;
}
function vRel() {
  if (relLocked()) return vRelLock();
  const all = relPeople(), act = all.filter(p => p.data.status !== 'Ended').sort((a, b) => (b.data.lastTalked || '') > (a.data.lastTalked || '') ? 1 : -1), arch = all.filter(p => p.data.status === 'Ended');
  const fu = []; for (const p of act) for (const f of p.data.followups || []) if (!f.done) fu.push({ p, f }); fu.sort((a, b) => (a.f.date + (a.f.time || '')) < (b.f.date + (b.f.time || '')) ? -1 : 1);
  const tag = s => s === 'Dating' ? 'green' : s === 'Paused' ? 'violet' : s === 'Ended' ? 'red' : '';
  const row = p => { const lt = p.data.lastTalked ? diffDays(p.data.lastTalked, today()) : null; return `<button class="row" data-act="openPerson" data-arg="${p.id}"><span class="av-c">${esc((p.data.name || '?')[0].toUpperCase())}</span><span class="t"><b>${esc(p.data.name)}</b><span>${p.data.since ? 'Since ' + fmtDateY(p.data.since) + ' · ' + since(p.data.since) : 'Start date not set'}</span><span style="${lt != null && lt >= 5 ? 'color:var(--danger)' : ''}">Last talked ${agoText(p.data.lastTalked)}</span></span><span class="tag ${tag(p.data.status)}">${p.data.status}</span></button>`; };
  return `<div class="page">${pageTop('Relationships')}<div class="wrap">
  ${fu.length ? `<div class="h2">Follow-ups</div><div class="list">${fu.slice(0, 6).map(({ p, f }) => { const n = diffDays(today(), f.date); return `<div class="row"><button class="ck" data-act="relFuDone" data-arg="${p.id}|${f.id}">${I.check}</button><button class="t" style="text-align:left" data-act="openPerson" data-arg="${p.id}"><b>${esc(f.text)}</b><span>${esc(p.data.name)} · ${fmtDate(f.date)}${f.time ? ' · ' + fmt12(f.time) : ''}</span></button><span class="tag ${n < 0 ? 'red' : n <= 1 ? '' : 'green'}">${n < 0 ? 'Overdue' : n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n + ' days'}</span></div>`; }).join('')}</div>` : ''}
  <div class="h2">People</div><div class="list">${act.length ? act.map(row).join('') : '<div class="empty">Add someone to start</div>'}</div>
  <button class="btn add" data-act="sheetPerson">Add person</button>
  ${arch.length ? `<button class="link mt" style="margin-left:6px" data-act="togglePast" data-arg="rel">${S.showPast.rel ? 'Hide' : 'Show'} archive (${arch.length})</button>${S.showPast.rel ? `<div class="list">${arch.map(row).join('')}</div>` : ''}` : ''}
  <p class="small muted center mt2">${S.settings.relPin ? 'Locked with your PIN when you leave the app.' : 'Tip: set a PIN in Settings to lock this section.'}</p></div></div>`;
}
function vPerson() {
  if (relLocked()) return vRelLock();
  const p = item(S.personId); if (!p) { S.view = 'rel'; return vRel(); }
  const d = p.data, ev = (d.events || []).slice().sort((a, b) => a.date < b.date ? 1 : -1), fu = (d.followups || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
  const bdayNext = d.bday?.d ? nextYearly(d.bday.m, d.bday.d) : null;
  return `<div class="page">${pageTop(d.name, 'rel')}<div class="wrap">
  <div class="list" style="padding:16px"><div class="hstack" style="justify-content:space-between"><span class="tag">${d.status}</span><button class="link" data-act="sheetPerson" data-arg="${p.id}">Edit</button></div>
   <div class="two mt"><div><div class="small muted">Talking since</div><b>${d.since ? fmtDateY(d.since) : '–'}</b><div class="small muted">${since(d.since)}</div></div><div><div class="small muted">Last talked</div><b>${agoText(d.lastTalked)}</b><div><button class="link small" data-act="relTalked" data-arg="${p.id}">Talked today</button></div></div></div>
   ${bdayNext ? `<div class="mt"><div class="small muted">Birthday</div><b>${d.bday.d} ${MONL[d.bday.m - 1]}</b> <span class="small muted">· in ${plural(diffDays(today(), bdayNext), 'day')}</span></div>` : ''}</div>
  <div class="h2">Key info</div><div class="list">${REL_INFO.filter(([k]) => d.info?.[k]).map(([k, l]) => `<div class="row"><span class="t"><span>${l}</span><b style="white-space:pre-wrap">${esc(d.info[k])}</b></span></div>`).join('') || '<div class="empty">Nothing yet · tap Edit to add</div>'}</div>
  <div class="h2">Follow-ups</div><div class="list">${fu.length ? fu.map(f => `<div class="row"><button class="ck ${f.done ? 'on' : ''}" data-act="relFuDone" data-arg="${p.id}|${f.id}">${I.check}</button><span class="t"><b>${esc(f.text)}</b><span>${fmtDate(f.date)}${f.time ? ' · ' + fmt12(f.time) : ''}</span></span><button class="link" style="color:var(--danger)" data-act="relFuDel" data-arg="${p.id}|${f.id}">Delete</button></div>`).join('') : '<div class="empty">e.g. "Ask how her exam went" on Tuesday</div>'}</div>
  <button class="btn sec2 add" data-act="sheetRelFu" data-arg="${p.id}">Add follow-up</button>
  <div class="h2">Timeline</div><div class="list">${ev.length ? ev.map(e => `<button class="row" data-act="sheetRelEvent" data-arg="${p.id}|${e.id}"><span class="t"><b>${esc(e.text)}</b><span>${fmtDateY(e.date)}</span></span>${I.chev}</button>`).join('') : '<div class="empty">First call, first meeting, important talks…</div>'}</div>
  <button class="btn sec2 add" data-act="sheetRelEvent" data-arg="${p.id}">Add event</button>
  <div class="h2">Notes</div><div class="list" style="padding:8px"><textarea class="note-box" data-on="relNote" data-arg="${p.id}" placeholder="Anything she told you that you want to remember…">${esc(d.notes || '')}</textarea></div>
  <button class="btn danger full mt2" data-act="relDelete" data-arg="${p.id}">Delete ${esc(d.name)}</button></div></div>`;
}
/* ---------- Notifications ---------- */
function importantSoon(days = 7) {
  const t = calToday(), L = [], nt = S.settings.reminders.relNeutral && S.settings.relPin;
  const inWin = d => { const n = diffDays(t, d); return n >= 0 && n <= days; };
  for (const e of items('exam')) if (inWin(e.data.date)) L.push({ date: e.data.date, time: e.data.time, icon: 'cap', title: `${e.data.subject} ${e.data.type}`, sub: e.data.chapters || 'Exam', go: 'study' });
  for (const a of items('assignment')) if (!a.data.submitted && inWin(a.data.due)) L.push({ date: a.data.due, time: a.data.time, icon: 'doc', title: a.data.title, sub: 'Assignment due' + (a.data.subject ? ' · ' + a.data.subject : ''), go: 'study' });
  for (const m of items('reminder')) for (let i = 0; i <= days; i++) { const d = addDays(t, i); if (remOn(m, d)) { const tt = remTimes(m).filter(tm => remOpen(m, d, tm)); if (tt.length) { L.push({ date: d, time: tt[0], icon: 'bell', title: m.data.title, sub: (tt.length > 1 ? tt.map(fmt12).join(', ') : m.data.note) || 'Reminder', go: 'reminders' }); if (remRep(m) !== 'once' && remRep(m) !== 'dates') break; } } }
  for (const p of relPeople()) { if (p.data.status === 'Ended') continue;
    for (const f of p.data.followups || []) if (!f.done && diffDays(t, f.date) <= days) L.push({ date: f.date < t ? t : f.date, time: f.time, icon: 'heart', title: nt ? 'Follow-up' : f.text, sub: nt ? 'Relationships' : p.data.name + (f.date < t ? ' · overdue' : ''), go: 'rel' });
    if (p.data.bday?.d) { const b = nextYearly(p.data.bday.m, p.data.bday.d); if (inWin(b)) L.push({ date: b, icon: 'gift', title: nt ? 'Birthday' : `${p.data.name}'s birthday`, sub: 'Relationships', go: 'rel' }); } }
  for (const e of items('event')) { const b = nextYearly(e.data.month, e.data.day); if (inWin(b)) L.push({ date: b, icon: 'gift', title: e.data.title, sub: 'Important date', go: 'dates' }); }
  const z = zakatDates(); if (z?.first && inWin(z.first)) L.push({ date: z.first, icon: 'crescent', title: 'Zakat date', sub: `${z.z.data.hd} ${HM[z.z.data.hm - 1]}`, go: 'zakat' });
  return L.sort((a, b) => (a.date + (a.time || '')) < (b.date + (b.time || '')) ? -1 : 1);
}
function hasDueToday() { const t = calToday(); return importantSoon(0).some(x => x.date === t); }
function vNotifs() {
  const now = new Date(), start = new Date(now); start.setHours(0, 0, 0, 0);
  const got = buildReminders(start).filter(x => new Date(x.at) <= now && !/^(pr|gym|gym2)-/.test(x.tag)).sort((a, b) => a.at < b.at ? 1 : -1);
  const soon = importantSoon(7), t = calToday();
  const lbl = d => { const n = diffDays(t, d); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : 'In ' + n + ' days'; };
  const hhmm = iso => { const d = new Date(iso); return fmt12(pad(d.getHours()) + ':' + pad(d.getMinutes())); };
  return `<div class="page">${pageTop('Notifications', 'today')}<div class="wrap">
  <div class="h2">Coming up · next 7 days</div><div class="list">${soon.length ? soon.map(x => `<button class="row" data-act="go" data-arg="${x.go}">${icon(x.icon, 'c1')}<span class="t"><b>${esc(x.title)}</b><span>${esc(x.sub)}</span></span><span class="tag ${diffDays(t, x.date) <= 1 ? 'red' : ''}">${lbl(x.date)}${x.time ? ' · ' + fmt12(x.time) : ''}</span></button>`).join('') : '<div class="empty">No exams, deadlines or reminders in the next 7 days</div>'}</div>
  <div class="h2">Received today</div><div class="list">${got.length ? got.map(x => `<div class="row"><span style="width:62px;font-weight:600;color:var(--gold);font-size:13px">${hhmm(x.at)}</span><span class="t"><b>${esc(x.title)}</b><span>${esc(x.body || '')}</span></span></div>`).join('') : '<div class="empty">Nothing yet today</div>'}</div>
  <p class="small muted center mt2">Prayer and gym notifications aren't listed here.</p></div></div>`;
}
/* ---------- Search ---------- */
function vSearch() {
  const q = (S.q || '').trim().toLowerCase(), R = [];
  const has = (...xs) => xs.some(x => x && String(x).toLowerCase().includes(q));
  if (q.length >= 2) {
    for (const x of items('phrase')) if (has(x.data.text, x.data.meaning, x.data.note)) R.push(['lang', 'Phrase · ' + (item(x.data.langId)?.data.name || ''), x.data.text, x.data.meaning || '', 'sheetPhrase', x.id]);
    for (const n of items('note')) if (has(n.data.title, n.data.body)) R.push(['note', 'Note', n.data.title || 'Untitled', (n.data.body || '').slice(0, 80), 'sheetNote', n.id]);
    if (!relLocked()) for (const p of relPeople()) {
      const ev = (p.data.events || []).map(e => e.text).join(' '), fu = (p.data.followups || []).map(f => f.text).join(' ');
      if (has(p.data.name, p.data.notes, ev, fu, ...Object.values(p.data.info || {}))) R.push(['heart', 'Person', p.data.name, p.data.status, 'openPerson', p.id]);
    }
    for (const m of items('reminder')) if (has(m.data.title, m.data.note)) R.push(['bell', 'Reminder', m.data.title, remWhen(m), 'sheetReminder', m.id]);
    for (const t of items('task')) if (has(t.data.title)) R.push(['tasks', 'Task', t.data.title, '', 'sheetTask', t.id]);
    for (const e of items('exam')) if (has(e.data.subject, e.data.type, e.data.chapters)) R.push(['cap', 'Exam', e.data.subject + ' ' + e.data.type, fmtDate(e.data.date), 'sheetExam', e.id]);
    for (const a of items('assignment')) if (has(a.data.title, a.data.subject)) R.push(['doc', 'Assignment', a.data.title, 'Due ' + fmtDate(a.data.due), 'sheetAsg', a.id]);
    for (const z of zikrs()) if (has(z.data.title, z.data.text, z.data.masa)) R.push(['beads', 'Zikr', z.data.title || z.data.text.slice(0, 50), '×' + z.data.count, 'sheetZikr', z.id]);
    for (const d of duasList()) if (d.data.text && has(d.data.text)) R.push(['beads', "Du'a", d.data.text.slice(0, 60), '', 'goAzkar', 'duas']);
    for (const e of items('event')) if (has(e.data.title, e.data.note)) R.push(['gift', 'Date', e.data.title, `${e.data.day} ${MONL[e.data.month - 1]}`, 'sheetEvent', e.id]);
    for (const n of items('nazr')) if (has(n.data.title, n.data.note)) R.push(['hand', 'Nazr', n.data.title, `${n.data.done} of ${n.data.total}`, 'sheetNazr', n.id]);
    for (const m of items('movie')) if (has(m.data.title, m.data.note, m.data.src, m.data.review, (m.data.genres || []).join(' '))) R.push(['film', m.data.inbox ? 'Movies inbox' : mvTypeTxt(m.data.type), m.data.title || m.data.note || 'Screenshot', m.data.inbox ? '' : (MV_ST.find(x => x[0] === (m.data.status || 'want')) || [])[1], 'sheetMovie', m.id]);
    for (const l of items('language')) if (has(l.data.name)) R.push(['lang', 'Language', l.data.name, l.data.minutes + ' min a day', 'sheetLang', l.id]);
  }
  return `<div class="page">${pageTop('Search', 'more')}<div class="wrap"><input class="inp" type="search" placeholder="Search notes, people, movies, reminders…" value="${esc(S.q || '')}" data-on="search">
  <div class="list">${q.length < 2 ? '<div class="empty">Type at least 2 letters</div>' : R.length ? R.map(r => `<button class="row" data-act="${r[4]}" data-arg="${r[5]}">${icon(r[0], 'c2')}<span class="t"><b>${esc(r[2])}</b><span>${r[1]}${r[3] ? ' · ' + esc(r[3]) : ''}</span></span></button>`).join('') : '<div class="empty">No results</div>'}</div>
  <p class="small muted center mt">Du'a pages saved as pictures can't be searched.</p></div></div>`;
}

/* ---------- Reports ---------- */
function periodStats(from, to) {
  const t = today(); if (to > t) to = t;
  const start = S.settings.startDate || t; if (from < start) from = start;
  const s = { prayed: 0, possible: 0, gym: 0, gymDays: 0, cardio: 0, quranMin: 0, pages: 0, sleep: [], water: [], bestStreak: 0, full: 0, lang: {}, qadaMade: 0, days: 0 };
  if (from > to) return s;
  let run = 0; const now = new Date();
  for (let d = from; d <= to; d = addDays(d, 1)) {
    s.days++;
    const x = day(d), pr = x.prayers || {}, c = PR.filter(p => pr[p]).length;
    s.prayed += c; s.possible += PR.filter(p => pr[p] || isEnded(d, p, now)).length;
    if (c === 5) { s.full++; run++; s.bestStreak = Math.max(s.bestStreak, run); } else if (d !== t) run = 0;
    if (isGymDay(d)) { s.gymDays++; if ((x.gym || {}).status === 'went') s.gym++; }
    s.cardio += (x.cardio || []).reduce((a, k) => a + (+k.min || 0), 0);
    if (x.sleep != null) s.sleep.push(+x.sleep);
    if (x.water) s.water.push(+x.water);
  }
  for (const q of items('quran')) if (q.data.date >= from && q.data.date <= to) s.quranMin += +q.data.minutes || 0;
  let prev = null;
  for (const q of quranLogs()) { const p = +q.data.page || 0; if (q.data.date >= from && q.data.date <= to) s.pages += prev == null ? 0 : (p >= prev ? p - prev : p); prev = p; }
  for (const l of items('langlog')) if (l.data.date >= from && l.data.date <= to) { const n = item(l.data.langId)?.data.name || 'Language'; s.lang[n] = (s.lang[n] || 0) + (+l.data.minutes || 0); }
  s.qadaMade = items('qada_done').filter(q => q.data.date >= from && q.data.date <= to).length;
  return s;
}
const avg = a => a.length ? round(a.reduce((x, y) => x + y, 0) / a.length, 1) : 0;
function bars(vals, labels, color, fmt = v => v) {
  const max = Math.max(1, ...vals), W = 330, H = 120, bw = W / vals.length;
  return `<svg class="chart" viewBox="0 0 ${W} ${H + 18}" style="height:auto">${vals.map((v, i) => {
    const h = v / max * H;
    return `<rect x="${i * bw + bw * .18}" y="${H - h}" width="${bw * .64}" height="${Math.max(h, v ? 2 : 0)}" rx="3" fill="${color}"/>${v && vals.length <= 12 ? `<text x="${i * bw + bw / 2}" y="${H - h - 3}" font-size="8" text-anchor="middle" fill="currentColor" opacity=".75">${fmt(v)}</text>` : ''}<text x="${i * bw + bw / 2}" y="${H + 13}" font-size="8.5" text-anchor="middle" fill="currentColor" opacity=".55">${labels[i]}</text>`;
  }).join('')}</svg>`;
}
function vReports() {
  if (!S.allDays) setTimeout(() => loadOlderDays(), 0);
  const tdy = parseYmd(today()), mode = S.repMode || 'year', Y = S.repYear || tdy.getFullYear(), M = S.repMonth ?? tdy.getMonth();
  const head = `<div class="page">${pageTop('Reports', 'more')}<div class="wrap"><div class="tabs">${[['year', 'Year'], ['month', 'Month'], ['review', 'Year in review']].map(([k, l]) => `<button class="${mode === k ? 'on' : ''}" data-act="repMode" data-arg="${k}">${l}</button>`).join('')}</div>`;
  const per = mode === 'month' ? `${MONL[M]} ${Y}` : `${Y}`;
  const navp = `<div class="dnav list" style="padding:6px"><button data-act="repMove" data-arg="-1">‹</button><b>${per}</b><button data-act="repMove" data-arg="1">›</button></div>`;
  const tile = (v, l) => `<div><b>${v}</b><span>${l}</span></div>`;
  const table = rows => `<div class="list">${rows.map(r => `<div class="row"><span class="t"><b>${esc(r[0])}</b></span><span class="r" style="color:var(--ink);font-weight:600">${r[1]}</span></div>`).join('')}</div>`;
  const box = (title, body) => `<div class="list" style="padding:14px"><b>${title}</b>${body}</div>`;
  if (mode === 'month') {
    const from = ymd(new Date(Y, M, 1)), dim = new Date(Y, M + 1, 0).getDate(), to = ymd(new Date(Y, M, dim)), s = periodStats(from, to);
    const ds = [...Array(dim)].map((_, i) => ymd(new Date(Y, M, i + 1))), lab = ds.map((d, i) => (i + 1) % 5 === 1 ? i + 1 : '');
    return head + navp + `<div class="list" style="padding:14px"><div class="stat rep">${tile(s.possible ? Math.round(s.prayed / s.possible * 100) + '%' : '–', 'prayed')}${tile(s.full, 'full days')}${tile(s.gym + '/' + s.gymDays, 'gym')}${tile(s.quranMin, 'Quran min')}</div></div>
    ${box('Prayers each day', bars(ds.map(d => d > today() ? 0 : prayedCount(d)), lab, '#7B4FE0'))}
    ${box('Quran minutes', bars(ds.map(d => quranMinutes(d)), lab, '#F0A43A'))}
    ${box('Sleep (hours)', bars(ds.map(d => +(day(d).sleep || 0)), lab, '#6A45C2', v => round(v, 1)))}
    ${box('Water (litres)', bars(ds.map(d => +(day(d).water || 0)), lab, '#3B82E8', v => round(v, 1)))}
    ${table([['Gym sessions', `${s.gym} of ${s.gymDays} gym days`], ['Cardio', `${s.cardio} min`], ['Quran pages read', s.pages], ...Object.entries(s.lang).map(([n, m]) => [n, m + ' min']), ['Qada made up', s.qadaMade], ['Average sleep', s.sleep.length ? avg(s.sleep) + ' h' : '–'], ['Average water', s.water.length ? avg(s.water) + ' L' : '–']])}</div></div>`;
  }
  const months = [...Array(12)].map((_, m) => periodStats(ymd(new Date(Y, m, 1)), ymd(new Date(Y, m + 1, 0))));
  const ml = MON.map(m => m[0]);
  if (mode === 'year') {
    let heat = '';
    for (let m = 0; m < 12; m++) {
      heat += `<div class="hm-row"><span>${MON[m]}</span>`;
      const dim = new Date(Y, m + 1, 0).getDate();
      for (let d = 1; d <= 31; d++) {
        if (d > dim) { heat += '<i class="hm-x"></i>'; continue; }
        const s = ymd(new Date(Y, m, d));
        heat += `<i class="${s > today() || s < (S.settings.startDate || today()) ? 'lvx' : 'lv' + prayedCount(s)}"></i>`;
      }
      heat += '</div>';
    }
    return head + navp + box(`Prayers · every day of ${Y}`, `<div class="hm mt">${heat}</div><p class="small muted mt">Green = all 5, red = none.</p>`)
      + box('Prayed each month (%)', bars(months.map(s => s.possible ? Math.round(s.prayed / s.possible * 100) : 0), ml, '#7B4FE0', v => v + '%'))
      + box('Gym sessions', bars(months.map(s => s.gym), ml, '#A0651A'))
      + box('Quran minutes', bars(months.map(s => s.quranMin), ml, '#F0A43A'))
      + langs().map(l => box(`${esc(l.data.name)} minutes`, bars(months.map(s => s.lang[l.data.name] || 0), ml, '#2E7A50'))).join('')
      + '</div></div>';
  }
  const s = periodStats(`${Y}-01-01`, `${Y}-12-31`);
  const best = months.map((m, i) => [i, m.possible ? m.prayed / m.possible : -1]).sort((a, b) => b[1] - a[1])[0];
  const rows = [['Prayers prayed', `${s.prayed} (${s.possible ? Math.round(s.prayed / s.possible * 100) : 0}%)`], ['Days with all 5 prayers', s.full], ['Best prayer streak', plural(s.bestStreak, 'day')], ['Qada made up', s.qadaMade], ['Gym sessions', s.gym], ['Cardio', `${s.cardio} min`], ['Quran', `${s.quranMin} min · ${s.pages} pages`], ['Quran completed', plural(items('khatam').filter(k => (k.data.date || '').startsWith(String(Y))).length, 'time')], ...Object.entries(s.lang).map(([n, m]) => [n, `${round(m / 60, 1)} hours`]), ['Average sleep', s.sleep.length ? avg(s.sleep) + ' h' : '–'], ['Average water', s.water.length ? avg(s.water) + ' L' : '–'], ['Best month for prayers', best && best[1] >= 0 ? MONL[best[0]] : '–']];
  return head + navp + `<div class="score" style="margin-top:12px">${ring(s.possible ? Math.round(s.prayed / s.possible * 100) : 0)}<div><h3>${Y} in review</h3><p>${plural(s.days, 'day')} tracked with Rise</p></div></div>${table(rows)}</div></div>`;
}

/* ---------- Faith hub ---------- */
function vFaith() {
  const ps = prayerState(), pd = prayerDay(), pc = prayedCount(pd), qc = qadaCounts(), qt = PR.reduce((a, p) => a + qc[p], 0);
  const ad = day(today()).azkar || {}, page = currentPage(), z = zakatDates();
  const fastsLeft = items('fast').reduce((a, f) => a + Math.max(0, f.data.total - f.data.done), 0), nazrOpen = items('nazr').filter(n => n.data.done < n.data.total).length;
  const tile = (v, ic, c, title, big, sub) => `<button class="card faith-t" data-act="go" data-arg="${v}">${icon(ic, c)}<div class="lbl">${title}</div><div class="big" style="font-size:22px">${big}</div><div class="small muted">${sub}</div></button>`;
  return `<div class="page">${pageTop('Faith')}<div class="wrap">
   <button class="prayer" data-act="go" data-arg="prayers"><small id="pc-label">${ps.inIqamah ? 'Iqamah in' : 'Next prayer'}</small><div class="n">${ps.inIqamah ? PN[ps.cur.p] + ' · Adhan ' + fmt12(timesFor(ps.cur.date)[ps.cur.p]) : PN[ps.next.p] + ' · ' + fmt12(timesFor(ps.next.date)[ps.next.p])}</div><div class="cd" id="pc-cd">--:--:--</div>
    <div class="pills">${PR.map(p => `<span class="${(ps.inIqamah ? ps.cur.p : ps.next.p) === p ? 'on' : (day(pd).prayers || {})[p] ? 'done' : ''}">${PN[p]}</span>`).join('')}</div></button>
   <div class="grid">
    ${tile('prayers', 'mosque', 'c2', 'Prayers', `${pc} <span>/5</span>`, qt ? `${qt} qada to make up` : 'No qada')}
    ${tile('azkar', 'beads', 'c3', 'Azkar', `${(ad.sabahDone ? 1 : 0) + (ad.masaDone ? 1 : 0)} <span>/2</span>`, `Morning ${ad.sabahDone ? '✓' : '–'} · Evening ${ad.masaDone ? '✓' : '–'}`)}
    ${tile('quran', 'book', 'c3', 'Quran', `${page} <span>/604</span>`, quranDone(today()) ? 'Today done ✓' : `Goal ${S.settings.quranGoal} min`)}
    ${tile('zakat', 'crescent', 'c1', 'Zakat', z?.first ? `${diffDays(today(), z.first)} <span>days</span>` : '–', z?.first ? fmtDate(z.first) : 'No date set')}
    ${tile('fasts', 'plate', 'c5', 'Fasts to make up', `${fastsLeft}`, fastsLeft ? 'remaining' : 'None owed')}
    ${tile('nazr', 'hand', 'c4', 'Nazr', `${nazrOpen}`, nazrOpen ? 'open' : 'All fulfilled')}
   </div></div></div>`;
}
function vTasks() {
  const hid = S.settings.hideCheck || [];
  return `<div class="page">${pageTop('Checklist', 'today')}<div class="wrap">
  <div class="h2">Show on Today's checklist</div><p class="muted small" style="margin:0 6px 8px">Turning something off only removes it from the checklist. It stays in its own section and keeps working as before.</p>
  <div class="list">${checkGroups().map(([k, ic, c, l]) => `<div class="row">${icon(ic, c)}<span class="t"><b style="font-weight:500">${esc(l)}</b></span><button class="toggle ${hid.includes(k) ? '' : 'on'}" data-act="toggleCheck" data-arg="${k}" aria-label="${esc(l)}"></button></div>`).join('')}</div>
  <div class="h2">My tasks</div>
  <div class="list">${items('task').length ? items('task').map(t => `<button class="row" data-act="sheetTask" data-arg="${t.id}">${icon('tasks', 'c1')}<span class="t"><b>${esc(t.data.title)}</b><span>${t.data.repeat === 'daily' ? 'Every day' : t.data.repeat === 'once' ? 'Once · ' + fmtDateY(t.data.date) : (t.data.weekdays || []).map(w => DOW[w]).join(', ')}</span></span>${I.chev}</button>`).join('') : '<div class="empty">No extra tasks yet</div>'}</div>
  <button class="btn sec2 add" data-act="sheetTask">Add task</button></div></div>`;
}

/* ---------- Settings ---------- */
function vSettings() {
  const st = S.settings, r = st.reminders, dates = Object.keys(S.times).sort(), lastT = dates.at(-1);
  const remRows = [['rel', 'Relationships (birthdays and follow-ups)'], ['relNeutral', 'Relationship notifications say only "Reminder"'], ['azkar', 'Morning azkar (after Fajr) and evening azkar (after Maghrib)'], ['custom', 'My reminders'], ['prayers', 'Prayer times (Adhan)'], ['gym', 'Gym'], ['quran', 'Quran'], ['languages', 'Languages'], ['study', 'Study sessions'], ['exams', 'Exams (3, 2 and 1 day before)'], ['assignments', 'Assignments (1 week and 5 days before)'], ['dates', 'Important dates (2 weeks and 1 week before)'], ['zakat', 'Zakat (1 month and 1 week before)'], ['body', 'Weekly body measurements'], ['import', 'Import next month of prayer times'], ['weekly', 'Friday weekly summary'], ['fasts', 'Fasts to make up']];
  const perm = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
  return `<div class="page">${pageTop('Settings', 'more')}<div class="wrap">
  <div class="h2">You</div><div class="list">
   <button class="row" data-act="sheetName"><span class="t"><b>Name</b><span>${esc(st.name)}</span></span>${I.chev}</button>
   <button class="row" data-act="sheetRelPin"><span class="t"><b>Relationships PIN</b><span>${S.settings.relPin ? 'On' : 'Off'}</span></span>${I.chev}</button>
   <div class="row"><span class="t"><b>Look</b><span>Automatic switches to night after Maghrib</span></span></div>
   <div class="wrapchips" style="padding:0 0 12px">${[['auto', 'Automatic'], ['light', 'Day'], ['dark', 'Night']].map(([k, l]) => `<button class="pick ${st.theme === k ? 'on' : ''}" data-act="theme" data-arg="${k}">${l}</button>`).join('')}</div></div>
  <div class="h2">Prayers</div><div class="list">
   <button class="row" data-act="go" data-arg="importTimes"><span class="t"><b>Import prayer times</b><span>${lastT ? 'Awqaf times saved until ' + fmtDateY(lastT) : 'No Awqaf times yet · using estimated times'}</span></span>${I.chev}</button>
   <button class="row" data-act="sheetIqamah"><span class="t"><b>Iqamah times</b><span>${PR.map(p => `${PN[p]} ${st.iqamah[p]}`).join(' · ')} min</span></span>${I.chev}</button>
   <div class="row"><span class="t"><b>Hijri date adjustment</b><span>${hijriText(today())}</span></span><div class="stepper"><button data-act="hijriAdj" data-arg="-1">−</button><b style="min-width:30px;font-size:16px">${st.hijriAdjust > 0 ? '+' : ''}${st.hijriAdjust}</b><button data-act="hijriAdj" data-arg="1">+</button></div></div>
   <button class="row" data-act="sheetStart"><span class="t"><b>Count missed prayers from</b><span>${st.startDate ? fmtDateY(st.startDate) : '–'}</span></span>${I.chev}</button></div>
  <div class="h2">Goals and times</div><div class="list">
   <button class="row" data-act="sheetGymTimes"><span class="t"><b>Gym days and times</b><span>${st.gymDays.map(d => `${DOW[d]} ${fmt12(st.gymTimes[d])}`).join(' · ')}</span></span>${I.chev}</button>
   <button class="row" data-act="sheetQuranGoal"><span class="t"><b>Quran</b><span>${st.quranGoal} min a day · reminder ${fmt12(st.quranTime)}</span></span>${I.chev}</button>
   <button class="row" data-act="go" data-arg="langs"><span class="t"><b>Languages</b><span>${langs().map(l => l.data.name).join(', ') || 'None'}</span></span>${I.chev}</button>
   <button class="row" data-act="sheetWaterGoal"><span class="t"><b>Water goal</b><span>${st.waterGoal} L a day</span></span>${I.chev}</button>
   <button class="row" data-act="sheetBodyRem"><span class="t"><b>Body measurements reminder</b><span>${DOWL[st.bodyDay]} at ${fmt12(st.bodyTime)}</span></span>${I.chev}</button>
   <button class="row" data-act="sheetRemTime"><span class="t"><b>Morning reminder time</b><span>${fmt12(st.remindTime)} · for exams, assignments, dates and zakat</span></span>${I.chev}</button></div>
  <div class="h2">Notifications</div><div class="list" style="padding:12px">
   ${perm === 'granted' ? (S.pushOk === false ? '<p class="small"><b style="color:var(--danger)">This device is not connected.</b> Notifications are allowed, but they cannot reach it. Tap Reconnect.</p><button class="btn full mt" data-act="reconnectPush">Reconnect notifications</button>' : '<p class="small"><b>Notifications are on</b> for this phone.</p>') : perm === 'unsupported' ? '<p class="small">To get notifications on iPhone, open Rise from your Home Screen (Share → Add to Home Screen), then come back here.</p>' : '<button class="btn full" data-act="enablePush">Turn on notifications</button>'}
   ${perm === 'granted' ? '<button class="link mt" data-act="testPush">Send a test notification</button>' + (S.pushOk === false ? '' : '<p class="small muted mt">Not arriving? <button class="link" data-act="reconnectPush">Reconnect notifications</button></p>') : ''}
   <div class="mt">${remRows.map(([k, l]) => `<div class="row"><span class="t"><b style="font-weight:400">${l}</b></span><button class="toggle ${r[k] ? 'on' : ''}" data-act="toggleRem" data-arg="${k}" aria-label="${l}"></button></div>`).join('')}</div></div>
  <div class="h2">App</div><div class="list">
   <button class="row" data-act="updateApp"><span class="t"><b>Check for updates</b><span>Version ${APP_VERSION} · get the newest version of Rise</span></span>${I.chev}</button></div>
  <div class="h2">Your data</div><div class="list">
   ${failedList().length ? `<button class="row" data-act="sheetFailed"><span class="t"><b style="color:var(--danger)">Changes not saved</b><span>${plural(failedList().length, 'change')} · tap to see and try again</span></span>${I.chev}</button>` : ''}
   <button class="row" data-act="backup"><span class="t"><b>Backup</b><span>Save all your data to a file</span></span>${I.chev}</button>
   <button class="row" data-act="signOut"><span class="t"><b style="color:var(--danger)">Sign out</b><span>${esc(S.user.email)}</span></span></button></div>
  <p class="small muted center mt2">Rise · made for ${esc(st.name)}</p>
  </div></div>`;
}

/* ---------- Import prayer times ---------- */
let importPreview = null;
function parseImport(text) {
  const rows = [], errors = []; let anchor = null;
  for (const raw of text.split(/\n+/)) {
    const line = raw.trim(); if (!line) continue;
    const hm = line.match(/hijri[:\s]+(\d{1,2})\s+([A-Za-z\- ']+?)\s+(\d{4})/i);
    if (hm) { const name = hm[2].trim().toLowerCase().replace(/[^a-z]/g, ''); const idx = HM.findIndex(m => m.toLowerCase().replace(/[^a-z]/g, '') === name); if (idx >= 0) anchor = { d: +hm[1], m: idx + 1, y: +hm[3] }; continue; }
    let date = null, m;
    if ((m = line.match(/(\d{4})-(\d{1,2})-(\d{1,2})/))) date = `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    else if ((m = line.match(/^(\d{1,2})[\s\/.\-]+(\d{1,2})[\s\/.\-]+(\d{4})/))) date = `${m[3]}-${pad(m[2])}-${pad(m[1])}`;
    const rest = m ? line.slice(m.index + m[0].length) : line;
    const ts = [...rest.matchAll(/(\d{1,2}):(\d{2})/g)].map(x => `${pad(x[1])}:${x[2]}`);
    if (!date || ts.length < 6) { errors.push(line); continue; }
    let [fajr, sunrise, dhuhr, asr, maghrib, isha] = ts;
    const fix = (t, minH) => { let [h, mm] = t.split(':').map(Number); if (h < minH) h += 12; return `${pad(h)}:${pad(mm)}`; };
    dhuhr = fix(dhuhr, 10); asr = fix(asr, 12); maghrib = fix(maghrib, 12); isha = fix(isha, 12);
    const ok = toMin(fajr) < toMin(sunrise) && toMin(sunrise) < toMin(dhuhr) && toMin(dhuhr) < toMin(asr) && toMin(asr) < toMin(maghrib) && toMin(maghrib) < toMin(isha);
    if (!ok || isNaN(parseYmd(date))) { errors.push(line); continue; }
    rows.push({ day: date, fajr, sunrise, dhuhr, asr, maghrib, isha });
  }
  rows.sort((a, b) => a.day < b.day ? -1 : 1);
  return { rows, errors, anchor };
}
function vImport() {
  const pv = importPreview;
  return `<div class="page">${pageTop('Import prayer times', 'settings')}<div class="wrap">
  <div class="list" style="padding:14px"><p class="small">1. Send Claude a screenshot of the Awqaf monthly table (Sharjah).<br>2. Copy the text Claude sends back.<br>3. Paste it below, tap <b>Check</b>, then <b>Save</b>.</p>
   <textarea class="inp mt" id="imp-text" rows="8" placeholder="03 10 2026 04:54 06:08 12:10 15:31 18:06 19:19">${esc(pv?.text || '')}</textarea>
   <button class="btn full mt" data-act="impCheck">Check</button></div>
  ${pv ? `<div class="list" style="padding:12px">${pv.rows.length ? `<p class="small"><b>${pv.rows.length} days</b> from ${fmtDateY(pv.rows[0].day)} to ${fmtDateY(pv.rows.at(-1).day)}${pv.anchor ? ` · Hijri: ${pv.anchor.d} ${HM[pv.anchor.m - 1]} ${pv.anchor.y}` : ''}</p>
   <table class="imp"><tr><th>Day</th><th>Fajr</th><th>Sunrise</th><th>Dhuhr</th><th>Asr</th><th>Maghrib</th><th>Isha</th></tr>${pv.rows.map(r => `<tr><td>${parseYmd(r.day).getDate()} ${MON[parseYmd(r.day).getMonth()]}</td><td>${r.fajr}</td><td>${r.sunrise}</td><td>${r.dhuhr}</td><td>${r.asr}</td><td>${r.maghrib}</td><td>${r.isha}</td></tr>`).join('')}</table>` : ''}
   ${pv.errors.length ? `<p class="err">${plural(pv.errors.length, 'line')} could not be read: ${esc(pv.errors.slice(0, 3).join(' | '))}</p>` : ''}
   ${pv.rows.length ? '<button class="btn full mt" data-act="impSave">Save these times</button>' : ''}</div>` : ''}
  </div></div>`;
}

/* ================= MOVIES ================= */
// Movies and series to watch. Each one is an item of kind 'movie'. Screenshots are shrunk on the phone and kept
// in the private 'rise-movies' storage folder (see rise-movies.sql); entries saved from the inbox have inbox: true.
const MV_GENRES = ['Action', 'Adventure', 'Animation', 'Comedy', 'Crime', 'Documentary', 'Drama', 'Family', 'Fantasy', 'Heist', 'History', 'Horror', 'Mystery', 'Romance', 'Sci-fi', 'Thriller', 'War'];
const MV_ST = [['want', 'Want to watch'], ['watching', 'Watching'], ['watched', 'Watched']];
const MV_WHERE = ['Instagram', 'TikTok', 'YouTube', 'Friend', 'Netflix', 'Shahid', 'OSN+', 'Prime Video', 'Disney+', 'Apple TV+'];
const movies = () => items('movie').filter(m => !m.data.inbox);
const mvInbox = () => items('movie').filter(m => m.data.inbox).sort((a, b) => a.created_at < b.created_at ? 1 : -1);
const mvTypeTxt = t => t === 'series' ? 'Series' : 'Movie';
const mvStars = r => r ? `<span class="mv-stars">${'★'.repeat(r)}<i>${'★'.repeat(5 - r)}</i></span>` : '';
function mvAllGenres() { // the usual genres first, then any you added yourself
  const extra = new Set(); for (const m of items('movie')) for (const g of m.data.genres || []) if (!MV_GENRES.includes(g)) extra.add(g);
  return [...MV_GENRES, ...[...extra].sort()];
}
function mvMatch(m) { const t = S.mvType || 'all', gs = S.mvGenres || []; return (t === 'all' || (m.data.type || 'movie') === t) && (!gs.length || (m.data.genres || []).some(g => gs.includes(g))); }

/* ---------- screenshots ---------- */
const SHOT = {}, SHOT_P = {}; // path -> picture ready to show
let MVS = null; // screenshot chosen in the open sheet: { blob, url } or { removed: true }
async function shotUrl(path) {
  if (SHOT[path]) return SHOT[path];
  if (SHOT_P[path]) return SHOT_P[path];
  return (SHOT_P[path] = (async () => {
    let blob = null; const key = 'https://rise.local/shots/' + path;
    try { const c = await caches.open('rise-shots'), hit = await c.match(key); if (hit) blob = await hit.blob(); } catch { }
    if (!blob) { const { data, error } = await sb.storage.from('rise-movies').download(path); if (error) { delete SHOT_P[path]; throw error; } blob = data; try { const c = await caches.open('rise-shots'); await c.put(key, new Response(blob, { headers: { 'content-type': 'image/jpeg' } })); } catch { } }
    return (SHOT[path] = URL.createObjectURL(blob));
  })());
}
const shotImg = path => `<img data-shot="${esc(path)}" ${SHOT[path] ? `src="${SHOT[path]}"` : ''} alt="">`;
function hydrateShots() {
  for (const im of $$('img[data-shot]')) { if (im.getAttribute('src')) continue; const p = im.dataset.shot;
    shotUrl(p).then(u => { for (const x of $$('img[data-shot]')) if (x.dataset.shot === p && !x.getAttribute('src')) x.src = u; }).catch(() => { }); }
}
function shrinkShot(file) { // keeps screenshots small: at most 640 px wide, saved as a light JPEG
  return new Promise((res, rej) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => {
    const k = Math.min(1, 640 / im.width, 1500 / im.height), w = Math.round(im.width * k), h = Math.round(im.height * k), c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(im, 0, 0, w, h); URL.revokeObjectURL(u); c.toBlob(b => b ? res(b) : rej(new Error('shrink')), 'image/jpeg', 0.72); }; im.onerror = e => { URL.revokeObjectURL(u); rej(e); }; im.src = u; });
}
async function mvApplyShot(data, oldPath, act) { // uploads a newly chosen screenshot; false if it could not be saved
  if (MVS?.removed) data.shot = '';
  if (MVS?.blob) {
    const btn = $(`#sheet-root [data-act="${act}"]`); if (btn) { btn.disabled = true; btn.textContent = 'Uploading…'; }
    const path = `${S.user.id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}.jpg`;
    const { error } = await sb.storage.from('rise-movies').upload(path, MVS.blob, { contentType: 'image/jpeg', upsert: false });
    if (error) { if (btn) { btn.disabled = false; btn.textContent = 'Save'; } console.warn(error); toast(/bucket|not found/i.test(error.message || '') ? 'Screenshots need one setup step first (rise-movies.sql)' : S.online ? "Couldn't upload the screenshot" : "You're offline · screenshots can be added when you're online"); return false; }
    try { const c = await caches.open('rise-shots'); await c.put('https://rise.local/shots/' + path, new Response(MVS.blob, { headers: { 'content-type': 'image/jpeg' } })); } catch { }
    SHOT[path] = MVS.url; data.shot = path;
  }
  if (oldPath && oldPath !== data.shot) sb.storage.from('rise-movies').remove([oldPath]).catch(() => { });
  return true;
}
function mvShotBox(path) {
  const cur = MVS?.url ? `<button type="button" class="mv-prev" data-act="mvViewNew"><img src="${MVS.url}" alt=""></button>` : path && !MVS?.removed ? `<button type="button" class="mv-prev" data-act="mvView" data-arg="${esc(path)}">${shotImg(path)}</button>` : '';
  return `${cur ? `<div class="hstack" style="align-items:flex-end">${cur}<button type="button" class="link" data-act="mvShotDel">Remove screenshot</button></div>` : ''}
  <input type="file" accept="image/*" data-on="mvFile" ${cur ? 'style="margin-top:10px"' : ''}><div class="small muted" style="margin-top:4px">It is made smaller before uploading to save space.</div>`;
}
function mvRefreshShot() { const b = $('#mv-shot-box'); if (b) { b.innerHTML = mvShotBox(b.dataset.path); hydrateShots(); } }

/* ---------- screen ---------- */
function vMovies() {
  const tab = S.mvTab || 'want', type = S.mvType || 'all', gs = S.mvGenres || [], all = movies(), inbox = mvInbox();
  const inTab = s => all.filter(m => (m.data.status || 'want') === s && mvMatch(m));
  const sorters = { want: (a, b) => a.created_at < b.created_at ? 1 : -1, watching: (a, b) => (b.data.updated || '') > (a.data.updated || '') ? 1 : -1, watched: (a, b) => (b.data.watchedAt || '') + (b.data.updated || '') > (a.data.watchedAt || '') + (a.data.updated || '') ? 1 : -1 };
  const L = inTab(tab).sort(sorters[tab]), wantN = inTab('want').length;
  const used = mvAllGenres().filter(g => gs.includes(g) || all.some(m => (m.data.genres || []).includes(g)));
  const thumb = m => `<span class="mv-th">${m.data.shot ? shotImg(m.data.shot) : I.film}</span>`;
  const row = m => { const d = m.data, ser = d.type === 'series';
    const line2 = [mvTypeTxt(d.type), (d.genres || []).join(', '), d.src].filter(Boolean).join(' · ');
    const line3 = d.status === 'watched' ? `${mvStars(d.rating)}${d.review ? ' ' + esc(d.review) : ''}` : ser && (d.season || d.ep) ? `Stopped at season ${d.season || 1} · episode ${d.ep || 0}` : d.note ? esc(d.note) : '';
    return `<div class="row">${thumb(m)}<button class="t" style="text-align:left" data-act="sheetMovie" data-arg="${m.id}"><b>${esc(d.title)}</b><span>${esc(line2)}</span>${line3 ? `<span>${line3}</span>` : ''}</button>${d.status === 'watching' && ser ? `<button class="btn sm sec2" data-act="mvEp" data-arg="${m.id}">+1 ep</button>` : ''}</div>`; };
  const empty = { want: 'Nothing here yet. Add a movie or turn a screenshot into an entry.', watching: 'Nothing you are watching right now', watched: 'Movies and series you finish will appear here' }[tab];
  return `<div class="page">${pageTop('Movies', 'more')}<div class="wrap">
  <div class="two"><button class="btn" data-act="sheetMvInbox">${I.plus.replace('<svg', '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"')}Screenshot</button><button class="btn sec2" data-act="sheetMovie">Add entry</button></div>
  ${inbox.length ? `<div class="h2">Inbox · ${inbox.length}</div><div class="list">${inbox.map(m => `<button class="row" data-act="sheetMovie" data-arg="${m.id}">${thumb(m)}<span class="t"><b>${esc(m.data.note || 'Screenshot')}</b><span>Saved ${fmtDate(m.created_at.slice(0, 10))} · tap to turn it into an entry</span></span>${I.chev}</button>`).join('')}</div>` : ''}
  <div class="h2">My list</div>
  <div class="tabs mt" style="margin-bottom:8px">${[['all', 'All'], ['movie', 'Movies'], ['series', 'Series']].map(([k, l]) => `<button class="${type === k ? 'on' : ''}" data-act="mvType" data-arg="${k}">${l}</button>`).join('')}</div>
  ${used.length ? `<div class="wrapchips mv-gen">${used.map(g => `<button class="pick ${gs.includes(g) ? 'on' : ''}" data-act="mvGenre" data-arg="${esc(g)}">${esc(g)}</button>`).join('')}${gs.length ? '<button class="link" data-act="mvClear">Clear</button>' : ''}</div>` : ''}
  <button class="btn full mt" data-act="mvPick" ${wantN ? '' : 'disabled style="opacity:.5"'}>${I.dice.replace('<svg', '<svg width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"')}Pick one for me</button>
  <p class="small muted center" style="margin-top:6px">${wantN ? `Chooses from ${plural(wantN, 'title')} in Want to watch${type !== 'all' || gs.length ? ' that match your filters' : ''}` : 'Add something to Want to watch first'}</p>
  <div class="tabs mv-st mt">${MV_ST.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="mvTab" data-arg="${k}">${l}<small>${inTab(k).length}</small></button>`).join('')}</div>
  <div class="list" style="margin-top:0">${L.length ? L.map(row).join('') : `<div class="empty">${type !== 'all' || gs.length ? 'Nothing matches these filters' : empty}</div>`}</div>
  </div></div>`;
}

/* ---------- sheets and actions ---------- */
const MV_ACT = {
  sheetMvInbox() {
    MVS = null;
    openSheet(`<h2>Add screenshot</h2><p class="small muted">Save it now and sort it out later.</p>
    ${fld('Screenshot', '<div id="mv-shot-box" data-path="">' + mvShotBox('') + '</div>')}
    ${fld('Note', inp('note', '', 'text', 'placeholder="e.g. Instagram heist reel"'))}
    <div class="actions"><button class="btn" data-act="saveMvInbox">Save to inbox</button></div>`);
  },
  async saveMvInbox() {
    const note = val('note'); if (!MVS?.blob && !note) return toast('Choose a screenshot or write a note');
    const data = { inbox: true, note, shot: '', type: 'movie', genres: [], status: 'want', updated: new Date().toISOString() };
    if (!await mvApplyShot(data, '', 'saveMvInbox')) return;
    addItem('movie', data); MVS = null; done('Saved to your inbox');
  },
  sheetMovie(id) {
    const m = id ? item(id) : null, d = m?.data || {}, type = d.type || 'movie', st = d.status || 'want', r = +d.rating || 0;
    const gl = mvAllGenres().map(g => [esc(g), esc(g)]), srcs = [...new Set([...MV_WHERE, ...items('movie').map(x => x.data.src).filter(Boolean)])];
    MVS = null;
    openSheet(`<h2>${d.inbox ? 'Turn into entry' : m ? 'Edit' : 'Add movie or series'}</h2><div id="mvmode" data-type="${type}" data-st="${st}">
    ${fld('Title', inp('title', d.title || '', 'text', 'placeholder="e.g. Money Heist"'))}
    ${fld('Movie or series', picks('mvtype', [['movie', 'Movie'], ['series', 'Series']], [type], false))}
    ${fld('Genres (pick one or more)', picks('mvg', gl, (d.genres || []).map(esc)) + inp('newg', '', 'text', 'placeholder="Another genre? Type it here" style="margin-top:8px"'))}
    ${fld('Where I saw it', inp('src', d.src || '', 'text', 'list="mv-src" placeholder="e.g. Instagram reel"') + `<datalist id="mv-src">${srcs.map(s => `<option value="${esc(s)}">`).join('')}</datalist>`)}
    ${fld('Note', `<textarea name="note" rows="2" style="min-height:64px">${esc(d.note || '')}</textarea>`)}
    ${fld('Screenshot (optional)', `<div id="mv-shot-box" data-path="${esc(d.shot || '')}">${mvShotBox(d.shot || '')}</div>`)}
    ${fld('Status', picks('mvst', MV_ST, [st], false))}
    <div class="only-series"><div class="two">${fld('Stopped at season', inp('season', d.season ?? '', 'number', 'min="1" inputmode="numeric" placeholder="1"'))}${fld('Episode', inp('ep', d.ep ?? '', 'number', 'min="0" inputmode="numeric" placeholder="0"'))}</div></div>
    <div class="only-watched">${fld('My rating', `<div class="stars">${[1, 2, 3, 4, 5].map(i => `<button type="button" class="star ${i <= r ? 'lit' : ''} ${i === r ? 'on' : ''}" data-pick="mvrate" data-multi="0" data-v="${i}" aria-label="${i} out of 5">★</button>`).join('')}</div>`)}
    ${fld('Short review', inp('review', d.review || '', 'text', 'placeholder="One line about it"'))}</div>
    </div>${saveBtns('saveMovie', id || '', id ? 'delMovie' : '')}`);
  },
  async saveMovie(id) {
    const title = val('title'); if (!need(title, 'Enter the title')) return;
    const old = id ? item(id) : null, od = old?.data || {}, all = mvAllGenres();
    const extra = val('newg').split(',').map(s => s.trim()).filter(Boolean).map(s => all.find(g => g.toLowerCase() === s.toLowerCase()) || s[0].toUpperCase() + s.slice(1));
    const type = picked('mvtype')[0] || 'movie', status = picked('mvst')[0] || 'want';
    const data = { ...od, inbox: false, title, type, genres: [...new Set([...picked('mvg'), ...extra])], src: val('src'), note: val('note'), status,
      season: type === 'series' ? num('season') : null, ep: type === 'series' ? num('ep') : null, rating: +picked('mvrate')[0] || null, review: val('review'), updated: new Date().toISOString() };
    if (status === 'watched' && od.status !== 'watched') data.watchedAt = today();
    if (!await mvApplyShot(data, od.shot || '', 'saveMovie')) return;
    id ? updItem(id, data) : addItem('movie', data); MVS = null;
    if (!od.status || od.inbox || od.status !== status) S.mvTab = status;
    done(od.inbox ? 'Added to your list' : id ? 'Saved' : 'Added');
  },
  delMovie(id) {
    const path = item(id)?.data.shot; closeSheet(); deleteWithUndo(id, 'Deleted'); render();
    if (path) setTimeout(() => { if (!item(id)) sb.storage.from('rise-movies').remove([path]).catch(() => { }); }, 9000);
  },
  mvShotDel() { MVS = { removed: true }; mvRefreshShot(); },
  mvView(path) { shotUrl(path).then(openViewer).catch(() => toast(S.online ? "Couldn't load the screenshot" : 'Connect to the internet once to see this screenshot')); },
  mvViewNew() { if (MVS?.url) openViewer(MVS.url); },
  mvTab(k) { S.mvTab = k; render(); },
  mvType(k) { S.mvType = k; render(); },
  mvGenre(g) { const gs = S.mvGenres || []; S.mvGenres = gs.includes(g) ? gs.filter(x => x !== g) : [...gs, g]; render(); },
  mvClear() { S.mvGenres = []; render(); },
  mvEp(id) { const d = item(id).data, s = d.season || 1, e = (d.ep || 0) + 1; updItem(id, { season: s, ep: e, updated: new Date().toISOString() }); render(); toast(`Now at season ${s} · episode ${e}`); },
  mvPick(last) {
    const pool = movies().filter(m => (m.data.status || 'want') === 'want' && mvMatch(m));
    if (!pool.length) return toast('Nothing in Want to watch matches your filters');
    const choices = pool.length > 1 ? pool.filter(m => m.id !== last) : pool, m = choices[Math.floor(Math.random() * choices.length)], d = m.data;
    openSheet(`<h2>Watch this</h2><div class="mv-pick">${d.shot ? `<button class="mv-big" data-act="mvView" data-arg="${esc(d.shot)}">${shotImg(d.shot)}</button>` : ''}
    <div class="center"><div style="font-size:24px;font-weight:600;margin-top:10px">${esc(d.title)}</div><div class="small muted" style="margin-top:4px">${esc([mvTypeTxt(d.type), (d.genres || []).join(', '), d.src].filter(Boolean).join(' · '))}</div>${d.note ? `<p class="mt">${esc(d.note)}</p>` : ''}</div></div>
    <p class="small muted center mt">Picked from ${plural(pool.length, 'title')}</p>
    <div class="actions">${pool.length > 1 ? `<button class="btn sec2" data-act="mvPick" data-arg="${m.id}">Pick again</button>` : ''}<button class="btn" data-act="mvStart" data-arg="${m.id}">Start watching</button></div>`);
  },
  mvStart(id) { const d = item(id).data; updItem(id, { status: 'watching', updated: new Date().toISOString(), ...(d.type === 'series' && !d.season ? { season: 1, ep: 0 } : {}) }); S.mvTab = 'watching'; done('Enjoy! Moved to Watching'); }
};
const MV_ON = {
  async mvFile(el) { const f = el.files && el.files[0]; if (!f) return;
    try { const blob = await shrinkShot(f); if (MVS?.url) URL.revokeObjectURL(MVS.url); MVS = { blob, url: URL.createObjectURL(blob) }; mvRefreshShot(); }
    catch (e) { console.warn(e); toast("Couldn't open that picture"); } }
};

/* ================= SHEETS ================= */
const REL_SHEETS = ['sheetPerson', 'sheetRelEvent', 'sheetRelFu'];
function openSheet(html) { $('#sheet-root').hidden = false; $('#sheet-root').dataset.rel = ''; $('#sheet-root').innerHTML = `<div class="sheet-bg" data-act="closeBg"><div class="sheet" role="dialog"><div class="grab"></div>${html}</div></div>`; hydrateShots(); }
function closeSheet() { if (isRecording()) stopRecording(); stopPlayback(); PH = null; MVS = null; $('#sheet-root').innerHTML = ''; $('#sheet-root').hidden = false; }
const val = n => { const el = $(`#sheet-root [name="${n}"]`); return el ? el.value.trim() : ''; };
const num = n => { const v = val(n); return v === '' ? null : +v; };
const picked = n => $$(`#sheet-root [data-pick="${n}"].on`).map(b => b.dataset.v);
// a real label only where there is one box to fill in; around buttons it would press the first button when the title is tapped
const fld = (label, inner) => /<button|mv-shot-box/.test(inner) ? `<div class="f" role="group"><span>${label}</span>${inner}</div>` : `<label class="f"><span>${label}</span>${inner}</label>`;
const inp = (name, value = '', type = 'text', extra = '') => `<input name="${name}" type="${type}" value="${esc(value ?? '')}" ${extra}>`;
const picks = (name, opts, sel, multi = true) => `<div class="wrapchips">${opts.map(([v, l]) => `<button type="button" class="pick ${sel.includes(String(v)) ? 'on' : ''}" data-pick="${name}" data-multi="${multi ? 1 : 0}" data-v="${v}">${l}</button>`).join('')}</div>`;
const saveBtns = (act, arg = '', delAct = '') => `<div class="actions">${delAct ? `<button class="btn danger" data-act="${delAct}" data-arg="${arg}">Delete</button>` : ''}<button class="btn" data-act="${act}" data-arg="${arg}">Save</button></div>`;
const weekdayOpts = [0, 1, 2, 3, 4, 5, 6].map(i => [i, DOW[i]]);

const SHEETS = {
  sheetGym(date) {
    const g = day(date).gym || {};
    openSheet(`<h2>Gym · ${fmtDate(date)}</h2>${picks('status', [['went', 'Went'], ['skipped', "Didn't go"]], [g.status || ''], false)}
    ${fld('What did you train?', picks('trained', TRAINED.map(x => [x, x]), g.trained || []))}${fld('Note', inp('note', g.note, 'text', 'placeholder="Optional"'))}${saveBtns('saveGym', date)}`);
  },
  sheetQuran(arg) {
    const [date, id] = arg.split('|'); const q = id ? item(id) : null, last = quranLast();
    const page = q ? q.data.page : last ? last.data.page : '', sur = q ? q.data.surah : last ? last.data.surah : 0;
    openSheet(`<h2>${q ? 'Edit reading' : 'Log Quran reading'}</h2><p class="small muted">Where did you stop?</p>
    <div class="two">${fld('Page', inp('page', page, 'number', 'min="1" max="604" inputmode="numeric" data-on="pageSurah"'))}${fld('Ayah', inp('ayah', q?.data.ayah ?? '', 'number', 'min="1" inputmode="numeric"'))}</div>
    ${fld('Surah', `<select name="surah">${SURAH.map((s, i) => `<option value="${i}" ${i === +sur ? 'selected' : ''}>${i + 1}. ${s}</option>`).join('')}</select>`)}
    <div class="two">${fld('Minutes read', inp('minutes', q?.data.minutes ?? '', 'number', 'inputmode="numeric" placeholder="Optional"'))}${fld('Date', inp('date', q?.data.date || date, 'date'))}</div>
    ${saveBtns('saveQuran', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetQuranGoal() { openSheet(`<h2>Quran goal</h2><div class="two">${fld('Minutes a day', inp('goal', S.settings.quranGoal, 'number', 'inputmode="numeric"'))}${fld('Reminder', inp('time', S.settings.quranTime, 'time'))}</div>${saveBtns('saveQuranGoal')}`); },
  sheetLangLog(id) {
    const l = item(id); if (!l) return; const m = langMinutes(id, today());
    const logs = items('langlog').filter(x => x.data.langId === id).slice(-5).reverse();
    openSheet(`<h2>${esc(l.data.name)}</h2><p class="small muted">${m} of ${l.data.minutes} min today · ${langStreak(l)}-day streak</p>
    <div class="two">${fld('Minutes', inp('minutes', l.data.minutes, 'number', 'inputmode="numeric"'))}${fld('Date', inp('date', today(), 'date'))}</div>${fld('Note', inp('note', '', 'text', 'placeholder="e.g. Lesson 12, 10 new words"'))}
    ${saveBtns('saveLangLog', id)}${logs.length ? `<div class="h2">Recent</div><div class="list">${logs.map(x => `<div class="row"><span class="t"><b>${x.data.minutes} min</b><span>${fmtDateY(x.data.date)}${x.data.note ? ' · ' + esc(x.data.note) : ''}</span></span><button class="link" data-act="delItemAct" data-arg="${x.id}">Delete</button></div>`).join('')}</div>` : ''}
    <button class="link mt" data-act="sheetLang" data-arg="${id}">Change daily time or reminder</button>`);
  },
  sheetLang(id) {
    const l = id ? item(id) : null;
    openSheet(`<h2>${l ? 'Edit language' : 'Add language'}</h2>${fld('Language', inp('name', l?.data.name || '', 'text', 'placeholder="e.g. High Valyrian"'))}
    <div class="two">${fld('Daily time (min)', inp('minutes', l?.data.minutes || 20, 'number', 'inputmode="numeric"'))}${fld('Reminder', inp('time', l?.data.time || '20:00', 'time'))}</div>
    ${fld('Icon', picks('icon', [['dragon', 'Dragon'], ['lang', 'Letters']], [l?.data.icon || 'lang'], false))}
    ${l ? fld('Status', picks('active', [['1', 'Active'], ['0', 'Paused']], [l.data.active === false ? '0' : '1'], false)) : ''}
    ${saveBtns('saveLang', id || '', id ? 'delLang' : '')}`);
  },
  sheetCardio(date) {
    const L = day(date).cardio || [];
    openSheet(`<h2>Cardio · ${fmtDate(date)}</h2>${fld('Type', picks('type', [['Walk', 'Walk'], ['Bike', 'Bike'], ['Other', 'Other']], ['Walk'], false))}
    <div class="two">${fld('Minutes', inp('min', '', 'number', 'inputmode="numeric"'))}${fld('Incline', inp('incline', '', 'number', 'inputmode="decimal" placeholder="Optional"'))}</div>${saveBtns('saveCardio', date)}
    ${L.length ? `<div class="h2">Today</div><div class="list">${L.map((c, i) => `<div class="row"><span class="t"><b>${c.type} · ${c.min} min</b><span>${c.incline ? 'Incline ' + c.incline : ''}</span></span><button class="link" data-act="delCardio" data-arg="${date}|${i}">Delete</button></div>`).join('')}</div>` : ''}`);
  },
  sheetSleep(date) { const s = day(date).sleep; openSheet(`<h2>Sleep · ${fmtDate(date)}</h2>${fld('Hours slept', inp('sleep', s ?? '', 'number', 'step="0.5" inputmode="decimal" placeholder="e.g. 7.5"'))}${saveBtns('saveSleep', date)}`); },
  sheetWater(date) {
    const w = round(day(date).water || 0);
    openSheet(`<h2>Water · ${fmtDate(date)}</h2><div class="center"><div class="big-num">${w} L</div><p class="muted">Goal ${S.settings.waterGoal} L</p></div>
    <div class="three mt">${[0.25, 0.5, 1].map(x => `<button class="btn sec2" data-act="addWater" data-arg="${date}|${x}">+${x} L</button>`).join('')}</div>
    <div class="two mt"><button class="btn sec2" data-act="addWater" data-arg="${date}|-0.25">−0.25 L</button><button class="btn sec2" data-act="addWater" data-arg="${date}|reset">Reset</button></div>`);
  },
  sheetExam(id) {
    const e = id ? item(id) : null;
    openSheet(`<h2>${e ? 'Edit exam' : 'Add exam'}</h2>${fld('Subject', inp('subject', e?.data.subject || ''))}${fld('Type', picks('type', [['Quiz', 'Quiz'], ['Midterm', 'Midterm'], ['Final', 'Final']], [e?.data.type || 'Quiz'], false))}
    <div class="two">${fld('Date', inp('date', e?.data.date || '', 'date'))}${fld('Time', inp('time', e?.data.time || '', 'time'))}</div>${fld('Chapters included', inp('chapters', e?.data.chapters || '', 'text', 'placeholder="e.g. Ch. 1–5"'))}
    ${saveBtns('saveExam', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetExamImport() {
    const sample = ['Economics of Money & Banking | 2026-12-05 | 08:00 | Final', 'Population Economics | 2026-12-08 | 08:00 | Final', 'Islamic Economics | 2026-12-10 | 13:00 | Final', 'Economics of Public Finance | 2026-12-12 | 10:30 | Final', 'Intr. to Islamic Jurisprudence | 2026-12-13 | 13:00 | Final'];
    const have = new Set(items('exam').map(e => (e.data.subject || '').toLowerCase() + '|' + e.data.date));
    const todo = sample.filter(l => { const [s, d] = l.split('|').map(x => x.trim()); return !have.has(s.toLowerCase() + '|' + d); }).join('\n');
    openSheet(`<h2>Import exams</h2><p class="small muted" style="margin:0 2px 8px">One exam per line: Subject | Date (year-month-day) | Time (24h) | Type. Exams already in Rise are skipped.</p>${fld('Exams', `<textarea name="lines" rows="9" style="min-height:190px" placeholder="Example: Subject | 2027-01-15 | 09:00 | Midterm">${esc(todo)}</textarea>`)}<div class="actions"><button class="btn" data-act="saveExamImport">Import</button></div>`);
  },
  saveExamImport() {
    const have = new Set(items('exam').map(e => (e.data.subject || '').toLowerCase() + '|' + e.data.date));
    let added = 0, skipped = 0, bad = 0;
    for (const line of val('lines').split('\n')) {
      if (!line.trim()) continue;
      const [subject = '', date = '', time = '', type = ''] = line.split('|').map(s => s.trim());
      const t = ['Quiz', 'Midterm', 'Final'].find(x => x.toLowerCase() === type.toLowerCase()) || 'Final';
      if (!subject || !/^\d{4}-\d{2}-\d{2}$/.test(date) || (time && !/^\d{1,2}:\d{2}$/.test(time))) { bad++; continue; }
      const key = subject.toLowerCase() + '|' + date;
      if (have.has(key)) { skipped++; continue; }
      have.add(key);
      addItem('exam', { subject, type: t, date, time: time ? time.padStart(5, '0') : '', chapters: '' });
      added++;
    }
    if (bad) return toast(`${bad} line(s) not understood. Check the date and time format`);
    done(`${added} exam${added === 1 ? '' : 's'} added${skipped ? ` · ${skipped} already there` : ''}`);
  },
  sheetAsg(id) {
    const a = id ? item(id) : null;
    openSheet(`<h2>${a ? 'Edit assignment' : 'Add assignment'}</h2>${fld('Title', inp('title', a?.data.title || ''))}${fld('Subject', inp('subject', a?.data.subject || ''))}
    <div class="two">${fld('Deadline', inp('due', a?.data.due || '', 'date'))}${fld('Time', inp('time', a?.data.time || '', 'time'))}</div>${saveBtns('saveAsg', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetSession(id) {
    const s = id ? item(id) : null;
    openSheet(`<h2>${s ? 'Edit study session' : 'Add study session'}</h2>${fld('Subject', inp('subject', s?.data.subject || ''))}<div id="sesmode" data-mode="${s ? sesMode(s) : 'week'}">${fld('Repeat', picks('srep', [['week', 'Every week'], ['dates', 'Specific dates']], [s ? sesMode(s) : 'week'], false))}<div class="only-week">${fld('Days', picks('weekdays', weekdayOpts, (s?.data.weekdays || []).map(String)))}</div><div class="only-dates">${fld('Dates', calPicker('sdates', s?.data.dates || []))}</div></div>
    <div class="two">${fld('Start', inp('start', s?.data.start || '20:00', 'time'))}${fld('End', inp('end', s?.data.end || '', 'time'))}</div>${saveBtns('saveSession', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetGymTimes() {
    const st = S.settings;
    openSheet(`<h2>Gym days and times</h2><p class="small muted">These stay until you change them.</p>${[0, 1, 2, 3, 4, 5, 6].map(i => `<div class="row"><button type="button" class="pick ${st.gymDays.includes(i) ? 'on' : ''}" data-pick="gdays" data-multi="1" data-v="${i}" style="width:64px">${DOW[i]}</button><input class="inp" name="gt${i}" type="time" value="${st.gymTimes[i] || '18:30'}" style="flex:1"></div>`).join('')}
    ${fld('Second reminder if not checked in after (min)', inp('nudge', st.gymNudge, 'number', 'inputmode="numeric"'))}${saveBtns('saveGymTimes')}`);
  },
  sheetBody(id) {
    const b = id ? item(id) : null;
    openSheet(`<h2>${b ? 'Edit measurement' : 'Body measurement'}</h2>${fld('Date', inp('date', b?.data.date || today(), 'date'))}${fld('Weight (kg)', inp('weight', b?.data.weight ?? '', 'number', 'step="0.1" inputmode="decimal"'))}
    <div class="two">${fld('Waist at navel (cm)', inp('navel', b?.data.navel ?? '', 'number', 'step="0.1" inputmode="decimal"'))}${fld('Lower belly (cm)', inp('belly', b?.data.belly ?? '', 'number', 'step="0.1" inputmode="decimal"'))}</div>${saveBtns('saveBody', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetBodyList() { const L = items('body').sort((a, b) => a.data.date < b.data.date ? 1 : -1); openSheet(`<h2>All measurements</h2><div class="list">${L.map(b => `<button class="row" data-act="sheetBody" data-arg="${b.id}"><span class="t"><b>${fmtDateY(b.data.date)}</b><span>${b.data.weight ?? '–'} kg · navel ${b.data.navel ?? '–'} cm · lower belly ${b.data.belly ?? '–'} cm</span></span>${I.chev}</button>`).join('')}</div>`); },
  sheetEvent(id) {
    const e = id ? item(id) : null;
    openSheet(`<h2>${e ? 'Edit date' : 'Add important date'}</h2>${fld('What is it?', inp('title', e?.data.title || '', 'text', 'placeholder="e.g. Ali\'s birthday"'))}
    <div class="two">${fld('Day', inp('day', e?.data.day || '', 'number', 'min="1" max="31" inputmode="numeric"'))}${fld('Month', `<select name="month">${MONL.map((m, i) => `<option value="${i + 1}" ${e?.data.month === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select>`)}</div>
    ${fld('Note', inp('note', e?.data.note || '', 'text', 'placeholder="Optional"'))}${saveBtns('saveEvent', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetZakat() {
    const z = items('zakat')[0];
    openSheet(`<h2>Zakat date</h2><p class="small muted">Choose the Islamic date your zakat is due.</p><div class="two">${fld('Day', inp('hd', z?.data.hd || '', 'number', 'min="1" max="30" inputmode="numeric"'))}${fld('Islamic month', `<select name="hm">${HM.map((m, i) => `<option value="${i + 1}" ${z?.data.hm === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select>`)}</div>${saveBtns('saveZakat')}`);
  },
  sheetFast(id) {
    const f = id ? item(id) : null;
    openSheet(`<h2>${f ? 'Edit fasts' : 'Fasts owed'}</h2>${fld('Which fasts?', inp('title', f?.data.title || '', 'text', 'placeholder="e.g. Ramadan 1448"'))}<div class="two">${fld('How many', inp('total', f?.data.total || '', 'number', 'inputmode="numeric"'))}${fld('Already made up', inp('done', f?.data.done || 0, 'number', 'inputmode="numeric"'))}</div>${saveBtns('saveFast', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetNazr(id) {
    const n = id ? item(id) : null;
    openSheet(`<h2>${n ? 'Edit nazr' : 'Add nazr'}</h2>${fld('What did you promise?', inp('title', n?.data.title || '', 'text', 'placeholder="e.g. Fast 3 days"'))}<div class="two">${fld('How many times', inp('total', n?.data.total || 1, 'number', 'inputmode="numeric"'))}${fld('Done so far', inp('done', n?.data.done || 0, 'number', 'inputmode="numeric"'))}</div>${fld('Note', inp('note', n?.data.note || '', 'text', 'placeholder="When or why (optional)"'))}${saveBtns('saveNazr', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetNote(id) {
    const n = id ? item(id) : null;
    openSheet(`<h2>${n ? 'Note' : 'New note'}</h2>${fld('Title', inp('title', n?.data.title || ''))}${fld('Note', `<textarea name="body" rows="8">${esc(n?.data.body || '')}</textarea>`)}${saveBtns('saveNote', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetTask(id) {
    const t = id ? item(id) : null, rep = t?.data.repeat || 'daily';
    openSheet(`<h2>${t ? 'Edit task' : 'Add task'}</h2>${fld('Task', inp('title', t?.data.title || ''))}${fld('Repeat', picks('repeat', [['daily', 'Every day'], ['weekdays', 'Chosen days'], ['once', 'Once']], [rep], false))}
    ${fld('Days (for chosen days)', picks('weekdays', weekdayOpts, (t?.data.weekdays || []).map(String)))}${fld('Date (for once)', inp('date', t?.data.date || today(), 'date'))}${saveBtns('saveTask', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetReminder(id) {
    const m = id ? item(id) : null, later = new Date(Date.now() + 3600e3), rep = m ? remRep(m) : 'once', tt = m ? remTimes(m) : [`${pad(later.getHours())}:00`], dd = ymd(later); // the next full hour, also right after midnight
    openSheet(`<h2>${m ? 'Edit reminder' : 'New reminder'}</h2>${fld('Remind me to', inp('title', m?.data.title || '', 'text', 'placeholder="e.g. Take vitamins"'))}
    <div id="remmode" data-mode="${rep}">${fld('Repeat', picks('rrep', [['once', 'Once'], ['daily', 'Every day'], ['weekdays', 'Chosen days'], ['dates', 'Specific dates']], [rep], false))}
    <div class="only-weekdays">${fld('Days', picks('rwd', weekdayOpts, (m?.data.weekdays || []).map(String)))}</div>
    <div class="only-dates">${fld('Dates', calPicker('rdates', m?.data.dates || []))}</div>
    <div class="only-once">${fld('Date', inp('date', m?.data.date || dd, 'date'))}</div>
    <div class="only-range two">${fld('Starts', inp('rstart', m?.data.date || calToday(), 'date'))}${fld('Ends (optional)', inp('runtil', m?.data.until || '', 'date'))}</div></div>
    ${fld('Times', `<div id="rtimes">${tt.map(remTimeRow).join('')}</div><button type="button" class="link" data-act="addRemTime" style="margin:6px 2px">+ Add another time</button>`)}
    ${fld('Note', inp('note', m?.data.note || '', 'text', 'placeholder="Optional"'))}${saveBtns('saveReminder', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetZikr(id) {
    const z = id ? item(id) : null;
    openSheet(`<h2>${z ? 'Edit zikr' : 'Add zikr'}</h2>${fld('Title (optional)', inp('title', z?.data.title || '', 'text', 'dir="rtl" placeholder="e.g. آية الكرسي"'))}
    ${fld('Zikr', `<textarea name="text" dir="rtl" rows="5">${esc(z?.data.text || '')}</textarea>`)}
    ${fld('Evening wording (only if different)', `<textarea name="masa" dir="rtl" rows="3" placeholder="Leave empty if the same">${esc(z?.data.masa || '')}</textarea>`)}
    ${fld('How many times', inp('count', z?.data.count || 1, 'number', 'inputmode="numeric"'))}${saveBtns('saveZikr', id || '', id ? 'delItemAct' : '')}`);
  },
  sheetDuaAdd() {
    openSheet(`<h2>Add du'a</h2><p class="small muted">Choose a photo of the du'a, or type it.</p>${fld('Photo', '<input name="photo" type="file" accept="image/*">')}
    ${fld('Or type it', '<textarea name="text" dir="rtl" rows="5"></textarea>')}<div class="actions"><button class="btn" data-act="saveDuaPhoto">Add</button></div>`);
  },
  sheetPerson(id) {
    const p = id ? item(id) : null, d = p?.data || {};
    openSheet(`<h2>${p ? 'Edit' : 'Add person'}</h2>${fld('Name', inp('name', d.name || ''))}${fld('Status', picks('status', REL_STATUS.map(s => [s, s]), [d.status || 'Talking'], false))}
    ${fld('Talking since', inp('since', d.since || today(), 'date'))}
    <div class="two">${fld('Birthday day', inp('bd', d.bday?.d || '', 'number', 'min="1" max="31" inputmode="numeric" placeholder="Optional"'))}${fld('Birthday month', `<select name="bm"><option value="">–</option>${MONL.map((m, i) => `<option value="${i + 1}" ${d.bday?.m === i + 1 ? 'selected' : ''}>${m}</option>`).join('')}</select>`)}</div>
    ${REL_INFO.map(([k, l]) => fld(l, `<textarea name="i_${k}" rows="2">${esc(d.info?.[k] || '')}</textarea>`)).join('')}${saveBtns('savePerson', id || '')}`);
  },
  sheetRelEvent(arg) {
    const [pid, eid] = arg.split('|'); const e = eid ? (item(pid).data.events || []).find(x => x.id === eid) : null;
    openSheet(`<h2>${e ? 'Edit event' : 'Add event'}</h2>${fld('What happened', `<textarea name="text" rows="3">${esc(e?.text || '')}</textarea>`)}${fld('Date', inp('date', e?.date || today(), 'date'))}${saveBtns('saveRelEvent', arg, e ? 'relEventDel' : '')}`);
  },
  sheetRelFu(pid) {
    const tm = addDays(today(), 1);
    openSheet(`<h2>Add follow-up</h2>${fld('Remind me to', inp('text', '', 'text', 'placeholder="e.g. Ask how her exam went"'))}<div class="two">${fld('Date', inp('date', tm, 'date'))}${fld('Time', inp('time', '19:00', 'time'))}</div>${saveBtns('saveRelFu', pid)}`);
  },
  sheetRelPin() {
    openSheet(`<h2>Relationships PIN</h2><p class="small muted">${S.settings.relPin ? 'Change or remove the PIN that locks the Relationships section.' : 'Choose a 4 to 8 digit PIN. You will need it each time you open Relationships.'}</p>
    ${S.settings.relPin ? fld('Current PIN', '<input name="pin0" type="password" inputmode="numeric" maxlength="8" autocomplete="off">') : ''}
    ${fld('New PIN', '<input name="pin" type="password" inputmode="numeric" maxlength="8" autocomplete="off">')}${fld('Repeat PIN', '<input name="pin2" type="password" inputmode="numeric" maxlength="8" autocomplete="off">')}
    <div class="actions">${S.settings.relPin ? '<button class="btn danger" data-act="relPinRemove">Remove PIN</button>' : ''}<button class="btn" data-act="saveRelPin">Save</button></div>${S.settings.relPin ? '<button class="link mt" data-act="sheetPinForgot">Forgot your PIN?</button>' : ''}`);
  },
  sheetPinForgot() { openSheet(`<h2>Forgot your PIN?</h2><p class="small muted">Enter the password you use to sign in to Rise. The PIN is removed and you can set a new one.</p>${fld('Rise password', '<input name="rpass" type="password" autocomplete="current-password">')}<div class="actions"><button class="btn" data-act="relPinReset">Remove PIN</button></div>`); },
  quickAdd() {
    const t = today(), ls = langs();
    const b = (act, arg, ic, c, label) => `<button class="qa" data-act="${act}" data-arg="${arg}">${icon(ic, c)}<span>${label}</span></button>`;
    openSheet(`<h2>Quick add</h2><div class="qa-grid">
      ${b('qaWater', '0.25', 'drop', 'c4', '+0.25 L water')}${b('qaWater', '0.5', 'drop', 'c4', '+0.5 L water')}
      ${b('sheetQuran', t, 'book', 'c3', 'Quran reading')}${b('sheetCardio', t, 'walk', 'c5', 'Cardio')}
      ${b('sheetReminder', '', 'bell', 'c6', 'Reminder')}${b('sheetNote', '', 'note', 'c3', 'Note')}
      ${b('sheetSleep', t, 'moon', 'c2', 'Sleep')}${b('sheetMvInbox', '', 'film', 'c2', 'Movie screenshot')}${isGymDay(t) ? b('sheetGym', t, 'dumbbell', 'c1', 'Gym check-in') : b('sheetTask', '', 'tasks', 'c1', 'Task')}
      ${ls.map(l => b('sheetLangLog', l.id, 'lang', 'c5', esc(l.data.name))).join('')}</div>`);
  },
  sheetQadaAdd() { openSheet(`<h2>Add older missed prayers</h2><p class="small muted">For prayers missed before you started using Rise.</p>${fld('Prayer', picks('prayer', PR.map(p => [p, PN[p]]), ['fajr'], false))}${fld('How many', inp('count', '', 'number', 'inputmode="numeric"'))}${saveBtns('saveQadaAdd')}`); },
  sheetQadaLog() {
    const L = qadaLog();
    openSheet(`<h2>Qada entries</h2><p class="small muted">Delete an entry you added by mistake. The count is corrected straight away.</p><div class="list">${L.slice(0, 60).map(q => `<div class="row"><span class="t"><b>${q.kind === 'qada_done' ? `${PN[q.data.prayer]} · prayed qada` : `${PN[q.data.prayer]} · ${plural(+q.data.count || 0, 'older prayer')} added`}</b><span>${fmtDateY(q.data.date || ymd(new Date(q.created_at)))}</span></span><button class="link" style="color:var(--danger)" data-act="delItemAct" data-arg="${q.id}">Delete</button></div>`).join('') || '<div class="empty">No qada entries yet</div>'}</div>${L.length > 60 ? '<p class="small muted center mt">Showing the newest 60.</p>' : ''}`);
  },
  sheetIqamah() { openSheet(`<h2>Iqamah after Adhan</h2><p class="small muted">Minutes after the Adhan.</p>${PR.map(p => `<div class="row"><span class="t"><b>${PN[p]}</b></span><input class="inp" name="iq_${p}" type="number" inputmode="numeric" value="${S.settings.iqamah[p]}" style="width:90px"></div>`).join('')}${saveBtns('saveIqamah')}`); },
  sheetFailed() { const L = failedList(); openSheet(`<h2>Changes not saved</h2><p class="small muted">Supabase refused these changes. They are still on this phone.</p><div class="list">${L.map(f => `<div class="row"><span class="t"><b>${esc(failedText(f.op))}</b><span>${fmtDate(ymd(new Date(f.at)))} · ${esc(f.err)}</span></span></div>`).join('')}</div><div class="actions"><button class="btn danger" data-act="failedDrop">Discard</button><button class="btn" data-act="failedRetry">Try again</button></div>`); },
  sheetName() { openSheet(`<h2>Your name</h2>${fld('Name', inp('name', S.settings.name))}${saveBtns('saveName')}`); },
  sheetWaterGoal() { openSheet(`<h2>Water goal</h2>${fld('Litres a day', inp('goal', S.settings.waterGoal, 'number', 'step="0.25" inputmode="decimal"'))}${saveBtns('saveWaterGoal')}`); },
  sheetBodyRem() { openSheet(`<h2>Body reminder</h2>${fld('Day', `<select name="day">${DOWL.map((d, i) => `<option value="${i}" ${S.settings.bodyDay === i ? 'selected' : ''}>${d}</option>`).join('')}</select>`)}${fld('Time', inp('time', S.settings.bodyTime, 'time'))}${saveBtns('saveBodyRem')}`); },
  sheetRemTime() { openSheet(`<h2>Morning reminder time</h2><p class="small muted">Used for exams, assignments, important dates and zakat.</p>${fld('Time', inp('time', S.settings.remindTime, 'time'))}${saveBtns('saveRemTime')}`); },
  sheetStart() { openSheet(`<h2>Count missed prayers from</h2><p class="small muted">Unticked prayers from this date onward count as qada. Add older ones with "Add older".</p>${fld('Date', inp('date', S.settings.startDate || today(), 'date'))}${saveBtns('saveStart')}`); }
};

/* ================= ACTIONS ================= */
function done(msg) { closeSheet(); render(); if (msg) toast(msg); }
const need = (v, msg) => { if (v === '' || v == null || (typeof v === 'number' && isNaN(v))) { toast(msg); return false; } return true; };
const ACT = {
  go(v, _, keepTab) { if (v === 'azkar' && !keepTab && !['azkar', 'azkarEdit', 'duaEdit'].includes(S.view)) S.azTab = ''; S.view = v; if (v === 'prayers') S.prayerDate = prayerDay(); if (v === 'importTimes') importPreview = null; if (v === 'settings') checkPush(); closeSheet(); render(); window.scrollTo(0, 0); },
  closeBg(_, e) { if (e.target.classList.contains('sheet-bg')) closeSheet(); },
  pDay(n) { S.prayerDate = addDays(S.prayerDate, +n); render(); },
  pGoDate(d) { S.prayerDate = d; render(); window.scrollTo({ top: 300, behavior: 'smooth' }); },
  calMove(n) { const t = parseYmd(today()); const cm = S.calMonth || [t.getFullYear(), t.getMonth()]; const d = new Date(cm[0], cm[1] + +n, 1); S.calMonth = [d.getFullYear(), d.getMonth()]; render(); },
  histTab(k) { S.histTab = k; render(); },
  togglePrayer(p) { const d = S.prayerDate; if (d > today()) return toast("You can't tick a future day"); const was = !!(day(d).prayers || {})[p]; dayWithUndo(d, x => { x.prayers = x.prayers || {}; x.prayers[p] = !x.prayers[p]; }, was, PN[p] + ' unticked'); render(); },
  qadaDone(p) { const it = addItem('qada_done', { prayer: p, date: today() }); render(); toast(`${PN[p]} qada recorded`, () => { delItem(it.id); render(); }); },
  saveQadaAdd() { const c = num('count'); const p = picked('prayer')[0]; if (!need(c, 'Enter how many')) return; addItem('qada_add', { prayer: p, count: c }); done(`Added ${c} ${PN[p]}`); },
  saveGym(date) { const st = picked('status')[0]; if (!st) return toast('Choose Went or Didn\'t go'); setDay(date, x => { x.gym = { status: st, trained: st === 'went' ? picked('trained') : [], note: val('note') }; }); done('Gym saved'); },
  saveQuran(id) {
    const page = num('page'); if (!need(page, 'Enter the page')) return; if (page < 1 || page > 604) return toast('Page must be 1 to 604');
    const data = { page, surah: +val('surah'), ayah: num('ayah'), minutes: num('minutes'), date: val('date') || today() };
    if (id) updItem(id, data); else addItem('quran', data); done('Reading saved');
  },
  saveQuranGoal() { const g = num('goal'); if (!need(g, 'Enter minutes')) return; S.settings.quranGoal = g; S.settings.quranTime = val('time') || S.settings.quranTime; saveSettings(); done('Saved'); },
  khatam() { if (!confirm('Mark the Quran as completed and start a new round?')) return; addItem('khatam', { date: today() }); render(); toast('Alhamdulillah! New round started'); },
  saveLangLog(id) { const m = num('minutes'); if (!need(m, 'Enter minutes')) return; addItem('langlog', { langId: id, date: val('date') || today(), minutes: m, note: val('note') }); done('Session saved'); },
  saveLang(id) {
    const name = val('name'); if (!need(name, 'Enter the language')) return;
    const data = { name, minutes: num('minutes') || 20, time: val('time') || '20:00', icon: picked('icon')[0] || 'lang' };
    if (id) { data.active = (picked('active')[0] ?? '1') === '1'; updItem(id, data); } else addItem('language', { ...data, active: true });
    done('Saved');
  },
  delLang(id) { if (!confirm('Remove this language? Choose OK to remove it. Its history is kept unless you also delete the sessions.')) return; delItem(id); done('Language removed'); },
  toggleSession(arg) { const [id, date] = arg.split('|'); const was = !!(day(date).sessions || {})[id]; dayWithUndo(date, x => { x.sessions = x.sessions || {}; x.sessions[id] = !x.sessions[id]; }, was); render(); },
  toggleTask(arg) { const [id, date] = arg.split('|'); const was = !!(day(date).tasks || {})[id]; dayWithUndo(date, x => { x.tasks = x.tasks || {}; x.tasks[id] = !x.tasks[id]; }, was); render(); },
  saveCardio(date) { const m = num('min'); if (!need(m, 'Enter minutes')) return; setDay(date, x => { x.cardio = x.cardio || []; x.cardio.push({ type: picked('type')[0] || 'Walk', min: m, incline: num('incline') }); }); done('Cardio saved'); },
  delCardio(arg) { const [date, i] = arg.split('|'); setDay(date, x => { x.cardio.splice(+i, 1); }); SHEETS.sheetCardio(date); render(); },
  saveSleep(date) { const s = num('sleep'); setDay(date, x => { if (s == null) delete x.sleep; else x.sleep = s; }); done('Saved'); },
  addWater(arg) { const [date, a] = arg.split('|'); setDay(date, x => { x.water = a === 'reset' ? 0 : Math.max(0, round((x.water || 0) + +a)); }); SHEETS.sheetWater(date); render(); },
  saveExam(id) { const data = { subject: val('subject'), type: picked('type')[0] || 'Quiz', date: val('date'), time: val('time'), chapters: val('chapters') }; if (!need(data.subject, 'Enter the subject') || !need(data.date, 'Pick the date')) return; id ? updItem(id, data) : addItem('exam', data); done('Exam saved'); },
  saveAsg(id) { const data = { title: val('title'), subject: val('subject'), due: val('due'), time: val('time') }; if (!need(data.title, 'Enter the title') || !need(data.due, 'Pick the deadline')) return; id ? updItem(id, data) : addItem('assignment', { ...data, submitted: false }); done('Assignment saved'); },
  submitAsg(id) { const a = item(id); updItem(id, { submitted: !a.data.submitted }); render(); toast(a.data.submitted ? 'Marked as submitted' : 'Marked as not submitted'); },
  saveSession(id) { const mode = picked('srep')[0] || 'week', t = calToday(), keepPast = id ? (item(id).data.dates || []).filter(d => d < t) : [];
    const data = { subject: val('subject'), mode, weekdays: mode === 'week' ? picked('weekdays').map(Number) : [], dates: mode === 'dates' ? [...new Set([...keepPast, ...picked('sdates')])].sort() : [], start: val('start'), end: val('end') };
    if (!need(data.subject, 'Enter the subject')) return; if (mode === 'week' && !data.weekdays.length) return toast('Choose at least one day'); if (mode === 'dates' && !picked('sdates').length) return toast('Choose at least one date'); id ? updItem(id, data) : addItem('session', data); done('Saved'); },
  togglePast(k) { S.showPast[k] = !S.showPast[k]; render(); },
  saveGymTimes() { const st = S.settings; st.gymDays = picked('gdays').map(Number).sort(); for (let i = 0; i < 7; i++) st.gymTimes[i] = val('gt' + i) || st.gymTimes[i] || '18:30'; st.gymNudge = num('nudge') ?? 30; saveSettings(); done('Gym times saved'); },
  saveBody(id) { const data = { date: val('date') || today(), weight: num('weight'), navel: num('navel'), belly: num('belly') }; if (data.weight == null && data.navel == null && data.belly == null) return toast('Enter at least one measurement'); id ? updItem(id, data) : addItem('body', data); done('Measurement saved'); },
  saveEvent(id) { const data = { title: val('title'), day: num('day'), month: +val('month'), note: val('note') }; if (!need(data.title, 'Enter what it is') || !need(data.day, 'Enter the day')) return; id ? updItem(id, data) : addItem('event', data); done('Date saved'); },
  saveZakat() { const hd = num('hd'), hm = +val('hm'); if (!need(hd, 'Enter the day')) return; if (hd < 1 || hd > 30) return toast('The day must be 1 to 30'); const z = items('zakat')[0]; z ? updItem(z.id, { hd, hm }) : addItem('zakat', { hd, hm }); done('Zakat date saved'); },
  delZakat() { if (!confirm('Remove your zakat date?')) return; const z = items('zakat')[0]; if (z) delItem(z.id); render(); },
  saveFast(id) { const data = { title: val('title'), total: num('total'), done: num('done') || 0 }; if (!need(data.title, 'Enter which fasts') || !need(data.total, 'Enter how many')) return; id ? updItem(id, data) : addItem('fast', data); done('Saved'); },
  fastDone(id) { const f = item(id); updItem(id, { done: Math.min(f.data.total, f.data.done + 1) }); render(); toast('Fast recorded'); },
  saveNazr(id) { const data = { title: val('title'), total: num('total') || 1, done: num('done') || 0, note: val('note') }; if (!need(data.title, 'Enter what you promised')) return; if (data.done >= data.total) data.doneAt = item(id)?.data.doneAt || today(); id ? updItem(id, data) : addItem('nazr', data); done('Saved'); },
  nazrDone(id) { const n = item(id); const d = Math.min(n.data.total, n.data.done + 1); updItem(id, { done: d, ...(d >= n.data.total ? { doneAt: today() } : {}) }); render(); toast(d >= n.data.total ? 'Nazr fulfilled' : 'Recorded'); },
  saveNote(id) { const data = { title: val('title'), body: val('body'), updated: new Date().toISOString() }; if (!data.title && !data.body) return closeSheet(); id ? updItem(id, data) : addItem('note', data); done('Note saved'); },
  saveTask(id) { const data = { title: val('title'), repeat: picked('repeat')[0] || 'daily', weekdays: picked('weekdays').map(Number), date: val('date') }; if (!need(data.title, 'Enter the task')) return; if (data.repeat === 'weekdays' && !data.weekdays.length) return toast('Choose at least one day'); id ? updItem(id, data) : addItem('task', data); done('Task saved'); },
  saveReminder(id) {
    const repeat = picked('rrep')[0] || 'once', times = [...new Set($$('#sheet-root [name=rtime]').map(e => e.value).filter(Boolean))].sort((a, b) => toMin(a) - toMin(b));
    const data = { title: val('title'), note: val('note'), repeat, times, time: times[0] || '', weekdays: [], dates: [], date: '', until: '' };
    if (!need(data.title, 'Enter what to remind you about')) return; if (!times.length) return toast('Add at least one time');
    if (repeat === 'once') { data.date = val('date'); if (!need(data.date, 'Pick a date')) return; if (times.every(tm => at(data.date, tm) < new Date())) return toast('That time has already passed'); }
    if (repeat === 'daily' || repeat === 'weekdays') { data.date = val('rstart') || calToday(); data.until = val('runtil'); if (data.until && data.until < data.date) return toast('The end date is before the start date'); }
    if (repeat === 'weekdays') { data.weekdays = picked('rwd').map(Number); if (!data.weekdays.length) return toast('Choose at least one day'); }
    if (repeat === 'dates') { const keep = id ? (item(id).data.dates || []).filter(d => d < calToday()) : []; data.dates = [...new Set([...keep, ...picked('rdates')])].sort(); if (!picked('rdates').length) return toast('Choose at least one date'); }
    const prev = id ? item(id).data : null, same = prev && JSON.stringify([prev.repeat || 'once', prev.date, prev.dates || [], prev.weekdays || []]) === JSON.stringify([repeat, data.date, data.dates, data.weekdays]);
    const extra = { done: false, doneAt: same ? (prev.doneAt || {}) : {} };
    if (id) updItem(id, { ...data, ...extra }); else addItem('reminder', { ...data, ...extra });
    const tt = times.map(fmt12).join(', ');
    done(repeat === 'once' ? `Reminder set for ${fmtDate(data.date)} at ${tt}` : `Reminder set · ${tt}`);
  },
  addRemTime() { const box = $('#rtimes'), last = $$('#rtimes [name=rtime]').map(e => e.value).filter(Boolean).sort().pop() || '08:00', h = (Math.floor(toMin(last) / 60) + 3) % 24; box.insertAdjacentHTML('beforeend', remTimeRow(`${pad(h)}:${last.slice(3, 5)}`)); },
  delRemTime(_, e) { if ($$('#rtimes .rtime').length < 2) return toast('Keep at least one time'); e.target.closest('.rtime').remove(); },
  toggleRemAt(arg) { const [id, d, tm] = arg.split('|'), m = item(id); if (m.data.done && remRep(m) === 'once' && remTimes(m).length === 1) return ACT.toggleReminder(id);
    const k = d + ' ' + tm, prev = m.data.doneAt || {}, was = !!prev[k], nx = { ...prev, [k]: !was }, old = addDays(calToday(), -60); for (const q of Object.keys(nx)) if (!nx[q] || q < old) delete nx[q]; updItem(id, { doneAt: nx, done: false }); render(); if (was) toast('Unticked', () => { updItem(id, { doneAt: prev }); render(); }); },
  toggleReminder(id) { const m = item(id), was = m.data.done; updItem(id, { done: !was }); render(); if (was) toast('Unticked', () => { updItem(id, { done: true }); render(); }); },
  goAzkar(t) { S.azTab = t; ACT.go('azkar', null, true); },
  azTab(t) { S.azTab = t; render(); window.scrollTo(0, 0); if (t === 'duas') prefetchDuas(); },
  zikrTap(id) {
    const tab = S.azTab, z = zikrs().find(q => q.id === id), t = today(); if (!z) return;
    if ((((day(t).azkar || {})[tab] || {})[id] || 0) >= z.data.count) return; // already finished: an extra tap changes nothing
    setDay(t, x => { x.azkar = x.azkar || {}; const c = x.azkar[tab] = x.azkar[tab] || {}; c[id] = (c[id] || 0) + 1;
      const all = zikrs().every(q => (c[q.id] || 0) >= q.data.count); x.azkar[tab + 'Done'] = all; });
    if (navigator.vibrate) navigator.vibrate(12);
    const y = window.scrollY; render(); window.scrollTo(0, y);
    if ((day(t).azkar || {})[tab + 'Done']) toast(tab === 'sabah' ? 'Morning azkar complete · تقبل الله' : 'Evening azkar complete · تقبل الله');
  },
  azFinish(tab) { setDay(today(), x => { x.azkar = x.azkar || {}; const c = x.azkar[tab] = {}; for (const z of zikrs()) c[z.id] = z.data.count; x.azkar[tab + 'Done'] = true; }); render(); toast('تقبل الله'); },
  azReset(tab) { if (!confirm('Reset the counters for this list today?')) return; setDay(today(), x => { x.azkar = x.azkar || {}; x.azkar[tab] = {}; x.azkar[tab + 'Done'] = false; }); render(); },
  viewSheet() { openViewer('assets/duas/azkar-sheet.webp'); },
  viewDua(id) { const d = duasList().find(q => q.id === id); if (d?.data.img) openViewer(imgSrc(d.data.img)); },
  mvZikr(arg) { const [id, dir] = arg.split('|'); swapOrder(zikrs(), id, +dir); render(); },
  mvDua(arg) { const [id, dir] = arg.split('|'); const y = window.scrollY; swapOrder(duasList(), id, +dir); render(); window.scrollTo(0, y); },
  delDua(id) { deleteWithUndo(id, "Du'a deleted"); render(); },
  saveZikr(id) {
    const data = { title: val('title') || null, text: val('text'), masa: val('masa') || null, count: num('count') || 1 };
    if (!need(data.text, 'Enter the zikr text')) return;
    if (id) updItem(id, data); else addItem('zikr', { ...data, order: (zikrs().at(-1)?.data.order || 0) + 1 });
    done('Saved');
  },
  async saveDuaPhoto() {
    const f = $('#sheet-root [name=photo]')?.files?.[0]; const text = val('text');
    if (!f && !text) return toast('Choose a photo or type the du\'a');
    const order = (duasList().at(-1)?.data.order || 0) + 1;
    if (f) { toast('Adding…'); const img = await shrinkImage(f); addItem('dua', { img: img.src, w: img.w, h: img.h, order }); }
    else addItem('dua', { text, order });
    done("Du'a added at the end");
  },
  openPerson(id) { S.personId = id; ACT.go('person'); },
  openLang(id) { S.langId = id; S.phq = ''; ACT.go('lang'); },
  sheetPhrase(arg) {
    const [id, lid] = String(arg).split('|'), x = id ? item(id) : null, langId = x?.data.langId || lid || S.langId; PH = null;
    const langs = items('language');
    openSheet(`<h2>${x ? 'Edit phrase' : 'New phrase'}</h2>${fld('Phrase', `<textarea class="inp" name="text" rows="2" dir="auto" placeholder="e.g. Valar morghulis">${esc(x?.data.text || '')}</textarea>`)}
    ${fld('Meaning', inp('meaning', x?.data.meaning || '', 'text', 'placeholder="Optional · e.g. All men must die"'))}
    ${fld('How to say it / note', inp('note', x?.data.note || '', 'text', 'placeholder="Optional · e.g. VAH-lar mor-GOO-lis"'))}
    ${langs.length > 1 ? fld('Language', picks('plang', langs.map(l => [l.id, esc(l.data.name)]), [langId], false)) : `<input type="hidden" name="plang1" value="${langId}">`}
    ${fld('Voice note', `<div id="ph-audio-box" data-id="${x?.id || ''}">${phAudioBox(x)}</div>`)}
    ${saveBtns('savePhrase', (x?.id || '') + '|' + langId, x ? 'delPhrase' : '')}`);
  },
  async phRecord() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast("Recording isn't available here");
    try { await startRecording(); } catch (e) { return toast('Allow the microphone to record'); }
    PH = { rec: true, t0: Date.now() }; phRefresh();
    const tick = () => { const el = $('#rec-t'); if (!el || !isRecording()) return; el.textContent = durTxt((Date.now() - PH.t0) / 1000) || '0:00'; setTimeout(tick, 500); }; tick();
  },
  async phStop() { const r = await stopRecording(); PH = r && r.blob.size ? { ...r } : null; phRefresh(); },
  phClear() { stopPlayback(); PH = { removed: true }; phRefresh(); },
  phPlayNew() { if (!PH?.blob) return; PH.url = PH.url || URL.createObjectURL(PH.blob); const b = $('#pp-new'); const on = playUrl(PH.url, 'new', () => { const bb = $('#pp-new'); if (bb) bb.innerHTML = PLAY; }); if (b) b.innerHTML = on ? STOP : PLAY; },
  async playPhrase(id) {
    const x = item(id); if (!x?.data.audio) return; const setBtn = h => $$(`#pp-${id}`).forEach(b => b.innerHTML = h);
    try { setBtn('<span class="spin"></span>'); const url = await audioUrl(sb, x.data.audio); const on = playUrl(url, id, () => setBtn(PLAY)); setBtn(on ? STOP : PLAY); }
    catch (e) { console.warn(e); setBtn(PLAY); toast(S.online ? "Couldn't load the voice note" : 'Connect to the internet once to download this voice note'); }
  },
  async savePhrase(arg) {
    const [id, lid] = arg.split('|'), text = $('#sheet-root [name=text]').value.trim(); if (!need(text, 'Write the phrase')) return;
    if (PH && PH.rec) await ACT.phStop();
    const langId = picked('plang')[0] || val('plang1') || lid, old = id ? item(id) : null;
    const data = { text, meaning: val('meaning'), note: val('note'), langId, audio: old?.data.audio || '', dur: old?.data.dur || 0, atype: old?.data.atype || '' };
    let oldPath = null;
    if (PH && PH.removed) { oldPath = data.audio; data.audio = ''; data.dur = 0; data.atype = ''; }
    if (PH && PH.blob) {
      const btn = $('#sheet-root [data-act="savePhrase"]'); if (btn) { btn.disabled = true; btn.textContent = 'Uploading…'; }
      const path = `${S.user.id}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}.${PH.ext || 'm4a'}`;
      const { error } = await sb.storage.from('rise-audio').upload(path, PH.blob, { contentType: PH.type, upsert: false });
      if (error) { if (btn) { btn.disabled = false; btn.textContent = 'Save'; } console.warn(error); return toast(/bucket|not found/i.test(error.message || '') ? 'Voice notes need one setup step first (rise-audio.sql)' : S.online ? "Couldn't upload the voice note" : "You're offline · the voice note can be added when you're online"); }
      try { const c = await caches.open('rise-audio'); await c.put('https://rise.local/audio/' + path, new Response(PH.blob, { headers: { 'content-type': PH.type } })); } catch {}
      oldPath = data.audio || oldPath; data.audio = path; data.dur = PH.dur || 0; data.atype = PH.type;
    }
    if (oldPath && oldPath !== data.audio) sb.storage.from('rise-audio').remove([oldPath]).catch(() => {});
    id ? updItem(id, data) : addItem('phrase', data); done(id ? 'Phrase saved' : 'Phrase added');
  },
  delPhrase(arg) { const id = arg.split('|')[0], path = item(id)?.data.audio; closeSheet(); deleteWithUndo(id, 'Phrase deleted'); render();
    if (path) setTimeout(() => { if (!item(id)) sb.storage.from('rise-audio').remove([path]).catch(() => {}); }, 9000); },
  async relUnlock() { const v = $('#rel-pin').value; if (!v) return; if (await pinHash(v) === S.settings.relPin) { S.relOpen = true; $('#sheet-root').hidden = false; render(); } else { toast('Wrong PIN'); $('#rel-pin').value = ''; } },
  savePerson(id) {
    const name = val('name'); if (!need(name, 'Enter a name')) return;
    const bd = num('bd'), bm = +val('bm') || null, info = {}; for (const [k] of REL_INFO) { const v = val('i_' + k); if (v) info[k] = v; }
    const data = { name, status: picked('status')[0] || 'Talking', since: val('since') || null, bday: bd && bm ? { d: bd, m: bm } : null, info };
    if (id) updItem(id, data); else { const it = addItem('person', { ...data, events: [], followups: [], notes: '', lastTalked: today() }); S.personId = it.id; S.view = 'person'; }
    done('Saved');
  },
  relTalked(id) { updItem(id, { lastTalked: today() }); render(); toast('Noted'); },
  saveRelEvent(arg) {
    const [pid, eid] = arg.split('|'), p = item(pid), text = val('text'), date = val('date') || today(); if (!need(text, 'Write what happened')) return;
    const ev = (p.data.events || []).slice(); if (eid) { const e = ev.find(x => x.id === eid); e.text = text; e.date = date; } else ev.push({ id: uid(), text, date });
    updItem(pid, { events: ev }); done('Saved');
  },
  relEventDel(arg) { const [pid, eid] = arg.split('|'); if (!confirm('Delete this event?')) return; updItem(pid, { events: item(pid).data.events.filter(e => e.id !== eid) }); done('Deleted'); },
  saveRelFu(pid) { const text = val('text'), date = val('date'), time = val('time'); if (!need(text, 'Enter what to remember') || !need(date, 'Pick a date')) return; updItem(pid, { followups: [...(item(pid).data.followups || []), { id: uid(), text, date, time, done: false }] }); done(`Follow-up set for ${fmtDate(date)}`); },
  relFuDone(arg) { const [pid, fid] = arg.split('|'); updItem(pid, { followups: item(pid).data.followups.map(f => f.id === fid ? { ...f, done: !f.done } : f) }); render(); },
  relFuDel(arg) { const [pid, fid] = arg.split('|'); updItem(pid, { followups: item(pid).data.followups.filter(f => f.id !== fid) }); render(); },
  relDelete(id) { if (!confirm('Delete this person and everything saved about her? To keep the history, set the status to Ended instead.')) return; S.view = 'rel'; deleteWithUndo(id); render(); },
  async pinOk() { if (!S.settings.relPin) return true; const p = val('pin0'); if (!p) { toast('Enter your current PIN'); return false; } if (await pinHash(p) !== S.settings.relPin) { toast('Wrong current PIN'); return false; } return true; },
  async relPinReset() {
    const password = val('rpass'); if (!need(password, 'Enter your password')) return; if (!S.online || !sb) return toast("You're offline · this needs the internet");
    const btn = $('#sheet-root [data-act="relPinReset"]'); btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: S.user.email, password });
    if (error) { btn.disabled = false; return toast(isNetErr({ error, status: error.status }) ? 'No connection · try again' : 'Wrong password'); }
    S.settings.relPin = null; saveSettings(); $('#sheet-root').hidden = false; done('PIN removed');
  },
  async saveRelPin() { if (!await ACT.pinOk()) return; const a = val('pin'), b = val('pin2'); if (!/^\d{4,8}$/.test(a)) return toast('Use 4 to 8 digits'); if (a !== b) return toast("PINs don't match"); S.settings.relPin = await pinHash(a); S.relOpen = true; saveSettings(); done('PIN saved'); },
  async relPinRemove() { if (!await ACT.pinOk()) return; if (!confirm('Remove the PIN?')) return; S.settings.relPin = null; saveSettings(); done('PIN removed'); },
  qaWater(a) { const t = today(), prev = day(t).water || 0; setDay(t, x => { x.water = round((x.water || 0) + +a); }); closeSheet(); render(); toast(`Water ${round(prev + +a)} L`, () => { setDay(t, x => { x.water = prev; }); render(); }); },
  repMode(m) { S.repMode = m; render(); },
  repMove(n) { const t = parseYmd(today()); let Y = S.repYear || t.getFullYear(), M = S.repMonth ?? t.getMonth(); if ((S.repMode || 'year') === 'month') { M += +n; if (M < 0) { M = 11; Y--; } if (M > 11) { M = 0; Y++; } } else Y += +n; S.repYear = Y; S.repMonth = M; render(); },
  askDelSession(arg) { const [id, d] = arg.split('|'), s = item(id), dm = sesMode(s) === 'dates'; openSheet(`<h2>Delete ${esc(s.data.subject)}?</h2><p class="small muted">${dm ? 'This subject is planned ' + sesRepeat(s, today()) + '.' : 'This session repeats every ' + (s.data.weekdays || []).map(w => DOWL[w]).join(', ') + '.'}</p>
    <button class="btn sec2 full mt" data-act="skipSession" data-arg="${id}|${d}">Only ${fmtDate(d)}</button><button class="btn danger full mt" data-act="delSession" data-arg="${id}">${dm ? 'All dates (delete the whole session)' : 'Every week (delete the whole session)'}</button>`); },
  skipSession(arg) { const [id, d] = arg.split('|'), x = item(id);
    if (sesMode(x) === 'dates') { const prev = x.data.dates || [], left = prev.filter(v => v !== d); closeSheet(); if (!left.length) { deleteWithUndo(id, 'Study session deleted'); render(); return; } updItem(id, { dates: left }); render(); toast(`Removed ${fmtDate(d)}`, () => { updItem(id, { dates: prev }); render(); }); return; }
    const prev = x.data.skip || []; updItem(id, { skip: [...prev, d] }); closeSheet(); render(); toast(`Removed for ${fmtDate(d)}`, () => { updItem(id, { skip: prev }); render(); }); },
  delSession(id) { closeSheet(); deleteWithUndo(id, 'Study session deleted'); render(); },
  delItemAct(id) { closeSheet(); deleteWithUndo(id); render(); },
  theme(k) { S.settings.theme = k; saveSettings(); render(); },
  toggleCheck(k) { const h = S.settings.hideCheck || [], was = h.includes(k); S.settings.hideCheck = was ? h.filter(x => x !== k) : [...h, k]; saveSettings(); render(); toast(was ? 'Back on the checklist' : 'Removed from the checklist', () => { S.settings.hideCheck = h; saveSettings(); render(); }); },
  toggleRem(k) { S.settings.reminders[k] = !S.settings.reminders[k]; saveSettings(); render(); },
  hijriAdj(n) { S.settings.hijriAdjust = Math.max(-2, Math.min(2, (S.settings.hijriAdjust || 0) + +n)); saveSettings(); render(); },
  saveIqamah() { for (const p of PR) { const v = num('iq_' + p); if (v != null) S.settings.iqamah[p] = v; } saveSettings(); done('Iqamah times saved'); },
  saveName() { const n = val('name'); if (!need(n, 'Enter your name')) return; S.settings.name = n; saveSettings(); done('Saved'); },
  saveWaterGoal() { const g = num('goal'); if (!need(g, 'Enter litres')) return; S.settings.waterGoal = g; saveSettings(); done('Saved'); },
  saveBodyRem() { S.settings.bodyDay = +val('day'); S.settings.bodyTime = val('time') || S.settings.bodyTime; saveSettings(); done('Saved'); },
  saveRemTime() { S.settings.remindTime = val('time') || S.settings.remindTime; saveSettings(); done('Saved'); },
  saveStart() { const d = val('date'); if (!need(d, 'Pick a date')) return; S.settings.startDate = d; saveSettings(); done('Saved'); },
  impCheck() { const text = $('#imp-text').value; importPreview = { text, ...parseImport(text) }; render(); },
  async impSave() {
    const pv = importPreview; if (!pv?.rows.length) return;
    for (const r of pv.rows) S.times[r.day] = { fajr: r.fajr, sunrise: r.sunrise, dhuhr: r.dhuhr, asr: r.asr, maghrib: r.maghrib, isha: r.isha };
    enqueue({ type: 'upsert', table: 'prayer_times', key: 'import-' + pv.rows[0].day + '-' + pv.rows.length, onConflict: 'user_id,day', row: pv.rows.map(r => ({ user_id: S.user.id, ...r })) });
    if (pv.anchor) { const first = pv.rows[0].day; for (let off = -2; off <= 2; off++) { const u = uq(addDays(first, -off)); if (u.d === pv.anchor.d && u.m === pv.anchor.m && u.y === pv.anchor.y) { S.settings.hijriAnchor = { m: pv.anchor.m, y: pv.anchor.y, off }; S.settings.hijriAdjust = 0; saveSettings(); break; } } }
    importPreview = null; _tdCache.k = ''; S.view = 'prayers'; render(); toast(`Saved ${pv.rows.length} days of Awqaf times`);
  },
  backup() {
    const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), settings: S.settings, days: S.days, items: S.items, prayer_times: S.times }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `rise-backup-${today()}.json`; document.body.appendChild(a); a.click(); a.remove();
  },
  async signOut() {
    if (queue.length && !confirm(`${plural(queue.length, 'change')} on this phone ${queue.length === 1 ? "hasn't" : "haven't"} reached Supabase yet (you're offline). Signing out now will delete ${queue.length === 1 ? 'it' : 'them'}. Sign out anyway?`)) return;
    if (!queue.length && !confirm('Sign out of Rise on this phone?')) return;
    try { localStorage.removeItem(cacheKey()); localStorage.removeItem(queueKey()); localStorage.removeItem(failedKey()); } catch { }
    await idbDel(cacheKey()); await idbDel(queueKey()); forgetUser();
    if (await ensureSb()) { const r = await withTimeout(sb.auth.signOut({ scope: 'local' }), 8000, null); if (!r || r.error) await sb.auth.signOut({ scope: 'local' }).catch(() => { }); }
    try { localStorage.removeItem(AUTH_KEY); } catch { }
    location.reload();
  },
  updateApp() { updateApp(true); },
  failedDrop() { if (!confirm('Discard these changes? This cannot be undone.')) return; localStorage.removeItem(failedKey()); done('Discarded'); },
  failedRetry() { const ops = failedList().map(f => f.op); localStorage.removeItem(failedKey()); queue = [...(inflight ? [inflight] : []), ...ops, ...queue.filter(q => q !== inflight)]; saveQueue(); done('Trying again…'); flushSoon(100); },
  enablePush, testPush, reconnectPush,
  authMode(m) { authMode = m; renderAuth(); },
  doAuth
};
for (const k of REL_SHEETS) { const f = SHEETS[k]; SHEETS[k] = a => { f(a); $('#sheet-root').dataset.rel = '1'; }; }
Object.assign(ACT, SHEETS, MV_ACT);
const ON = {
  relNote(el) { const id = el.dataset.arg; clearTimeout(ON._r); ON._r = setTimeout(() => updItem(id, { notes: el.value }), 700); },
  search(el) { S.q = el.value; render(); },
  phq(el) { S.phq = el.value; render(); },
  async phFile(el) { const f = el.files && el.files[0]; if (!f) return; if (f.size > 15e6) return toast('That file is too big (max 15 MB)');
    try { toast('Preparing voice note…'); const r = await prepareAudio(f); PH = { ...r }; phRefresh(); toast('Voice note added'); } catch (e) { console.warn(e); toast("This file can't be played on this phone. Try Record instead."); } },
  dayNote(el) { const d = el.dataset.arg; clearTimeout(ON._n); ON._n = setTimeout(() => setDay(d, x => { x.note = el.value; }), 700); },
  ...MV_ON,
  pageSurah(el) { const p = +el.value; if (p >= 1 && p <= 604) { const s = $('#sheet-root [name=surah]'); if (s) s.value = surahForPage(p); } }
};
document.addEventListener('click', e => {
  const pk = e.target.closest('[data-pick]');
  const cn = e.target.closest('[data-cal]');
  if (cn) { const mo = cn.closest('.calmo'), nx = mo.parentElement.querySelector(`.calmo[data-m="${+mo.dataset.m + +cn.dataset.cal}"]`); if (nx) { mo.hidden = true; nx.hidden = false; } return; }
  if (pk && pk.dataset.pick === 'rrep') { const m = $('#remmode'); if (m) m.dataset.mode = pk.dataset.v; }
  if (pk && pk.dataset.pick === 'srep') { const m = $('#sesmode'); if (m) m.dataset.mode = pk.dataset.v; }
  if (pk && pk.dataset.pick === 'mvtype') { const m = $('#mvmode'); if (m) m.dataset.type = pk.dataset.v; }
  if (pk && pk.dataset.pick === 'mvst') { const m = $('#mvmode'); if (m) m.dataset.st = pk.dataset.v; }
  if (pk && pk.dataset.pick === 'mvrate') { const was = pk.classList.contains('on'), v = was ? 0 : +pk.dataset.v; $$('[data-pick="mvrate"]', pk.parentElement).forEach(b => { b.classList.toggle('on', +b.dataset.v === v); b.classList.toggle('lit', +b.dataset.v <= v); }); return; }
  if (pk) { if (pk.dataset.multi === '0') $$(`[data-pick="${pk.dataset.pick}"]`, pk.parentElement).forEach(b => b.classList.toggle('on', b === pk)); else pk.classList.toggle('on'); return; }
  const el = e.target.closest('[data-act]'); if (!el) return;
  const f = ACT[el.dataset.act]; if (!f) return;
  if (el.dataset.act === 'closeBg' && el !== e.target) return;
  e.preventDefault(); f(el.dataset.arg ?? '', e);
});
document.addEventListener('input', e => { const el = e.target.closest('[data-on]'); if (el && el.type !== 'file' && ON[el.dataset.on]) ON[el.dataset.on](el); });
document.addEventListener('change', e => { const el = e.target.closest('[data-on]'); if (el && el.type === 'file' && ON[el.dataset.on]) ON[el.dataset.on](el); });

const VIEWS = { today: vToday, prayers: vPrayers, study: vStudy, langs: vLangs, fitness: vFitness, more: vMore, quran: vQuran, summary: vSummary, dates: vDates, zakat: vZakat, fasts: vFasts, nazr: vNazr, notes: vNotes, movies: vMovies, tasks: vTasks, reminders: vReminders, faith: vFaith, search: vSearch, reports: vReports, notifs: vNotifs, rel: vRel, person: vPerson, lang: vLang, azkar: vAzkar, azkarEdit: vAzkarEdit, duaEdit: vDuaEdit, settings: vSettings, importTimes: vImport };

/* ================= REMINDERS ================= */
// Rise works out the reminders for the next 7 days and stores them; a small service on Supabase sends them on time.
function buildReminders(since) {
  const st = S.settings, r = st.reminders, now = since || new Date(), t = since ? ymd(since) : today(), out = [];
  const push = (when, title, body, tag, url = './') => { if (when > now) out.push({ at: when.toISOString(), title, body, tag, url }); };
  if (r.azkar) for (let i = 0; i < 7; i++) { const d = addDays(t, i), ad = day(d).azkar || {}; if (!ad.sabahDone) push(new Date(adhan(d, 'fajr').getTime() + 30 * 60e3), 'Morning azkar', 'أذكار الصباح · tap to start', `az-s-${d}`, './?v=azkar&t=sabah'); if (!ad.masaDone) push(new Date(adhan(d, 'maghrib').getTime() + 15 * 60e3), 'Evening azkar', 'أذكار المساء · tap to start', `az-m-${d}`, './?v=azkar&t=masa'); }
  if (r.rel) for (const p of relPeople()) if (p.data.status !== 'Ended') for (const f of (p.data.followups || [])) if (!f.done && diffDays(t, f.date) >= 0 && diffDays(t, f.date) <= 60) push(at(f.date, f.time || '10:00'), r.relNeutral ? 'Reminder' : `${p.data.name}: follow up`, r.relNeutral ? 'Open Rise for details' : f.text, `rf-${p.id}-${f.id}`, './?v=rel');
  if (r.custom) for (const m of items('reminder')) { if (m.data.done) continue; const once = remRep(m) === 'once', span = once || remRep(m) === 'dates' ? 60 : 21;
    for (let i = 0; i <= span; i++) { const d = addDays(t, i); if (remOn(m, d)) for (const tm of remTimes(m)) if (!remDone(m, d, tm)) push(at(d, tm), m.data.title, m.data.note || 'Your reminder from Rise', once && remTimes(m).length === 1 ? `rm-${m.id}` : `rm-${m.id}-${d}-${tm.replace(':', '')}`, './?v=reminders'); } }
  for (let i = 0; i < 7; i++) {
    const d = addDays(t, i), wd = parseYmd(d).getDay(), dd = day(d);
    if (r.prayers) for (const p of PR) push(adhan(d, p), PN[p], `It's time for ${PN[p]} · iqamah in ${st.iqamah[p]} min`, `pr-${d}-${p}`, './?v=prayers');
    if (r.gym && isGymDay(d) && !(dd.gym || {}).status) { const g = at(d, st.gymTimes[wd]); push(g, 'Gym time', "Time to train. Tap to check in when you're there.", `gym-${d}`); push(new Date(g.getTime() + st.gymNudge * 60e3), 'Did you go to the gym?', "You haven't checked in yet.", `gym2-${d}`); }
    if (r.quran && !quranDone(d)) push(at(d, st.quranTime), 'Quran', `Your ${st.quranGoal} minutes of Quran today${currentPage() ? ' · continue from page ' + currentPage() : ''}`, `qr-${d}`);
    if (r.languages) for (const l of langs()) if (langMinutes(l.id, d) < l.data.minutes) push(at(d, l.data.time), l.data.name, `${l.data.minutes} minutes of ${l.data.name} today`, `lg-${d}-${l.id}`);
    if (r.study) for (const s of sessionsFor(d)) if (!(dd.sessions || {})[s.id]) push(at(d, s.data.start), `Study: ${s.data.subject}`, `Your study session starts now${s.data.end ? ' until ' + fmt12(s.data.end) : ''}`, `ss-${d}-${s.id}`);
    const morning = at(d, st.remindTime);
    if (r.exams) for (const e of items('exam')) { const n = diffDays(d, e.data.date); if ([3, 2, 1].includes(n)) push(morning, `${e.data.subject} ${e.data.type} ${n === 1 ? 'tomorrow' : 'in ' + n + ' days'}`, e.data.chapters ? `Chapters: ${e.data.chapters}` : 'Time to revise', `ex-${d}-${e.id}`, './?v=study'); }
    if (r.assignments) for (const a of items('assignment')) { if (a.data.submitted) continue; const n = diffDays(d, a.data.due); if ([7, 5].includes(n)) push(morning, `${a.data.title} due in ${n} days`, `Deadline ${fmtDate(a.data.due)}`, `as-${d}-${a.id}`, './?v=study'); }
    if (r.rel) for (const p of relPeople()) { if (p.data.status === 'Ended') continue; const nt = r.relNeutral;
      if (p.data.bday?.d) { const n = diffDays(d, nextYearly(p.data.bday.m, p.data.bday.d)); if ([14, 7, 0].includes(n)) push(morning, nt ? 'Reminder' : `${p.data.name}'s birthday ${n ? 'in ' + (n === 7 ? '1 week' : '2 weeks') : 'is today'}`, nt ? 'Open Rise for details' : `${p.data.bday.d} ${MONL[p.data.bday.m - 1]}`, `rb-${d}-${p.id}`, './?v=rel'); } }
    if (r.dates) for (const e of items('event')) { const n = diffDays(d, nextYearly(e.data.month, e.data.day)); if ([14, 7].includes(n)) push(morning, `${e.data.title} in ${n === 7 ? '1 week' : '2 weeks'}`, `${e.data.day} ${MONL[e.data.month - 1]}`, `ev-${d}-${e.id}`); }
    if (r.zakat) { const z = zakatDates(); if (z?.first) { const n = diffDays(d, z.first); if (n === 30 || n === 7) push(morning, `Zakat due in ${n === 30 ? '1 month' : '1 week'}`, `${z.z.data.hd} ${HM[z.z.data.hm - 1]} · ${fmtDateY(z.first)}`, `zk-${d}`); } }
    if (r.body && wd === st.bodyDay) push(at(d, st.bodyTime), 'Weekly measurements', 'Weight, waist at the navel and lower belly', `bd-${d}`, './?v=fitness');
    if (r.weekly && wd === 5) push(at(d, st.weeklyTime), 'Your week in Rise', 'Your weekly summary is ready', `wk-${d}`, './?v=summary');
    if (r.import) { const last = Object.keys(S.times).sort().at(-1); const left = last ? diffDays(d, last) : -1; if (last && left <= 3 && left >= -3) push(at(d, '10:00'), 'Prayer times', left >= 0 ? `Awqaf times run out on ${fmtDate(last)}. Send Claude the next monthly table and import it.` : 'Rise is using estimated prayer times. Import the new Awqaf table.', `im-${d}`, './?v=importTimes'); }
    if (r.fasts && items('fast').some(f => f.data.done < f.data.total) && st.fastDays.includes((wd + 1) % 7)) push(at(d, '21:00'), 'Make up a fast?', `Tomorrow is ${DOWL[(wd + 1) % 7]}, a good day to make up a fast.`, `fs-${d}`);
  }
  return out;
}
// The whole list is swapped in one step by replace_reminders() on Supabase: either the new list is stored, or the old one stays.
let remTimer = null, remBusy = null, remAgain = false, remSent = '', remWait = 10000;
function scheduleReminderSync(ms = 1000, retry = false) { if (!retry) remWait = 10000; clearTimeout(remTimer); remTimer = setTimeout(() => { remTimer = null; syncReminders(); }, ms); }
function syncReminders() {
  if (remBusy) { remAgain = true; return remBusy; }
  if (!S.user || !S.ready || !S.online || !sb) return Promise.resolve(); // sent when Rise is back online or opened again
  remBusy = (async () => {
    let ok = false;
    try {
      const list = buildReminders().map(x => ({ at: x.at, title: x.title, body: x.body, tag: x.tag, url: x.url })), sig = JSON.stringify(list);
      if (sig === remSent) ok = true; // nothing changed since the last time
      else {
        const { error } = await sb.rpc('replace_reminders', { list });
        if (error) console.warn('reminders', error); else { ok = true; remSent = sig; }
      }
    } catch (e) { console.warn('reminders', e); }
    return ok;
  })().then(ok => {
    remBusy = null;
    if (remAgain) { remAgain = false; scheduleReminderSync(150); }
    else if (!ok) { scheduleReminderSync(remWait, true); remWait = Math.min(remWait * 2, 300000); } // the old list is still there; try again
  });
  return remBusy;
}
function resyncReminders() { remSent = ''; scheduleReminderSync(); } // on opening the app: always send, another device may have changed the list
function sendNow() { // Rise is being closed: don't wait for the timers
  if (queue.length) { clearTimeout(flushTimer); flush(); }
  if (remTimer) { clearTimeout(remTimer); remTimer = null; syncReminders(); }
}
const b64 = s => { const p = '='.repeat((4 - s.length % 4) % 4); const r = atob((s + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map(c => c.charCodeAt(0))); };
async function enablePush() {
  try {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('Open Rise from your Home Screen first');
    const perm = await Notification.requestPermission(); if (perm !== 'granted') return toast('Notifications were not allowed');
    const reg = await navigator.serviceWorker.ready;
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.vapid) });
    const j = sub.toJSON();
    const { error } = await sb.from('push_subs').upsert({ user_id: S.user.id, endpoint: j.endpoint, keys: j.keys }, { onConflict: 'endpoint' });
    if (error) throw error;
    S.pushOk = true; resyncReminders(); render(); toast('Notifications are on');
  } catch (e) { console.warn(e); toast('Could not turn on notifications'); }
}
// is this device still on the list that notifications are sent to?
async function checkPush() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || !('serviceWorker' in navigator) || !S.online || !sb) return;
  try {
    const reg = await withTimeout(navigator.serviceWorker.ready, 5000, null); if (!reg?.pushManager) return;
    const sub = await reg.pushManager.getSubscription(); let ok = false;
    if (sub) { const { data, error } = await sb.from('push_subs').select('id').eq('endpoint', sub.endpoint); if (error) return; ok = data.length > 0; }
    if (S.pushOk !== ok) { S.pushOk = ok; if (S.view === 'settings' && !$('#sheet-root').innerHTML) render(); }
  } catch (e) { console.warn('push check', e); }
}
let reconnecting = false;
async function reconnectPush() { // gives this device a fresh address for notifications and removes the old one
  if (reconnecting) return; if (!S.online || !sb) return toast("You're offline · this needs the internet");
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return toast('Open Rise from your Home Screen first');
  reconnecting = true; toast('Reconnecting…');
  try {
    const reg = await withTimeout(navigator.serviceWorker.ready, 10000, null); if (!reg) throw new Error('not ready');
    const old = await reg.pushManager.getSubscription(), oldEnd = old?.endpoint; if (old) await old.unsubscribe();
    S.pushOk = false; // until the new address is saved
    const j = (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(CFG.vapid) })).toJSON();
    const { error } = await sb.from('push_subs').upsert({ user_id: S.user.id, endpoint: j.endpoint, keys: j.keys }, { onConflict: 'endpoint' });
    if (error) throw error;
    if (oldEnd && oldEnd !== j.endpoint) await sb.from('push_subs').delete().eq('endpoint', oldEnd);
    S.pushOk = true; resyncReminders(); render(); toast('Reconnected · send a test to check');
  } catch (e) { console.warn('reconnect', e); render(); toast('Could not reconnect · try again'); }
  finally { reconnecting = false; }
}
async function testPush() {
  const { error } = await sb.from('reminders').insert({ user_id: S.user.id, at: new Date().toISOString(), title: 'Rise', body: 'Notifications are working. 🌙', tag: 'test-' + Date.now(), url: './' });
  toast(error ? 'The reminder service is not set up yet' : 'Test sent · it arrives within a minute');
}

function swapOrder(list, id, dir) {
  const i = list.findIndex(x => x.id === id), j = i + dir; if (i < 0 || j < 0 || j >= list.length) return;
  const a = list[i], b = list[j], oa = a.data.order, ob = b.data.order;
  updItem(a.id, { order: ob === oa ? ob + dir : ob }); updItem(b.id, { order: oa });
}
function openViewer(src) {
  const el = document.createElement('div'); el.className = 'viewer';
  el.innerHTML = `<button class="viewer-x" aria-label="Close">✕</button><div class="viewer-in"><img src="${esc(src)}" alt=""></div><p class="viewer-h">Pinch or double-tap to zoom</p>`;
  el.querySelector('.viewer-x').onclick = () => el.remove();
  const img = el.querySelector('img'); img.ondblclick = () => img.classList.toggle('zoom');
  document.body.appendChild(el);
}
function shrinkImage(file) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => { const im = new Image(); im.onload = () => {
    const w = Math.min(900, im.width), h = Math.round(im.height * w / im.width); const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(im, 0, 0, w, h); res({ src: c.toDataURL('image/jpeg', 0.78), w, h }); }; im.onerror = rej; im.src = r.result; }; r.onerror = rej; r.readAsDataURL(file); });
}

function prefetchDuas() {
  if (S._prefetched) return; S._prefetched = true;
  setTimeout(async () => { for (const d of duasList()) if (d.data.img && d.data.img.startsWith('assets/')) { try { await fetch(imgSrc(d.data.img)); } catch { } } }, 1500);
}

/* ================= UPDATES ================= */
async function latestVersion() { try { const r = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }); return (await r.json()).version; } catch { return null; } }
async function updateApp(manual) {
  if (manual) toast('Checking for updates…');
  const v = await latestVersion();
  if (manual && v && v === APP_VERSION) return toast('You have the newest version');
  if (!v) return toast(manual ? 'Could not check. Are you online?' : "You're offline · update when you're back online");
  try { const regs = await navigator.serviceWorker?.getRegistrations?.() || []; for (const r of regs) await r.update().catch(() => { }); } catch { }
  try { for (const k of await caches.keys()) if (/^rise-v\d+$/.test(k)) await caches.delete(k); } catch { } // keep fonts, screenshots and voice notes
  location.reload();
}
async function checkForUpdate() {
  const v = await latestVersion();
  if (v && v !== APP_VERSION && !$('#upd')) {
    const b = document.createElement('button'); b.id = 'upd'; b.className = 'updbar'; b.textContent = 'A new version of Rise is ready · tap to update';
    b.onclick = () => updateApp(false); document.body.appendChild(b);
  }
}

/* ================= SIGN IN ================= */
let authMode = 'in';
function renderAuth(msg = '', err = '') {
  applyTheme();
  $('#app').innerHTML = `<div class="auth"><div class="hero"><div class="top"><div class="logo">RISE</div></div><div class="greet"><h1>Rise,<br><span>every day</span></h1></div></div>
  <div class="box"><h2 class="serif" style="font-size:24px">${authMode === 'in' ? 'Welcome back' : 'Create your account'}</h2>
  <label class="f"><span>Email</span><input id="au-email" type="email" autocomplete="username" inputmode="email"></label>
  <label class="f"><span>Password</span><input id="au-pass" type="password" autocomplete="${authMode === 'in' ? 'current-password' : 'new-password'}" placeholder="${authMode === 'in' ? '' : 'At least 8 characters'}"></label>
  ${!err && !S.online ? `<p class="small mt muted">You're offline. Signing in needs the internet once; after that Rise opens without it.</p>` : ''}${err ? `<p class="err">${esc(err)}</p>` : ''}${msg ? `<p class="small mt" style="color:var(--green)">${esc(msg)}</p>` : ''}
  <button class="btn full mt2" data-act="doAuth">${authMode === 'in' ? 'Sign in' : 'Create account'}</button>
  <button class="link mt" style="display:block;margin:14px auto 0" data-act="authMode" data-arg="${authMode === 'in' ? 'up' : 'in'}">${authMode === 'in' ? 'New here? Create an account' : 'Already have an account? Sign in'}</button></div></div>`;
}
async function doAuth() {
  const email = $('#au-email').value.trim(), password = $('#au-pass').value;
  if (!email || !password) return renderAuth('', 'Enter your email and password');
  if (!(await ensureSb())) return renderAuth('', "You're offline. Connect to the internet once to sign in.");
  if (authMode === 'up') {
    if (password.length < 8) return renderAuth('', 'Use at least 8 characters for the password');
    const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) return renderAuth('', error.message);
    if (!data.session) { authMode = 'in'; return renderAuth('Account created. Check your email and tap the confirmation link, then sign in here.'); }
  } else {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) return renderAuth('', error.message === 'Email not confirmed' ? 'Please confirm your email first (check your inbox).' : isNetErr({ error, status: error.status }) ? "You're offline. Connect to the internet once to sign in." : 'Wrong email or password');
  }
}

/* ================= START ================= */
async function startFor(user) {
  if (S.user && S.user.id === user.id) return;
  S.user = { id: user.id, email: user.email }; await loadQueue();
  try { localStorage.setItem('rise-last-user', JSON.stringify(S.user)); } catch { }
  const qs = new URLSearchParams(location.search), v = qs.get('v'); if (v && VIEWS[v]) S.view = v; if (qs.get('t')) S.azTab = qs.get('t');
  S.prayerDate = prayerDay();
  const had = await loadCache(); S.ready = had; // reminders are only worked out from real data, never from an empty app
  if (had || !S.online) render(); // open straight away with what is saved on the phone
  if (!S.online) { setNet(false); return; }
  try { await loadAll(); S.loaded = true; seedAzkar(); migrateDuaOrder(); }
  catch (e) { console.warn('load', e); if (!S.items.length && !Object.keys(S.days).length && S.online) toast('Could not load your data. Check your connection.'); }
  S.prayerDate = prayerDay(); render(); flush(); resyncReminders(); startRealtime();
}
function migrateDuaOrder() {
  if ((S.settings.duaOrderV || 1) >= 2 || !S.settings.azkarSeeded) return;
  const pos = new Map(DUAS.map((d, i) => [d.img, i + 1])); let extra = 1000;
  for (const d of duasList()) updItem(d.id, { order: d.data.img && pos.has(d.data.img) ? pos.get(d.data.img) : extra++ });
  S.settings.duaOrderV = 2; saveSettings();
}
let rtTimer = null, rtChan = null;
function startRealtime() {
  if (!sb || !S.user) return;
  try {
    if (rtChan) { sb.removeChannel(rtChan).catch?.(() => { }); rtChan = null; }
    const f = `user_id=eq.${S.user.id}`, ch = sb.channel('rise-' + S.user.id); rtChan = ch;
    const pend = (t, k) => queue.some(o => o.table === t && (o.key === k || o.match?.id === k));
    const soon = () => { clearTimeout(rtTimer); rtTimer = setTimeout(() => { saveCache(); if (!$('#sheet-root').innerHTML) render(); }, 300); };
    ch.on('postgres_changes', { event: '*', schema: 'public', table: 'days', filter: f }, p => { const r = p.new; if (r?.day) srv['days:' + r.day] = r.data; if (r?.day && !pend('days', r.day)) { S.days[r.day] = r.data; soon(); } })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'items', filter: f }, p => {
        if (p.eventType === 'DELETE') { const id = p.old?.id; if (id && !pend('items', id)) { S.items = S.items.filter(i => i.id !== id); soon(); } return; }
        const r = p.new; if (!r?.id) return; srv['items:' + r.id] = r.data; if (pend('items', r.id)) return; const i = S.items.findIndex(x => x.id === r.id);
        const it = { id: r.id, kind: r.kind, data: r.data, created_at: r.created_at }; if (i >= 0) S.items[i] = it; else S.items.push(it); soon(); })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'settings', filter: f }, p => { if (p.new?.data) srv['settings:me'] = structuredClone(p.new.data); if (p.new?.data && !pend('settings', 'me')) { S.settings = mergeDef(p.new.data); soon(); } })
      .subscribe();
  } catch (e) { console.warn('realtime', e); }
}
function seedAzkar() {
  if (S.settings.azkarSeeded || items('zikr').length) return;
  AZKAR.forEach((z, i) => addItem('zikr', { ...z, order: i + 1 }));
  DUAS.forEach((d, i) => addItem('dua', { img: d.img, w: d.w, h: d.h, order: i + 1 }));
  S.settings.azkarSeeded = true; S.settings.duaOrderV = 2; saveSettings();
}
function wireAuth() {
  sb.auth.onAuthStateChange((ev, session) => {
    // run outside the sign-in lock
    setTimeout(() => {
      if (session?.user && (!S.user || S.user.id !== session.user.id)) startFor(session.user);
      if ((ev === 'TOKEN_REFRESHED' || ev === 'SIGNED_IN') && S.user) { retryWait = 5000; if (!S.loaded && S.online) backOnline(); else flushSoon(100); }
      if (ev === 'SIGNED_OUT') { forgetUser(); S.user = null; renderAuth(); }
    }, 0);
  });
}
function forgetUser() { try { localStorage.removeItem('rise-last-user'); } catch { } }
// who was signed in on this phone (kept by Supabase on the phone, so it works with no internet)
function savedUser() {
  try { const t = JSON.parse(localStorage.getItem(AUTH_KEY) || 'null'); const u = t?.user || t?.currentSession?.user; if (u?.id && (t.refresh_token || t.currentSession?.refresh_token)) return { id: u.id, email: u.email }; } catch { }
  try { const l = JSON.parse(localStorage.getItem('rise-last-user') || 'null'); if (l?.id && localStorage.getItem(AUTH_KEY)) return l; } catch { }
  return null;
}
(async () => {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
  const saved = savedUser();
  if (saved) startFor(saved); // no need to wait for the internet
  checkNet();
  const ok = await withTimeout(ensureSb(), 10000, false);
  if (!ok) { if (!S.user) renderAuth(); return; } // the library will load when the internet is back
  let res = null;
  try { res = await withTimeout(sb.auth.getSession(), 10000, null); } catch { }
  if (res?.data?.session) { if (!S.user || S.user.id !== res.data.session.user.id) startFor(res.data.session.user); return; }
  // no session: only show the sign-in page if nothing is saved on the phone (being offline never signs you out)
  if (!S.user || !localStorage.getItem(AUTH_KEY)) { S.user = null; renderAuth(); }
})();
let _sw = null;
document.addEventListener('touchstart', e => { const tg = e.target; if (!S.user || !MAIN.includes(S.view) || $('#sheet-root').innerHTML || document.querySelector('.viewer') || tg.closest('.cds,input,textarea,select,.tabs,.arcwrap,.cal,.viewer,.hm')) { _sw = null; return; } const p = e.touches[0]; _sw = { x: p.clientX, y: p.clientY, t: Date.now() }; }, { passive: true });
document.addEventListener('touchend', e => { if (!_sw) return; const p = e.changedTouches[0], dx = p.clientX - _sw.x, dy = p.clientY - _sw.y; const s = _sw; _sw = null;
  if (Date.now() - s.t > 700 || Math.abs(dx) < 80 || Math.abs(dy) > 50 || s.x < 24 || s.x > window.innerWidth - 24) return;
  const i = MAIN.indexOf(TAB_OF[S.view] || S.view), n = i + (dx < 0 ? 1 : -1); if (n >= 0 && n < MAIN.length) ACT.go(MAIN[n]); }, { passive: true });
let _lastY = 0;
window.addEventListener('scroll', () => { const y = window.scrollY; const ns = document.querySelectorAll('.nav,.fab'); if (!ns.length) return; if (y > _lastY + 6 && y > 120) ns.forEach(n => n.classList.add('hide')); else if (y < _lastY - 6 || y < 120) ns.forEach(n => n.classList.remove('hide')); _lastY = y; }, { passive: true });
window.__rise = { buildReminders: () => buildReminders() };
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { sendNow(); S.relOpen = false; S.hidAt = Date.now(); const rs = $('#sheet-root'), hide = S.settings.relPin && rs.innerHTML && rs.dataset.rel === '1'; if (hide) { rs.hidden = true; render(); /* comes back after the PIN, with what you typed */ } else if (S.view === 'person' && S.settings.relPin) { S.view = 'rel'; render(); } else if (S.view === 'rel') render(); } if (document.visibilityState === 'visible') { if (S.azTab !== 'duas' && Date.now() - (S.hidAt || Date.now()) > 36e5) S.azTab = ''; checkForUpdate(); if (S.user) { render(); checkNet().then(async ok => { if (ok) { await flush(); await refresh(); startRealtime(); resyncReminders(); } }); } } });
setTimeout(checkForUpdate, 3000);
setInterval(() => { if (S.user && !$('#sheet-root').innerHTML && document.activeElement?.tagName !== 'TEXTAREA' && document.activeElement?.tagName !== 'INPUT') { const night = document.body.classList.contains('night'); applyTheme(); if (night !== document.body.classList.contains('night')) render(); } }, 60000);
