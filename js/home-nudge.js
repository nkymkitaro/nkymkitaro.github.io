// home-nudge.js: 使い終えたとき(VARからLIVEに戻る・ディレイを止める・録画の一覧を閉じる)に、「ホーム画面に追加」を勧める(2026-10-28。ディレイと録画の後は 2026-12-24 追加)。
// - 出す条件: ホーム画面から開いていない / アプリ内ブラウザ(LINEなど)ではない / 親機(LIVEに戻る操作は親機にだけある) / 以前に閉じた・追加したことがない
// - Android(追加の仕組みを渡されているとき): 「ホーム画面に追加」ボタン。iPhoneなど渡されていないとき: 手順の絵(3コマ)
// - ×で閉じる・追加する、のどちらかで、二度と出さない(端末に覚える)。押さずに次の撮影を始めたときは、いったん消して次に開いたときにまた出す(合計3回まで、開いている間は1回)
// - 計測は足さない(app_open の display_mode と utm_source=home で見える)
import { canPromptInstall, promptInstall } from './install-prompt.js';
import { attachPress } from './press-feedback.js';
import { readLocal, writeLocal } from './safe-storage.js';

const DONE_KEY = 'kendo-var-home-nudge-done';
const SHOWN_KEY = 'kendo-var-home-nudge-n'; // 出した回数
const MAX_SHOWS = 3;
let shownThisVisit = false;

// 横向きの iPhone 用(2026-11-26 中山さん: iPhoneのSafariはページを全画面にできない。ホーム画面から開けばバーが出ない)。VAR後の案内とは別に、1回だけ
const LAND_KEY = 'kendo-var-home-nudge-land-done';
let curKey = DONE_KEY;
let curText = 'ホーム画面に追加すると、すぐ開けます。';
function isDone() {
  return readLocal(curKey) === '1';
}
function markDone() {
  writeLocal(curKey, '1');
}
function isStandalone() {
  return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
}
function isInApp() {
  return !!(window.kendoInApp && window.kendoInApp.isInApp());
}
function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

const SHARE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M8 7l4-4 4 4M6 11H5a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-8a1 1 0 0 0-1-1h-1"/></svg>';
const MENU_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>';
const PLUS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>';
const APP_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><circle cx="12" cy="12" r="4"/></svg>';
const ARROW = '<svg class="nudge-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';

let el = null;

function build() {
  el = document.createElement('div');
  el.id = 'homeNudge';
  el.className = 'home-nudge';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'ホーム画面に追加');
  el.hidden = true;
  document.body.appendChild(el);
}

function place() {
  if (el.classList.contains('home-nudge-up')) { // iPhoneの横向き: 右上の共有ボタン(Safariのバーの中)を矢印で指す
    const w = Math.min(Math.round(window.innerWidth * 0.48), 340); const left = window.innerWidth - 10 - w;
    Object.assign(el.style, { width: `${w}px`, left: `${left}px`, right: 'auto', top: '42px', bottom: 'auto' });
    const a = el.querySelector('.home-nudge-pointer');
    // Safari(横)の共有ボタンは、右端の3つ(共有・＋・タブ)の左。右端から約110px(iPhone SE の実機の写真、2026-11-26)
    if (a) a.style.left = `${Math.max(12, Math.min(w - 40, window.innerWidth - 110 - left - 14))}px`;
    return;
  }
  // 縦向き: 下の操作(真ん中のボタン・「カメラを追加」)の上。押すところに重ねない。横向き: 映像の左下(右の列は操作で使うため)
  const landscape = window.innerWidth > window.innerHeight;
  const add = document.getElementById('btnAddCamera');
  const box = landscape && add && add.getClientRects().length ? add.getBoundingClientRect() : null;
  const beside = box && box.left < window.innerWidth / 2; // 横向き: 左下の「カメラを追加」の右に置く
  Object.assign(el.style, { width: '', right: '', top: '', left: beside ? `${Math.round(box.right + 10)}px` : '' }); // 横向きの矢印つきで付けた位置も戻す
  const tops = landscape ? [] : [...document.querySelectorAll('#btnAddCamera, .mw-main')]
    .filter((n) => n.offsetParent || n.getClientRects().length).map((n) => n.getBoundingClientRect().top);
  el.style.bottom = tops.length ? `${Math.max(12, window.innerHeight - Math.min(...tops) + 10)}px` : '12px';
}

function hide({ remember = true } = {}) {
  if (!el) return;
  el.hidden = true;
  if (remember && curKey !== LAND_KEY) markDone(); // 横向きの案内は、閉じても「3回後にまた」(下の数え方)
}

// VAR・ディレイ・録画を終えたあとに呼ぶ。条件を満たすときだけ出す
let waitTimer = null;
// 立場の問いは0.7秒後に開くので、それより後に見る
export function maybeShowHomeNudge() {
  if (shownThisVisit || (el && !el.hidden)) return;
  curKey = DONE_KEY; curText = 'ホーム画面に追加すると、すぐ開けます。';
  clearTimeout(waitTimer);
  waitTimer = setTimeout(() => check(0), 1200);
}
// 撮影画面で iPhone を横にしたとき(全画面にできないため、映像が小さい)。iPad はページを全画面にできるので出さない
// 出す回: 開いて横にした回を1回と数え、1・4・7…回目に出す(開いている間は最大1回)。合計5回まで。ホーム画面から開けば出ない(2026-11-26 中山さん)
const LAND_N = 'kendo-var-home-nudge-land-n'; const LAND_SHOWN = 'kendo-var-home-nudge-land-shown'; const LAND_MAX = 5;
let landVisit = null; // この回に出すか(null = まだ数えていない)
export function maybeShowHomeNudgeLandscape() {
  if (!/iPhone|iPod/.test(navigator.userAgent) || isStandalone() || isInApp()) return;
  if (el && !el.hidden) return;
  if (landVisit === null) {
    const n = (parseInt(readLocal(LAND_N), 10) || 0) + 1; writeLocal(LAND_N, String(n));
    const shown = parseInt(readLocal(LAND_SHOWN), 10) || 0;
    landVisit = (n - 1) % 3 === 0 && shown < LAND_MAX;
    if (landVisit) writeLocal(LAND_SHOWN, String(shown + 1));
  }
  if (!landVisit) return;
  landVisit = false; // この回はもう出さない
  curKey = LAND_KEY; curText = 'ホーム画面に追加すると、横向きでも全画面で使えます。';
  clearTimeout(waitTimer);
  waitTimer = setTimeout(() => check(0), 800);
}
const BUSY = ['replaying', 'delaying', 'lab-recording'];
function isUsing() {
  const area = document.getElementById('monitorArea');
  return !!area && BUSY.some((c) => area.classList.contains(c));
}
function isBusy() {
  const viewer = document.getElementById('labViewer'); // 録画を見る画面
  return isUsing() || !!document.querySelector('.help-sheet.open') || !!(viewer && !viewer.hidden);
}
function check(tries) {
  if ((curKey !== LAND_KEY && isDone()) || isStandalone() || isInApp()) return; // 横向きの案内は、出す回を上の数え方で決める
  // 立場の問い(role-survey.js)が開いているときは、重ならないよう、閉じるのを待つ(最長20秒。待っても閉じなければ出さない)
  const survey = document.getElementById('roleSheet');
  if (survey && survey.classList.contains('open')) {
    clearTimeout(waitTimer);
    if (tries < 40) waitTimer = setTimeout(() => check(tries + 1), 500);
    return;
  }
  if (isBusy()) return; // 見返している・撮っている最中や、ほかのシートを開いているときは出さない
  const shown = parseInt(readLocal(SHOWN_KEY), 10) || 0;
  if (curKey !== LAND_KEY && shown >= MAX_SHOWS) return;
  if (!el) build();
  if (!el.hidden) return;
  const up = curKey === LAND_KEY && window.innerWidth > window.innerHeight && !canPromptInstall();
  el.classList.toggle('home-nudge-up', up);
  if (up) { // 横向きの iPhone: Safariの右上の共有 → メニューの「ホーム画面に追加」(実機で確認、2026-11-26)
    el.innerHTML = `
    <svg class="home-nudge-pointer" viewBox="0 0 28 32" aria-hidden="true"><path d="M14 2 L26 16 H18 V30 H10 V16 H2 Z" fill="#fff"/></svg>
    <div class="home-nudge-head">
      <p class="home-nudge-text">右上の共有から「ホーム画面に追加」すると、全画面で使えます。</p>
      <button type="button" class="home-nudge-close" aria-label="閉じる"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
    <div class="home-nudge-steps" aria-hidden="true">${SHARE_ICON}${ARROW}${PLUS_ICON}</div>`;
    const c = el.querySelector('.home-nudge-close'); attachPress(c, { vibrate: 0 }); c.addEventListener('click', () => hide());
    place(); el.hidden = false; return;
  }
  const steps = canPromptInstall() ? null : (isIos()
    ? [SHARE_ICON, PLUS_ICON, APP_ICON]
    : [MENU_ICON, PLUS_ICON, APP_ICON]);
  el.innerHTML = `
    <div class="home-nudge-head">
      <p class="home-nudge-text">${curText}</p>
      <button type="button" class="home-nudge-close" aria-label="閉じる"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
    </div>
    ${steps
      ? `<div class="home-nudge-steps" aria-hidden="true">${steps.join(ARROW)}</div>
         <p class="home-nudge-hint">${isIos() ? '共有 → 「ホーム画面に追加」<small>共有は、アドレス欄の横のメニューの中にもあります</small>' : 'メニュー → 「ホーム画面に追加」'}</p>`
      : '<button type="button" class="home-nudge-add">ホーム画面に追加</button>'}`;
  const close = el.querySelector('.home-nudge-close');
  attachPress(close, { vibrate: 0 });
  close.addEventListener('click', () => hide());
  const add = el.querySelector('.home-nudge-add');
  if (add) {
    attachPress(add, { vibrate: 12 });
    add.addEventListener('click', async () => { hide(); await promptInstall(); });
  }
  place();
  el.hidden = false;
  if (curKey !== LAND_KEY) { shownThisVisit = true; writeLocal(SHOWN_KEY, String(shown + 1)); }
}

// VARを押す・カメラを切り替えるなど、操作を始めたら消す(×で閉じた扱いにはしない)
document.addEventListener('pointerdown', (e) => {
  if (!el || el.hidden) return;
  if (e.target.closest && e.target.closest('#btnRewind, #camSelector, #btnPauseAll, #btnSettings')) hide({ remember: false });
}, true);
const monitorEl = document.getElementById('monitorArea');
if (monitorEl) new MutationObserver(() => { if (el && !el.hidden && isUsing()) hide({ remember: false }); }).observe(monitorEl, { attributes: true, attributeFilter: ['class'] });
window.addEventListener('mitori-rec-closed', maybeShowHomeNudge); // 録画の一覧を閉じた(lab/js/main.js)
window.addEventListener('resize', () => { if (el && !el.hidden) place(); });
window.addEventListener('appinstalled', () => { if (el && !el.hidden) hide(); else markDone(); });
