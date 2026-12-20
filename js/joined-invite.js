// joined-invite.js: カメラとして参加した人に、「この1台でも使えます」と勧める(2026-12-20 yuta 承認。案: Claude Doc「共有リンクから新しい利用者を呼ぶ案」の施策B)。
// - QR・送られたリンク・4桁の番号でカメラとして参加した人は、MITORIを開いてカメラも許可しているのに、
//   自分で使えることを知らないまま「接続を切る」で終わっていた
// - 出す場面: 子機が「接続を切る」を押した後(立場の問いと同じ場面。その回はこちらを出し、立場の問いは出さない)
// - 出さないとき: その端末で自分で撮影画面を開いたことがある / 2回出した / 覚えられない端末
// - 「自分で使ってみる」: 撮影画面(はじめた端末の画面)を開き直す。utm_source=joined で数える
// - 端末に「参加したことがある」印を残し、あとで初めて自分で撮影画面を開いたら joined_convert を1回送る
import { track } from './analytics.js';
import { attachPress } from './press-feedback.js';
import { readLocal, writeLocal } from './safe-storage.js';
import { canPromptInstall, promptInstall } from './install-prompt.js';

const JOINED_KEY = 'kendo-var-joined'; // カメラとして参加できたことがある
const OWN_USE_KEY = 'kendo-var-own-use'; // 自分で撮影画面を開いたことがある
const CONVERT_SENT_KEY = 'kendo-var-joined-convert-sent';
const SHOWN_KEY = 'kendo-var-joined-sheet-n'; // シートを出した回数
export const MAX_SHOWS = 2;
const SHOW_DELAY_MS = 700; // 「参加をやめました」が出てから
const TRY_URL = '/?utm_source=joined&utm_medium=app';

let sheet = null;
let isOpen = false;

function isStandalone() {
  try { return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true; } catch (err) { return false; }
}
function isInApp() {
  return !!(window.kendoInApp && window.kendoInApp.isInApp());
}
function isIos() {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

// 出してよいか(純粋な判定。テストしやすいよう値を渡す)
export function shouldShowJoinedSheet({ storageOk, ownUse, shown }) {
  if (!storageOk) return false; // 覚えられないと毎回出てしまう
  if (ownUse) return false; // もう自分で使っている
  return shown < MAX_SHOWS;
}

function storageOk() {
  writeLocal(`${SHOWN_KEY}-test`, '1');
  const ok = readLocal(`${SHOWN_KEY}-test`) === '1';
  try { localStorage.removeItem(`${SHOWN_KEY}-test`); } catch (err) { /* 気にしない */ }
  return ok;
}

// 子機としてつながったときに呼ぶ
export function markJoined() {
  if (readLocal(OWN_USE_KEY) === '1') return; // 自分で使っていた人が子機にもなっただけ
  writeLocal(JOINED_KEY, '1');
}

// 撮影画面(親機)の映像が出たときに呼ぶ。参加から来た人が初めて自分で使ったら1回だけ数える
export function markOwnUse() {
  if (readLocal(JOINED_KEY) === '1' && readLocal(CONVERT_SENT_KEY) !== '1') {
    track('joined_convert');
    writeLocal(CONVERT_SENT_KEY, '1');
  }
  writeLocal(OWN_USE_KEY, '1');
}

function close(action) {
  if (!sheet || !isOpen) return;
  sheet.classList.remove('open');
  sheet.setAttribute('aria-hidden', 'true');
  isOpen = false;
  if (action) track('joined_sheet', { action });
}

function render() {
  const homeRow = document.getElementById('joinedHome');
  const homeBtn = document.getElementById('btnJoinedHome');
  const homeHint = document.getElementById('joinedHomeHint');
  // ホーム画面への追加: ボタンで出せる端末はボタン、iPhoneは手順の一言。ホーム画面から開いている・LINEの中では出さない
  const canAdd = !isStandalone() && !isInApp();
  homeBtn.hidden = !(canAdd && canPromptInstall());
  homeHint.hidden = !(canAdd && !canPromptInstall() && isIos());
  homeRow.hidden = homeBtn.hidden && homeHint.hidden;
}

// 子機が「接続を切る」を押した後に呼ぶ。出したら true(このときは立場の問いを出さない)
export function maybeShowJoinedSheet() {
  if (!sheet || isOpen) return false;
  const shown = parseInt(readLocal(SHOWN_KEY), 10) || 0;
  if (!shouldShowJoinedSheet({ storageOk: storageOk(), ownUse: readLocal(OWN_USE_KEY) === '1', shown })) return false;
  writeLocal(SHOWN_KEY, String(shown + 1));
  setTimeout(() => {
    if (isOpen) return;
    render();
    sheet.classList.add('open');
    sheet.setAttribute('aria-hidden', 'false');
    isOpen = true;
    track('joined_sheet', { action: 'shown' });
  }, SHOW_DELAY_MS);
  return true;
}

export function initJoinedInvite() {
  sheet = document.getElementById('joinedSheet');
  if (!sheet) return;
  const tryBtn = document.getElementById('btnJoinedTry');
  const closeBtn = document.getElementById('btnJoinedClose');
  const homeBtn = document.getElementById('btnJoinedHome');
  attachPress(tryBtn, { vibrate: 12 });
  attachPress(closeBtn, { vibrate: 0 });
  attachPress(homeBtn, { vibrate: 12 });
  tryBtn.addEventListener('click', () => {
    close('try');
    window.location.assign(TRY_URL);
  });
  closeBtn.addEventListener('click', () => close('close'));
  homeBtn.addEventListener('click', async () => {
    close('home');
    await promptInstall();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') close('close'); });
}
