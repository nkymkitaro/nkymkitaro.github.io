// app.js: このアプリの合成ルート(composition root)。
// - CameraLink(カメラ接続) / MultiCamRecorder(常時バックグラウンド録画) / ReplayPlayer(再生)
//   をここで生成して繋ぎ合わせる
// - HTMLにonclickを書かず、ボタンとロジックの対応関係をここに一元化する
//   (「このボタンは何をするか」を知りたければこのファイルだけ見ればよい)
import { CameraLink } from './camera-link.js';
import { MultiCamRecorder } from './multi-cam-recorder.js';
import { ReplayPlayer } from './replay-player.js';
import { showToast } from './toast.js';
import { enableWakeLock } from './wake-lock.js';
import { saveClip, encodeClipFiles } from './clip-saver.js';
import { offerAppShare, canShareVideoFiles, shareVideoFiles } from './share.js';
import { attachPress } from './press-feedback.js';
import { diagOn, diagSet, diagTime } from './diag.js';
import { DelayCodec } from './delay-codec.js';
import { watchCamera } from './camera-resume.js';
import { createCameraGuide } from './camera-guide.js';
import { motionMs } from './motion.js';
import { initInstallPrompt } from './install-prompt.js';
import { maybeShowHomeNudge, maybeShowHomeNudgeLandscape } from './home-nudge.js';
import { prefetchRelayConfig } from './relay.js';
import { createReplayUi } from './replay-ui.js';
import { setBandState, showSubBand, hideSubBand, subBandText, createStateBand } from './state-band.js';
import { createCodeInput } from './code-input.js';
import { initJoinQr, closeJoinQr, parseJoinParam, parseJoinMethod, removeJoinParam } from './join-qr.js';
import { initStartScreen, rememberRole } from './start-screen.js';
import { initPrepPage, openPrep, isPrepSeen } from './prep-page.js';
import { initAnalytics, track, getDisplayMode } from './analytics.js';
import { initJoinedInvite, maybeShowJoinedSheet, markJoined, markOwnUse } from './joined-invite.js';
import { createZoomControl } from './zoom-control.js';
import { initRoleSurvey, maybeAskRole, dismissRoleSurvey, openRoleSurveyFromHelp, getSavedRole } from './role-survey.js';
import { readLocal, writeLocal } from './safe-storage.js';
import { initTvCast } from './tv-cast.js';
import { initSmooth60, isSmooth60, setSmooth60, SMOOTH60_VER } from './smooth60.js';

// LINEなどのアプリ内ブラウザの判定(js/in-app-browser.js が <head> で先に済ませている)。
// leaving: LINEから標準ブラウザへ開き直している最中。blocked: 「ブラウザで開いてください」を出して先へ進ませない
const inApp = window.kendoInApp || { leaving: false, blocked: false };

// 利用状況の計測(analytics.js)。本番のドメイン以外では何も送らない。失敗してもアプリは普通に動く。
// 標準ブラウザへ開き直す前は送らない(開き直した先で1回だけ数える)
// 「最初の画面に戻る」で読み込み直したときは、同じ人の使い続けなので数えない(印は1回で消す)
function takeReturnedFlag() {
  try {
    const returned = sessionStorage.getItem(RETURNED_KEY) === '1';
    sessionStorage.removeItem(RETURNED_KEY);
    return returned;
  } catch (err) { return false; }
}
const RETURNED_KEY = 'kendo-var-returned-to-start';
if (!inApp.leaving) {
  const returned = takeReturnedFlag();
  initAnalytics({ userRole: getSavedRole() });
  if (!returned) track('app_open', { display_mode: getDisplayMode() });
}

const cameraLink = new CameraLink();
const FACING_KEY = 'mitori.cameraFacing'; // 親機のカメラの向き(最後に使った向き)を端末に覚える
let hostZoom = null; // 親機のズームの操作(js/zoom-control.js)
let sendZoom = null; // 子機のズームの操作
// さかのぼれる長さの既定は30秒(15秒は試合でも地稽古でも短いため、2026-10-17 に15秒から上げた)。
// 数分の録画は、この写真方式ではなく動画で残す別の方式で扱う
const DEFAULT_BUFFER_SEC = 30;
// 録画の幅の既定は640px(カメラの取り込みと同じ大きさ。拡大して見たときに粗くならないよう、2026-10-14 に320pxから上げた)
const recorder = new MultiCamRecorder({ fps: 15, durationSec: DEFAULT_BUFFER_SEC, width: 640, quality: 0.6 });
// VARの自動の下げ(2026-11-18): ためる量の上限。Androidは端末メモリ(navigator.deviceMemory。8GBで頭打ち)の8%、
// 取れない端末(iPhoneなど)は固定200MB。数字は案で、実機では未測定(手元の見積もりから)。変えるときはここだけ
function autoDowngradeCapBytes() {
  const gb = navigator.deviceMemory;
  return gb ? gb * 1024 * 1024 * 1024 * 0.08 : 200 * 1024 * 1024;
}
recorder.memCapBytes = autoDowngradeCapBytes();
recorder.onAutoDowngrade = ({ width }) => {
  // 撮影中は何も出さない。VARの画面に行ったときに、⚙の下へ小さく1回だけ(2026-11-26 中山さん「VARの画面に行ったときに欲しい」)
  gearNotePending = true;
  const note = document.getElementById('qualityAutoNote');
  if (note) { note.textContent = `VARは${width}pxに下げています。`; note.hidden = false; }
};
// ⚙の下に、小さな一言を数秒だけ出す(開いている間に1回)。VARの画面に入ったときだけ呼ぶ。ほかの機能でも使えるよう、文は「画質を上げられます」(VARと書かない)
let gearNotePending = false; let gearNoteShown = false;
function showGearNote(text) {
  if (gearNoteShown) return; gearNoteShown = true;
  setTimeout(() => {
    const g = [document.getElementById('btnSettings'), document.getElementById('mwGear')].find((b) => b && b.offsetParent && b.getBoundingClientRect().width > 0);
    if (!g) { gearNoteShown = false; return; }
    const r = g.getBoundingClientRect();
    const n = document.createElement('div'); n.className = 'gear-note'; n.textContent = text;
    document.body.appendChild(n);
    const w = n.offsetWidth;
    n.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w))}px`; n.style.top = `${r.bottom + 6}px`;
    setTimeout(() => n.classList.add('out'), 4500); setTimeout(() => n.remove(), 5200);
  }, 600);
}
const player = new ReplayPlayer(document.getElementById('displayCanvas'), recorder);

// --- VAR設定(親機からいつでも調整できる) ---
const REWIND_OPTIONS = [10, 15, 30]; // 秒。さかのぼれる長さは、これに合わせて自動で決める(2026-10-30。2つの設定がぶつかるのを防ぐ)
const MIN_BUFFER_SEC = DEFAULT_BUFFER_SEC; // ためる長さの下限。戻る秒数が短くても、この長さはためる
// 画質「最大」でも、戻る秒数・ディレイの秒数は絞らない(2026-11-22 中山さん「縛りを外す」。以前は10秒だけにしていた)。
// メモリが足りなくなりそうなときは、VARの自動の下げ(recorder.memCapBytes)がVARの写真だけ1段下げる
function rewindOptions() { return REWIND_OPTIONS; }
const BUFFER_HEAVY_SEC = 60; // 戻る秒数にこの長さを選んだときは「重くなることがあります。」を出す
// 録画の画質。カメラは既定で640×480で取り込むので、640pxより上げても細かくならない(2026-10-14 に「高」を外し、2026-11-03 に、取り込みの大きさも替える形で戻した)。
// 「低」は、重い・熱くなる端末向けの逃げ道(以前の標準の320px)
// 「高」(2026-11-03、中山さんの案): 親機のカメラを1280×720で取り込み、VARの画も1280pxで残す。
// 重くなる(メモリ・熱)ので、既定は「標準」のまま。子機のカメラは640×480のまま(親機の設定は子機に伝えない)
const QUALITY_OPTIONS = [
  { key: 'low', label: '低', width: 320, quality: 0.6, capture: [640, 480] },
  { key: 'standard', label: '標準', width: 640, quality: 0.6, capture: [640, 480] },
  { key: 'high', label: '高', width: 1280, quality: 0.65, capture: [1280, 720] },
  // 「最大」: 2560×1440で取り込む(端末が出せなければ、出せる範囲)。VARの写真は長い辺1920pxまで(縦持ちで1440×2560だと、1枚約100msかかりコマ落ち・発熱したため。2026-11-03)。4Kは、実機で落ちた・もっさりしたため外した(2026-11-03)
  { key: 'max', label: '最大', width: 1920, quality: 0.6, capture: [2560, 1440], maxEdge: 1920 },
];
const SAVE_SCOPE_OPTIONS = [
  { key: 'selected', label: '選択中のみ' },
  { key: 'all', label: '全カメラ' },
];
// 画質の既定は「最大」(2026-11-22、中山さんの指示)。負荷がかなり重くなったら「高」に自動で下げる(下の watchLoad)。
// 録画は1920×1080を超えないよう縮めてから圧縮する(lab/js/recorder-b.js の fitRecSize)
const DEFAULT_QUALITY_KEY = 'max';
const varSettings = {
  rewindSeconds: 15,
  bufferSeconds: DEFAULT_BUFFER_SEC,
  qualityKey: DEFAULT_QUALITY_KEY,
  saveScopeKey: 'selected',
};

function leaveSetupScreen() {
  document.getElementById('setupArea').style.display = 'none';
  document.documentElement.classList.remove('auto-start'); // 読み込み中の印を外す(index.html の先頭のスクリプト)
  document.body.classList.remove('mode-setup');
}

let liveStartSent = false;
// 自分のカメラの映像がまだないときの案内(js/camera-guide.js)
const cameraGuide = createCameraGuide({
  parent: document.getElementById('monitorArea'),
  onRetry: () => {
    try { sessionStorage.setItem(RETURNED_KEY, '1'); } catch (err) { /* 数え直すだけ */ }
    window.location.reload(); // 断ったあとは、開き直さないと許可を聞き直さない端末がある
  },
});
cameraLink.localMonitorVideo.addEventListener('playing', () => cameraGuide.hide()); // 切り替えボタンなど、ほかの道で映り始めたとき
document.addEventListener('kendovar-need-camera', () => cameraGuide.nudge()); // 案内が出ている間に、撮影のボタンを押した(lab/js/mode-wheel.js)
// 映せる映像があるか(自分のカメラか、つながっているスマホ)
function hasAnyVideo() {
  return !!cameraLink.localMonitorVideo.srcObject || cameraLink.getAllSources().some((src) => src.id !== 'local' && src.connected);
}
function startMonitor() {
  leaveSetupScreen();
  document.getElementById('monitorArea').style.display = 'block';
  document.body.classList.add('mode-monitor'); // 横向き時のレイアウト切り替え用
  enableWakeLock(); // 撮影中に画面が消えるとカメラも止まってしまうため

  recorder.start(); // カメラが増えるたびに登録していく。まだ0台でも動かして問題ない
  cameraLink.onCamsChanged = handleCamsChanged;
  cameraLink.onCamRemoved = (camId) => recorder.unregisterCamera(camId);

  // 親機のカメラの向き: 初めては自撮り(前面)、そのあとは最後に使った向き(中山さん 2026-11-22 案A)
  cameraLink.monitorFacing = readLocal(FACING_KEY) === 'environment' ? 'environment' : 'user';
  // 表示サイズは映像の縦横比に合わせてReplayPlayer側で自動調整する
  cameraGuide.wait();
  cameraLink.onLocalCameraError = (err) => { if (!hasAnyVideo()) cameraGuide.fail(err); };
  cameraLink.startAsMonitor(() => {
    cameraGuide.hide();
    { // 実際に開いた向きに合わせる(前面がない端末などでは、頼んだ向きと違うことがある)
      const tr = cameraLink.localMonitorVideo.srcObject && cameraLink.localMonitorVideo.srcObject.getVideoTracks()[0];
      const f = tr && tr.getSettings ? tr.getSettings().facingMode : null;
      facingMode = f === 'user' || f === 'environment' ? f : cameraLink.monitorFacing;
    }
    if (btnFlipCam && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) initFlipCam(); // 許可のあとは、カメラの数が正しく分かる
    if (!liveStartSent) { liveStartSent = true; track('live_start'); markOwnUse(); } // 撮影の画面に着いた(許可が通り、映像が出た)。1回だけ
    player.startLiveLoop(() => cameraLink.getActiveVideoElement());
    // 親機自身のカメラ(カメラ1)のズーム。対応していない端末では出さない
    if (!hostZoom) hostZoom = createZoomControl({
      parent: document.getElementById('monitorArea'),
      className: 'zoom-host',
      buttonParent: document.querySelector('#monitorArea .status-row'),
      portraitParent: document.querySelector('#monitorArea .cam-dock'),
      getTrack: () => { const st = cameraLink.localMonitorVideo.srcObject; return st ? st.getVideoTracks()[0] : null; },
    });
    hostZoom.refresh();
    hostZoom.setActive(cameraLink.activeSource === 'local');
    const q = QUALITY_OPTIONS.find((o) => o.key === varSettings.qualityKey);
    if (q) applyCaptureSize(q.capture); // 既定の画質に合わせて、親機のカメラの取り込みを上げる(最初は640×480で開く)
  });
  // 参加用のQR(番号は startAsMonitor の最初で決まる)。作れなくても、番号で参加できる。
  // 初めて「カメラを追加」を押したときだけ、先に「はじめる前に」(同じWi-Fi・テザリング)を出す
  initTvCast({ canvas: document.getElementById('displayCanvas'), getPeer: () => cameraLink.peer }); // テレビに映す(試験中。?tv=1 のときだけ⚙に出る)
  initJoinQr(cameraLink.myId, { beforeOpen: (proceed) => { if (isPrepSeen()) return false; openPrep({ onOk: proceed }); return true; } });

  setInterval(renderRecStatus, 500);
  renderRecStatus();
  updateStateBand(); // 起動時に「LIVE」の帯を出す
}

// --- VARボタンの輪(css/style.css「VARボタンの輪」)。見ているカメラのたまった秒数 ÷ さかのぼれる長さ ---
const varRingBtn = document.getElementById('btnRewind');
const varRingSvg = varRingBtn.querySelector('.var-ring');
const varRingRects = varRingSvg ? Array.from(varRingSvg.querySelectorAll('rect')) : [];
let varRingLen = 0;
function layoutVarRing() {
  const w = varRingBtn.clientWidth;
  const h = varRingBtn.clientHeight;
  if (!w || !h) return;
  varRingRects.forEach((r) => {
    r.setAttribute('x', 1.5); r.setAttribute('y', 1.5);
    r.setAttribute('width', w - 3); r.setAttribute('height', h - 3);
    r.setAttribute('rx', 10);
  });
  varRingLen = varRingRects[0].getTotalLength();
  varRingRects[1].style.strokeDasharray = `${varRingLen}`;
  updateVarRing();
}
// 録画が何秒ぶんたまっているか。コマの数でなく、撮影した時刻の幅で数える
// (端末が遅くてコマが減っても、「15秒前」が本当に15秒前になる。VARで戻る位置も同じ数え方: js/replay-player.js の rewind)
function recordedSeconds(camId) {
  const frames = recorder.getFrames(camId);
  if (frames.length < 2) return 0;
  return (frames[frames.length - 1].ts - frames[0].ts) / 1000;
}
function updateVarRing() {
  if (!varRingLen) return;
  // 満タン = 設定した「戻る秒数」ぶんたまった(そこから、その秒数前まで戻れる)。録画の保持の長さ(下限30秒)ではない
  const p = Math.max(0, Math.min(1, recordedSeconds(cameraLink.activeSource) / varSettings.rewindSeconds));
  varRingRects[1].style.strokeDashoffset = `${varRingLen * (1 - p)}`;
  varRingBtn.classList.toggle('ring-paused', cameraLink.isPaused);
}
if (varRingSvg && 'ResizeObserver' in window) new ResizeObserver(layoutVarRing).observe(varRingBtn);
setInterval(updateVarRing, 250); // 1秒に4回。録画や映像の負荷は増えない(数を数えるだけ)

// 「今押したら何秒前まで戻れるか」と、各カメラが録画できているかを表示する。
// 起動直後や子機が切れたときに、押す前に分かるようにするため。
function renderRecStatus() {
  const el = document.getElementById('recStatus');
  if (!el) return;
  const sources = cameraLink.getAllSources();
  const rewind = varSettings.rewindSeconds;

  let summary;
  if (cameraLink.isPaused) {
    summary = '一時停止中のため、撮影していません';
  } else {
    const recorded = Math.floor(recordedSeconds(cameraLink.activeSource));
    summary = recorded >= rewind
      ? `${rewind}秒前まで戻れます`
      : `撮影中です。あと${rewind - recorded}秒で${rewind}秒前まで戻れます`;
  }

  let camsHtml = '';
  if (sources.length > 1) {
    camsHtml = '<div class="rec-cams">' + sources.map((src) => {
      let state;
      if (!src.connected) state = '<span class="rec-cam-off">✕</span>';
      else if (cameraLink.isPaused) state = '<span class="rec-cam-off">停止中</span>';
      else state = '<span class="rec-cam-on"><span class="rec-dot"></span>撮影中</span>';
      return `<span class="rec-cam">${src.label} ${state}</span>`;
    }).join('') + '</div>';
  }
  const html = `<div class="rec-summary">${summary}</div>${camsHtml}`;
  if (el.innerHTML !== html) el.innerHTML = html;
}

// --- 左手で使う(2026-11-03 依頼 lefty-and-press-feel): 横向きの親機の画面の左右を、鏡のように入れ替える。その端末だけに覚える(css/lefty.css) ---
const LEFTY_KEY = 'kendo-var-lefty';
const btnLefty = document.getElementById('btnLefty');
function applyLefty(on) {
  document.body.classList.toggle('lefty', on);
  if (btnLefty) btnLefty.setAttribute('aria-checked', String(on));
}
applyLefty(readLocal(LEFTY_KEY) === '1'); // 読めない・保存できない端末では、オフとして動く
if (btnLefty) btnLefty.addEventListener('click', () => {
  const on = !document.body.classList.contains('lefty');
  applyLefty(on);
  writeLocal(LEFTY_KEY, on ? '1' : '0');
});

// --- カメラで参加する画面(子機)。「参加する前」と「送信中」を丸ごと切り替える ---
const camBand = createStateBand({
  bandId: 'camStateBand',
  subId: 'camSubBand',
  labels: { sending: '撮影中', paused: '一時停止中', lost: '✕' },
});
const cameraStatusEl = document.getElementById('cameraStatus');
let codeInput = null;
let cameraNumber = 0; // 親機から教えてもらった、カメラの番号(カメラ2なら2。親機自身がカメラ1)
let cameraPaused = false;

// 参加できなかった理由。番号は消さず、短く知らせる
const JOIN_FAILURE_MESSAGES = {
  camera: 'カメラを使えませんでした。カメラの利用を許可してください。',
  'not-found': 'この番号は見つかりませんでした。番号をご確認ください。',
  full: '満員のため参加できませんでした。',
  // 番号は通ったのに、映像の経路を作れなかった。ネットワークを変えない限りつながらないので、対処まで伝える
  unreachable: 'つながりませんでした。',
  closed: 'つながりませんでした。もう一度お試しください。',
  timeout: 'つながりませんでした。もう一度お試しください。',
  network: '通信できませんでした。電波をご確認ください。',
};
const LONG_TOAST_MS = 7000; // 対処まで書いた長めの知らせは、読み終えられるよう長く出す

// focus: false は、QRから開いて自動でつなぐとき(番号は入っているので、キーボードは開かない)
function startCamera({ focus = true } = {}) {
  leaveSetupScreen();
  document.body.classList.add('mode-camera'); // 画面の切り替え・横向きのレイアウト用
  enableWakeLock({ quiet: true }); // 送信中の画面に「画面を消すと、映像が届かなくなります。」と常に出すので、成功の知らせは出さない
  cameraLink.onPauseStateChanged = (isPaused) => {
    cameraPaused = isPaused;
    if (document.body.classList.contains('camera-sending')) updateCameraBand();
  };
  cameraLink.onConnectionLost = () => {
    camBand.setState('lost');
    camBand.showSub('つなぎ直しています…');
  };
  // 繋ぎ直しを打ち切った(直接つながらない状態が続いた)。自動では試さなくなるので、その旨と対処を出す
  cameraLink.onReconnectGaveUp = () => {
    camBand.showSub('つなぎ直せませんでした');
    showToast(JOIN_FAILURE_MESSAGES.unreachable, { duration: LONG_TOAST_MS, action: { label: 'つなぎ方を見る', onClick: () => openPrep({ quiet: true }) } });
  };
  cameraLink.onReconnected = (number) => {
    track('camera_reconnect');
    if (number) cameraNumber = number;
    updateCameraBand();
  };
  cameraLink.startAsCamera();
  showCellNote();

  codeInput = createCodeInput({ root: document.getElementById('codeInput'), onComplete: connectToMonitor });
  if (focus) codeInput.focus(); // 端末によっては、押した直後でないとキーボードが開かない。開かなければ枠を押せばよい
}

// 携帯回線のままなら、「Wi‑Fiにつないでください」を1回出す(押すと消える。止めはしない)。
// Android の Chrome だけ値が取れる(iPhone の Safari は取れないので何も出さない)。Wi‑Fiにつながったら自動で消える
function showCellNote() {
  const note = document.getElementById('cellNote');
  const conn = navigator.connection;
  if (!note || !conn || conn.type !== 'cellular') return;
  note.hidden = false;
  note.addEventListener('click', () => { note.hidden = true; }, { once: true });
  conn.addEventListener('change', () => { if (conn.type !== 'cellular') note.hidden = true; });
}

// 映像の枠を、カメラ映像の縦横比に合わせて画面いっぱいに広げる。
// 帯を「映像の外枠の角」に置くため(ポリシー 2-1)、映像が画面より細い・低いときも、枠は映像ぴったりにする
const sendView = document.getElementById('sendView');
const sendFrame = document.getElementById('sendFrame');
const sendVideo = document.getElementById('localVideo');
function fitSendFrame() {
  const vw = sendVideo.videoWidth;
  const vh = sendVideo.videoHeight;
  if (!vw || !vh) return;
  const scale = Math.min(sendView.clientWidth / vw, sendView.clientHeight / vh);
  const w = Math.round(vw * scale);
  const h = Math.round(vh * scale);
  Object.assign(sendFrame.style, {
    inset: 'auto', left: '50%', top: '50%', width: `${w}px`, height: `${h}px`, margin: `${-h / 2}px 0 0 ${-w / 2}px`,
  });
}
['loadedmetadata', 'resize'].forEach((type) => sendVideo.addEventListener(type, fitSendFrame)); // 端末を回すと映像の向きも変わる
window.addEventListener('resize', fitSendFrame);

// 送信中の帯: 一時停止中ならそう出し、そうでなければ「送信中」とカメラの番号を出す
function updateCameraBand() {
  camBand.setState(cameraPaused ? 'paused' : 'sending');
  camBand.showSub(`カメラ${cameraNumber}`);
}

// 4桁そろったら自動でつなぐ。失敗したら番号を消さずに理由を出し、入れ直せばまたつなぐ
// method: 参加のしかた('code' = 4桁を入れて / 'qr' = QRを読んで開いた / 'link' = 送られたリンクを開いた)。解析用で、つなぎ方は同じ
let joining = false;
async function connectToMonitor(targetId, method = 'code') {
  if (joining) return;
  joining = true;
  codeInput.setBusy(true);
  cameraStatusEl.textContent = 'つないでいます…';
  const result = await cameraLink.connectToMonitor(targetId);
  joining = false;
  cameraStatusEl.textContent = '';
  codeInput.setBusy(false);
  if (method !== 'code') removeJoinParam(); // 結果が出たら、URLから ?join= を消す(再読み込みで古い番号につなぎに行かないように)
  if (result.ok) {
    track('camera_join_result', { result: 'success', method });
    markJoined(); // 「この1台でも使えます」(js/joined-invite.js)のための印
  } else if (result.reason !== 'cancelled') {
    track('camera_join_result', { result: 'fail', reason: result.reason, method });
  }
  if (!result.ok) {
    if (result.reason !== 'cancelled') {
      const long = result.reason === 'unreachable';
      // つながらなかったときは、つなぎ方の絵(準備ページと同じもの)を開くボタンを添える
      showToast(JOIN_FAILURE_MESSAGES[result.reason] || JOIN_FAILURE_MESSAGES.timeout, long ? { duration: LONG_TOAST_MS, action: { label: 'つなぎ方を見る', onClick: () => openPrep({ quiet: true }) } } : undefined);
      if (method !== 'code') codeInput.focus(); // 番号の枠で入れ直せるように
    }
    return;
  }
  // つながった: 入力の部品を片付けて、カメラの映像を画面いっぱいに出す
  cameraNumber = result.number || 0;
  sendVideo.srcObject = cameraLink.ownStream;
  if (!sendZoom) {
    sendZoom = createZoomControl({
      parent: document.getElementById('sendView'),
      className: 'zoom-send',
      buttonParent: document.getElementById('sendFrame'),
      buttonClass: 'zoom-send-btn',
      getTrack: () => (cameraLink.ownStream ? cameraLink.ownStream.getVideoTracks()[0] : null),
    });
  }
  sendZoom.refresh(); // つなぎ直すたびに1倍に戻る
  sendVideo.play().catch(() => {}); // 自動再生がブロックされても、映像自体は流れている
  document.activeElement && document.activeElement.blur();
  document.body.classList.add('camera-sending');
  updateCameraBand();
}

// 参加をやめて、参加する前の画面に戻る
function leaveCameraSending() {
  cameraLink.disconnectFromMonitor();
  document.body.classList.remove('camera-sending');
  sendVideo.srcObject = null;
  if (sendZoom) sendZoom.hide();
  camBand.reset();
  codeInput.clear();
  cameraStatusEl.textContent = '';
  cameraPaused = false;
  showToast('参加をやめました');
  // カメラとして参加した人に「この1台でも使えます」を出す。出したときは、その回は立場を聞かない(シートを重ねない)
  if (!maybeShowJoinedSheet()) maybeAskRole(); // 撮影の邪魔にならない、参加する前の画面に戻ったこのタイミングで、立場を聞く(条件は role-survey.js)
}

// 接続中カメラの一覧が変わった(増えた/切断された)たびに呼ばれる
const knownCamIds = new Set(); // 今までにつながったカメラ。同じカメラの再接続では、大きい表示を閉じない
function handleCamsChanged(sources) {
  // 新しいカメラがつながったら、「カメラを追加」の大きい表示はもう要らないので閉じる
  const connectedIds = sources.filter((src) => src.connected).map((src) => src.id);
  const hasNewCamera = connectedIds.some((id) => !knownCamIds.has(id));
  connectedIds.forEach((id) => knownCamIds.add(id));
  if (hasNewCamera && knownCamIds.size > 1) closeJoinQr();
  if (connectedIds.some((id) => id !== 'local')) cameraGuide.hide(); // スマホの映像が映るので、案内は要らない
  sources.forEach((src) => {
    if (!recorder.listCameraIds().includes(src.id)) {
      recorder.registerCamera(src.id, src.label, () => src.videoEl);
    }
  });
  syncRecorderPauseState(sources);
  renderCamSelector(sources);
}

// 「切断済み」または「全体を一時停止中」のカメラは録画も止める。
// (切断後も静止画を録画し続けると、直近の本当の映像が上書きされてしまうため)
function syncRecorderPauseState(sources) {
  sources.forEach((src) => {
    if (!src.connected || cameraLink.isPaused) {
      recorder.pauseCamera(src.id);
    } else {
      recorder.resumeCamera(src.id);
    }
  });
}

// 状態の帯を、今の状態(リプレイ中 / 一時停止中 / LIVE)に合わせる
function updateStateBand() {
  if (player.delayMode && !player.isReplay) return; // 遅れて映している間の帯は、下の startDelayDisplay が出す
  if (player.isReplay) setBandState('replay');
  else if (cameraLink.isPaused) setBandState('paused');
  else setBandState('live');
}

function updatePauseButtonIcon(paused) {
  const btn = document.getElementById('btnPauseAll');
  btn.innerHTML = paused
    ? '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>'
    : '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4.2" height="14" rx="1"/><rect x="13.8" y="5" width="4.2" height="14" rx="1"/></svg>';
  btn.setAttribute('aria-label', paused ? '撮影を再開' : '撮影を一時停止');
}

// --- 切り替えボタンの小さなライブ映像 ---
// 4コマ/秒で、各カメラの映像(すでに映している<video>)を小さな絵に描くだけ。録画の取り込みには触れない。
// 画面が隠れているとき・リプレイ中・ディレイ中は描かない
const THUMB_W = 128;
const THUMB_H = 96;
const THUMB_INTERVAL_MS = 250;
function paintCamThumbs() {
  if (document.hidden) return;
  const area = document.getElementById('monitorArea');
  if (!area || area.classList.contains('replaying') || area.classList.contains('delaying')) return;
  const canvases = document.querySelectorAll('#camSelector canvas.cam-thumb');
  if (!canvases.length) return;
  const sources = cameraLink.getAllSources();
  canvases.forEach((cv) => {
    const src = sources.find((x) => x.id === cv.dataset.cam);
    const v = src && src.connected ? src.videoEl : null;
    const ctx = cv.getContext('2d');
    if (src && !src.connected) { // つながっていないカメラは、灰色の地にバッテン(文字は出さない)
      ctx.fillStyle = '#3a3a3f';
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 8;
      ctx.lineCap = 'round';
      const cx = cv.width / 2, cy = cv.height / 2, r = cv.height * 0.22;
      ctx.beginPath();
      ctx.moveTo(cx - r, cy - r); ctx.lineTo(cx + r, cy + r);
      ctx.moveTo(cx + r, cy - r); ctx.lineTo(cx - r, cy + r);
      ctx.stroke();
      return;
    }
    if (!v || v.readyState < 2 || !v.videoWidth) { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cv.width, cv.height); return; }
    // 縦横比を保って、小さな枠いっぱいに(はみ出す分は切る)
    const sr = v.videoWidth / v.videoHeight;
    const dr = cv.width / cv.height;
    let sw = v.videoWidth, sh = v.videoHeight, sx = 0, sy = 0;
    if (sr > dr) { sw = sh * dr; sx = (v.videoWidth - sw) / 2; } else { sh = sw / dr; sy = (v.videoHeight - sh) / 2; }
    try { ctx.drawImage(v, sx, sy, sw, sh, 0, 0, cv.width, cv.height); } catch (err) { /* 描けないコマは飛ばす */ }
  });
}
setInterval(paintCamThumbs, THUMB_INTERVAL_MS);

// カメラ切り替えボタンを、接続中カメラの数(最大4つ)に合わせて描き直す
function renderCamSelector(sources) {
  const container = document.getElementById('camSelector');
  container.innerHTML = '';
  // カメラが1台だけのときは切り替える先がないので出さない。
  // 子機がつながったら、接続IDの説明文も役目を終えるので隠す(CSSの .has-children)
  const multi = sources.length > 1;
  container.style.display = multi ? '' : 'none';
  document.getElementById('monitorArea').classList.toggle('has-children', multi);
  document.getElementById('monitorArea').classList.toggle('cams-many', sources.length >= 3); // 3台以上: 小さく並べる(css/style.css)
  const highlightId = player.isReplay ? player.currentCamId : cameraLink.activeSource;
  if (hostZoom) hostZoom.setActive(cameraLink.activeSource === 'local'); // 親機のカメラを見ているときだけ
  // リプレイ中は全画面で操作が消えることがあるので、いま見ているカメラは帯の下に常に出しておく
  // (並べて見ているときは、それぞれの映像にカメラ名が出るので出さない)
  const current = sources.find((src) => src.id === highlightId);
  const showingGrid = player.isReplay && player.view === 'grid';
  document.getElementById('camBadge').textContent = current && !showingGrid ? current.label : '';

  sources.forEach((src) => {
    const btn = document.createElement('button');
    const classes = [];
    if (src.id === highlightId) classes.push('btn-active');
    if (!src.connected) classes.push('cam-offline');
    // ライブ中で2台以上のときは、切り替えボタンを小さなライブ映像にする(2026-10-31。中山さん決定)。
    // どのカメラも映っているかが、切り替えなくても一目で分かる。リプレイ中は、これまでの文字だけのボタン
    const thumb = multi && !player.isReplay;
    if (thumb) classes.push('has-thumb');
    btn.className = classes.join(' ');
    if (thumb) {
      const cv = document.createElement('canvas');
      cv.className = 'cam-thumb';
      cv.width = THUMB_W;
      cv.height = THUMB_H;
      cv.dataset.cam = src.id;
      cv.setAttribute('aria-hidden', 'true');
      const name = document.createElement('span');
      name.className = 'cam-thumb-name';
      name.textContent = src.label;
      const num = document.createElement('span'); // 3台以上の縦向きでは、文字のかわりに、映像の隅に番号だけ出す
      num.className = 'cam-thumb-num';
      num.textContent = (src.label.match(/\d+/) || [''])[0];
      btn.append(cv, name, num);
    } else {
      btn.textContent = src.connected ? src.label : `${src.label} ✕`; // つながっていないカメラは、文字でなくバッテン
    }
    btn.addEventListener('click', () => selectCamera(src.id));
    container.appendChild(btn);
  });
  paintCamThumbs();

  // リプレイ中で、2台以上の映像があれば「並べる」(並べて見る形に戻る)を出す
  if (player.isReplay && player.view !== 'grid' && player.canGrid()) {
    const gridBtn = document.createElement('button');
    gridBtn.id = 'btnGridView';
    gridBtn.className = 'grid-view-btn';
    gridBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="3" y="4" width="8" height="7" rx="1.2"/><rect x="13" y="4" width="8" height="7" rx="1.2"/><rect x="3" y="13" width="8" height="7" rx="1.2"/><rect x="13" y="13" width="8" height="7" rx="1.2"/></svg>並べる';
    gridBtn.addEventListener('click', () => applyReplayView('grid'));
    container.appendChild(gridBtn);
  }
}

// ライブ中はカメラの切り替え、リプレイ中は「同じ瞬間を別アングルで見る」切り替えになる
function selectCamera(id) {
  if (player.isReplay) {
    if (player.view === 'grid') {
      applyReplayView('single', id);
      return;
    }
    player.switchAngle(id);
    replayUi.resetZoom(true); // 別のカメラでは見たい場所が違うので、拡大は元に戻す
    replayUi.showControls();
  } else {
    cameraLink.switchSource(id);
  }
  renderCamSelector(cameraLink.getAllSources());
}

// --- 使い方ヘルプ(ボトムシート) ---
const helpSheet = document.getElementById('helpSheet');
const helpOverlay = document.getElementById('helpOverlay');

function openHelp() {
  if (!helpSheet.classList.contains('open')) track('help_open'); // 開いたという事実だけ。1回の操作で1回
  helpSheet.classList.add('open');
  helpOverlay.classList.add('open');
}

function closeHelp() {
  helpSheet.classList.remove('open');
  helpOverlay.classList.remove('open');
}

// --- VAR設定(ボトムシート) ---
const settingsSheet = document.getElementById('settingsSheet');
const settingsOverlay = document.getElementById('settingsOverlay');

function openSettings() {
  settingsSheet.classList.add('open');
  settingsOverlay.classList.add('open');
}

function closeSettings() {
  settingsSheet.classList.remove('open');
  settingsOverlay.classList.remove('open');
}

function updateRewindLabel() {
  document.getElementById('btnRewindLabel').textContent = `${varSettings.rewindSeconds}秒前VAR`;
}

// 「N秒」のような選択肢ボタン群を描き直す共通処理(巻き戻し秒数・バッファ秒数で使い回す)
function renderSecondsSelector(containerId, options, currentValue, onSelect) {
  const container = document.getElementById(containerId);
  container.innerHTML = '';
  options.forEach((sec) => {
    const btn = document.createElement('button');
    btn.textContent = `${sec}秒`;
    if (sec === currentValue) btn.classList.add('btn-active');
    btn.addEventListener('click', () => onSelect(sec));
    container.appendChild(btn);
  });
}

function renderQualitySelector() {
  const container = document.getElementById('qualitySelector');
  container.innerHTML = '';
  QUALITY_OPTIONS.forEach((opt) => {
    const btn = document.createElement('button');
    btn.textContent = opt.label;
    if (opt.key === varSettings.qualityKey) btn.classList.add('btn-active');
    btn.addEventListener('click', () => selectQuality(opt.key));
    container.appendChild(btn);
  });
}

// 戻る秒数を選ぶと、さかのぼれる長さも合わせて決まる(戻る秒数と同じ。ただし下限あり)
function selectRewindSeconds(sec) {
  varSettings.rewindSeconds = sec;
  varSettings.bufferSeconds = Math.max(MIN_BUFFER_SEC, sec);
  recorder.setDurationSec(varSettings.bufferSeconds);
  resetAutoDowngrade(); // 秒数を変えたら、下げた状態を解いて、見込みを取り直す
  updateRewindLabel();
  renderSecondsSelector('rewindSecSelector', rewindOptions(), varSettings.rewindSeconds, selectRewindSeconds);
  updateBufferNote();
}

// 長い設定(60秒)を選んでいるときだけ、選んだ場所の下に小さく注意を出す
function updateBufferNote() {
  const note = document.getElementById('bufferHeavyNote');
  if (note) note.hidden = varSettings.bufferSeconds < BUFFER_HEAVY_SEC;
}

function resetAutoDowngrade() {
  recorder.resetAutoCap();
  const note = document.getElementById('qualityAutoNote');
  if (note) note.hidden = true;
}

// 負荷がかなり重いときは、画質「最大」を「高」に下げる(2026-11-22 中山さん)。ブラウザは端末の温度を読めないので、熱で遅くなった症状を見る。
// 1秒ごとに、次のどれかなら「重い1秒」と数え、10秒続いたら1回だけ下げる(上げ戻しはしない。⚙で「最大」を選び直せば、また見張る):
//  ・VARの写真の半分以上を、圧縮が間に合わず飛ばした(ふだんは0)
//  ・写真1枚の圧縮に平均150ms以上かかった(1秒15枚なら67msが限度)
//  ・画面の描き直しが平均60ms以上の間隔(1秒に17回を切る。画面がカクつく)
// 画面が隠れている間・録画中・VARの再生中は数えない(録画の途中で取り込みの大きさを変えないため。終わってから判断する)。数字は案で、実機では未測定
const LOAD_HEAVY_SEC = 10;
const loadWatch = { heavySec: 0, frames: 0, frameMs: 0, last: 0 };
function watchLoad() {
  const tick = (t) => { if (loadWatch.last) { loadWatch.frames++; loadWatch.frameMs += t - loadWatch.last; } loadWatch.last = t; requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  setInterval(() => {
    const L = recorder.load; const tries = L.tries, skipped = L.skipped, encAvg = L.encN ? L.encMs / L.encN : 0;
    recorder.load = { tries: 0, skipped: 0, encMs: 0, encN: 0 };
    const rafAvg = loadWatch.frames ? loadWatch.frameMs / loadWatch.frames : 0;
    loadWatch.frames = 0; loadWatch.frameMs = 0; loadWatch.last = 0;
    const area = document.getElementById('monitorArea');
    const busy = document.visibilityState !== 'visible' || !area || area.classList.contains('lab-recording') || area.classList.contains('replaying');
    const heavy = (tries >= 5 && skipped / tries >= 0.5) || encAvg >= 150 || rafAvg >= 60;
    // 診断には、画質に関係なく毎秒出す(「高」に下がったあとも、基準を合わせるために見たい)
    if (diagOn) diagSet('重さ(飛ばし/圧縮ms/描き直しms/続いた秒)', `${skipped}/${tries} ${Math.round(encAvg)} ${Math.round(rafAvg)} ${heavy ? loadWatch.heavySec + 1 : 0}${busy ? ' 数えない' : ''}`);
    if (varSettings.qualityKey !== 'max' || busy) { loadWatch.heavySec = 0; return; }
    loadWatch.heavySec = heavy ? loadWatch.heavySec + 1 : 0;
    if (loadWatch.heavySec >= LOAD_HEAVY_SEC) {
      loadWatch.heavySec = 0;
      selectQuality('high', { auto: true });
      showToast('重くなってきたので、画質を「高」に下げました');
    }
  }, 1000);
}

function selectQuality(key, { auto = false } = {}) {
  varSettings.qualityKey = key;
  if (!auto) loadWatch.heavySec = 0; // 自分で選び直したら、重さの数えをやり直す(「最大」を選び直せば、また自動で下げられる)
  diagSet('画質', key);
  const opt = QUALITY_OPTIONS.find((o) => o.key === key);
  recorder.setQuality(opt.width, opt.quality, opt.maxEdge || 0);
  selectRewindSeconds(varSettings.rewindSeconds);
  renderDelaySelector();
  renderQualitySelector();
  applyCaptureSize(opt.capture); // 親機のカメラの取り込みの大きさ(対応していない端末では何もしない)
}

// --- インカメ(前面カメラ)に切り替える(2026-11-03、中山さんの案): 標準のカメラアプリと同じ、画面のボタンで背面⇄前面。親機のカメラだけ ---
// 映像は左右を反転しない(VAR・保存した動画の左右が、実際と同じになるように)。録画中・VAR中は押せない
let facingMode = 'environment'; // 起動時に、実際に開いた向きで上書きする
const btnFlipCam = document.getElementById('btnFlipCam');
const btnDelayFlip = document.getElementById('btnDelayFlip'); // 10秒ディレイの画面にも同じボタンを出す
// 切り替えボタンを出すか(2026-11-26 直し。依頼 2026-11-26-to-coder-flip-camera-and-live-layout.md の1)。
// 前は、ページを開いた直後(カメラの許可の前)に1回だけ数えていた。許可の前は、iPhone の Safari・Edge も Android の Chrome も
// カメラを1つ(名前なし)としか返さないため、許可が毎回いる iPhone では、いつまでも出なかった(外カメラに切り替えられない)。
// いまは: 数が確かなとき(名前が付いて返るとき=許可のあと)にカメラが1つなら隠す。それ以外(2つ以上・数が分からない)は出す。
// カメラが動き出したあと・カメラの抜き差しのたびに数え直す
async function initFlipCam() {
  let n = null; // null = 数が分からない
  try {
    const cams = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
    if (cams.some((d) => d.label)) n = cams.length;
  } catch (err) { /* 数えられないときは、分からない扱い(出す) */ }
  const show = n === null || n >= 2;
  [btnFlipCam, btnDelayFlip].forEach((b) => { if (b) b.hidden = !show; });
}
let flipping = false;
// 親機のカメラを、この向きで開く(切り替え・止まったカメラの再開)。録画中なら、新しい映像で録画を続ける。戻り値: 実際の向き(開けなければ null)
async function openLocalCamera(facing) {
  const opt = QUALITY_OPTIONS.find((o) => o.key === varSettings.qualityKey) || QUALITY_OPTIONS[1];
  const used = await cameraLink.switchLocalCamera(facing, opt.capture);
  if (used) { facingMode = used; writeLocal(FACING_KEY, used); }
  const cap = window.__lab && window.__lab.capture;
  if (used && cap && cap.recording && document.getElementById('monitorArea').classList.contains('lab-recording')) { // 切り替えに失敗して元の向きに戻った場合も、開き直した流れで続ける
    const ok = cap.canSwapStream && await cap.swapStream(cameraLink.localMonitorVideo.srcObject).catch(() => false);
    if (!ok) showToast('録画を続けられませんでした。録画を止めて、もう一度始めてください');
  }
  if (hostZoom) hostZoom.refresh(); // 前面カメラはズームがないことが多い。倍率は1倍から
  return used;
}
async function flipCamera() {
  if (flipping) return;
  // 録画中も、止めずに切り替える(2026-11-26。依頼 2026-11-26-to-videocoder-flip-while-recording.md)。録画は、切り替え後の映像から続く。
  // 「ふつう」の録画方式(コマ送り重視が使えない端末)だけは替えられないので、押せない見た目(薄く)にしてあり、押すと一言だけ出す
  const recording = document.getElementById('monitorArea').classList.contains('lab-recording');
  const cap = window.__lab && window.__lab.capture;
  const ownRec = !!(recording && cap && cap.recording);
  if (ownRec && !cap.canSwapStream) { showToast('この端末では、録画中はカメラを切り替えられません'); return; }
  flipping = true;
  [btnFlipCam, btnDelayFlip].forEach((b) => b && b.classList.add('is-busy'));
  if (!(await openLocalCamera(facingMode === 'user' ? 'environment' : 'user'))) showToast('カメラを切り替えられませんでした');
  [btnFlipCam, btnDelayFlip].forEach((b) => b && b.classList.remove('is-busy'));
  flipping = false;
}
// 別のアプリから戻ったときなどに、止まったカメラを自動で再開する(js/camera-resume.js)。cameraLink.localLent: 素振ログに渡している間(lab/js/suburi-mode.js)
const RESUMING = 'カメラを再開しています';
const btnCamResume = document.createElement('button');
btnCamResume.type = 'button'; btnCamResume.className = 'cam-resume'; btnCamResume.hidden = true;
btnCamResume.textContent = '押すと、カメラを再開します';
document.getElementById('monitorArea').appendChild(btnCamResume);
const camWatch = watchCamera({
  video: cameraLink.localMonitorVideo,
  active: () => document.body.classList.contains('mode-monitor') && liveStartSent && !cameraLink.localLent && !cameraLink.isPaused && !flipping,
  reopen: () => openLocalCamera(facingMode),
  onState: (s) => {
    btnCamResume.hidden = s !== 'failed';
    if (s === 'resuming') showSubBand(RESUMING);
    else if (subBandText() === RESUMING) hideSubBand();
  },
});
btnCamResume.addEventListener('click', () => { btnCamResume.hidden = true; camWatch.retry(); });
if (btnFlipCam && navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
  initFlipCam();
  try { navigator.mediaDevices.addEventListener('devicechange', initFlipCam); } catch (err) { /* 古い端末は、開いたときと映像が出たときだけ */ }
  [btnFlipCam, btnDelayFlip].forEach((b) => { if (!b) return; attachPress(b, { vibrate: 12 }); b.addEventListener('click', flipCamera); });
}

// 親機のカメラの取り込みの大きさを替える。映像の流れは作り直さず、いまの流れに指示する
async function applyCaptureSize([w, h]) {
  try {
    // 欲しい短い辺(画質で決まる)を覚えておく。撮影画面(モードホイール)は、形(縦4:3・横16:9など)とこの短い辺をまとめて頼む。
    // 別々に頼むと、起動直後に「形の頼み」が640×480のまま後から上書きし、「最大」でも480×640のままになっていた(2026-11-22 中山さんの実機の診断)
    cameraLink.wantShort = Math.min(w, h);
    if (cameraLink.onCaptureSize) { await cameraLink.onCaptureSize(); return; }
    const st = cameraLink.localMonitorVideo && cameraLink.localMonitorVideo.srcObject;
    const track = st && st.getVideoTracks()[0];
    if (track) await track.applyConstraints({ width: { ideal: w }, height: { ideal: h } });
  } catch (err) {
    console.warn('取り込みの大きさを替えられませんでした', err);
  }
}

function renderSaveScopeSelector() {
  const container = document.getElementById('saveScopeSelector');
  container.innerHTML = '';
  SAVE_SCOPE_OPTIONS.forEach((opt) => {
    const btn = document.createElement('button');
    btn.textContent = opt.label;
    if (opt.key === varSettings.saveScopeKey) btn.classList.add('btn-active');
    btn.addEventListener('click', () => selectSaveScope(opt.key));
    container.appendChild(btn);
  });
}

function selectSaveScope(key) {
  varSettings.saveScopeKey = key;
  renderSaveScopeSelector();
  updateSaveTarget();
}

function renderAllSettingsSelectors() {
  renderSecondsSelector('rewindSecSelector', rewindOptions(), varSettings.rewindSeconds, selectRewindSeconds);
  renderQualitySelector();
  renderSaveScopeSelector();
  updateBufferNote();
}
renderAllSettingsSelectors();
updateRewindLabel();
initInstallPrompt();
prefetchRelayConfig(); // 中継の合言葉を取りに行く(?relay=0 のときは取らない。js/relay.js)

// 押した手応え(デザインポリシー 2-4)。主要な操作とコマ送りは、対応端末なら押した瞬間に短く振動させる
[['btnRewind', 30], ['btnGoLive', 30], ['btnSaveClip', 30], ['btnShareClip', 30],
 ['btnStepBack', 12], ['btnStepForward', 12], ['btnPlayPause', 12], ['btnSpeed', 0]]
  .forEach(([id, vibrate]) => attachPress(document.getElementById(id), { vibrate }));

// --- イベント配線 ---
initStartScreen({
  monitor: () => { track('role_select', { role: 'start' }); startMonitor(); },
  camera: () => { track('role_select', { role: 'camera' }); startCamera(); },
});
// 初めて開いたときに「はじめる前に」を出す。「1台だけで使う」を選んだ人には、スタート画面の「はじめる」に「前回」の印を付けておく
initPrepPage({ onFirstRunSolo: () => rememberRole('monitor'), onChoice: (choice) => track('prep_choice', { choice }) });
initRoleSurvey();
initJoinedInvite();
// QRを読んで開いた(?join=1234)ときは、準備ページとスタート画面を飛ばして、カメラとして自動で参加する。
// 「前回」の印は変えない(rememberRole を呼ばない)
// アプリ内ブラウザで先へ進ませないときは、準備ページも出さず、自動の参加もしない(カメラが使えないため)
if (inApp.blocked || inApp.leaving) document.documentElement.classList.remove('needs-prep');
// アプリ内ブラウザで先へ進ませないときは、スタート画面(または案内)を出す。隠したままにしない
if (inApp.blocked || inApp.leaving) document.documentElement.classList.remove('auto-start');
const qrJoinCode = parseJoinParam(window.location.search);
if (qrJoinCode && !inApp.blocked && !inApp.leaving) {
  document.documentElement.classList.remove('needs-prep');
  startCamera({ focus: false });
  codeInput.fill(qrJoinCode);
  connectToMonitor(qrJoinCode, parseJoinMethod(window.location.search));
}
// ふつうに開いたときも、準備ページとスタート画面を飛ばして、「はじめる」を押したあとの画面(撮影画面)へ進む。
// ?front=1 のときだけ、今までのスタート画面を出す(戻すとき・比べるとき用)。?start=1 は付いていても動きは同じ(集計用)。
// 「前回」の印は変えない。「最初の画面に戻る」矢印を押すと、?front=1 のスタート画面に戻る(番号を手で入れて参加する入口)。
// アプリ内ブラウザで先へ進ませないとき・?join= のときは、何もしない
const showFront = /[?&]front=1(&|$)/.test(window.location.search);
if (!showFront && !qrJoinCode && !inApp.blocked && !inApp.leaving) {
  // role_select は送らない(「はじめる」を選んだ人の数と混ざるため)。着いたことは live_start で数える
  startMonitor();
}
document.getElementById('btnDisconnect').addEventListener('click', leaveCameraSending);

// --- 最初の画面に戻る(はじめた端末・カメラで参加の「参加する前」) ---
// 画面の状態(カメラ・通信・録画・画面を消さない設定)をひとつずつ片付けると取りこぼしやすいので、
// 開き直して最初の画面から始める。表示するのは「他のカメラがつながっていない・録画していない」ときだけ(css/style.css の .back-start)
function backToStartScreen() {
  try { sessionStorage.setItem(RETURNED_KEY, '1'); } catch (err) { /* 数え直すだけ */ }
  window.location.replace(window.location.pathname + '?front=1');
}
['btnBackStart', 'btnJoinBack'].forEach((id) => {
  const btn = document.getElementById(id);
  if (!btn) return;
  attachPress(btn, { vibrate: 12 });
  btn.addEventListener('click', backToStartScreen);
});

// --- 最初のVARの前の一言(「押すと直前を見返せます」)。最初のVARを押したら、その端末では出さない ---
const VAR_USED_KEY = 'kendo-var-var-used';
const varHint = document.getElementById('varHint');
function hasUsedVar() {
  return readLocal(VAR_USED_KEY) === '1'; // 読めない端末では毎回出す
}
function markVarUsed() {
  if (varHint) varHint.hidden = true;
  writeLocal(VAR_USED_KEY, '1');
}
if (varHint && !hasUsedVar()) varHint.hidden = false;

const playerToolbar = document.getElementById('playerToolbar');
const saveRow = document.getElementById('saveRow');
const monitorArea = document.getElementById('monitorArea');
// リプレイの全画面表示での、操作の出し入れ・タップ・2回タップ・2本指の拡大・なぞり(js/replay-ui.js)。
// 拡大となぞりは、使われたかどうかをVAR1回につき1度だけ数える
const replayUi = createReplayUi({
  area: monitorArea,
  stage: document.querySelector('.stage-video'),
  canvas: document.getElementById('displayCanvas'),
  zoomBadge: document.getElementById('zoomBadge'),
  player,
  onZoom: () => track('var_zoom'),
  onScrub: () => track('var_scrub'),
  // 並べて見ているとき、触ったカメラを1つずつ見る形にする
  onGridTap: (point) => {
    const camId = player.tileAt(point.x, point.y);
    if (camId) applyReplayView('single', camId);
  },
});
const BACK_TO_REPLAY_MS = 3000; // 2026-11-15 6秒→3秒(中山さん「長い。鬱陶しい」)
const BACK_TO_REPLAY_MS_OLD = 6000; // 「元に戻す」(さっきのVARに戻る)を出しておく時間。画面の下のボタンではなく、トーストで出す(2026-10-30)
let backToReplayPoint = null;
let backToReplayTimer = null;

// リプレイ中だけ見せる操作(コマ送り・再生・保存・LIVEに戻る)の表示を切り替える
function setReplayUI(isReplay, { newVar = false } = {}) {
  playerToolbar.classList.toggle('show', isReplay);
  saveRow.classList.toggle('show', isReplay);
  monitorArea.classList.toggle('replaying', isReplay); // リプレイ中は映像を全画面にして操作を重ねる(css の「VARリプレイの全画面」)
  if (isReplay && gearNotePending) { gearNotePending = false; showGearNote('⚙で画質を上げられます'); }
  if (isReplay) replayUi.enter({ newSession: newVar }); // 操作を出した状態で始める。拡大は元の大きさ
  else replayUi.leave();
  updateStateBand();
  syncReplayViewUi(); // 並べて見る形の印と「並べる」ボタン(カメラの切り替えボタンも描き直す)
}

// --- リプレイの見え方(並べて見る / 1つずつ見る)。2026-10-16 技術マネージャーの依頼 ---
// 2台以上の映像があれば、並べて見る形から始める。最後に使った見え方は、この端末の中だけに覚えておく
const REPLAY_VIEW_KEY = 'kendoVar.replayView';
function savedReplayView() {
  return readLocal(REPLAY_VIEW_KEY);
}
function rememberReplayView(view) {
  writeLocal(REPLAY_VIEW_KEY, view);
}
// VARに入る・リプレイに戻るときの見え方。描き直しは呼んだ側(rewind・resumeAt)が行う
function chooseReplayView() {
  const view = player.canGrid() && savedReplayView() !== 'single' ? 'grid' : 'single';
  return player.setView(view, { render: false });
}
// 見え方の印(CSSの .grid-view)と、指の操作の扱いを今の見え方に合わせる
function syncReplayViewUi() {
  const grid = player.isReplay && player.view === 'grid';
  monitorArea.classList.toggle('grid-view', grid);
  replayUi.setGrid(grid);
  renderCamSelector(cameraLink.getAllSources());
  updateSaveTarget();
}
// 並べて見ているときだけ、保存ボタンの中に「どのカメラを保存するか」を小さく出す
// (並べた形では「選択中」が画面から分かりにくいため。1つずつ見る形では、見ているカメラなので出さない)
function updateSaveTarget() {
  const el = document.getElementById('saveTarget');
  if (!el) return;
  const grid = player.isReplay && player.view === 'grid';
  if (!grid) { el.hidden = true; return; }
  el.textContent = varSettings.saveScopeKey === 'all'
    ? '全カメラ'
    : (recorder.getLabel(player.currentCamId) || 'カメラ');
  el.hidden = false;
}
// 切り替えたことが分かるよう、映像を短く浮かび上がらせる(--dur-base。動きを減らす設定では出ない)
function flashViewChange() {
  const canvas = document.getElementById('displayCanvas');
  canvas.classList.remove('view-in');
  void canvas.offsetWidth;
  canvas.classList.add('view-in');
}
// 見え方を切り替える(見ている時刻はそのまま)。camId: 1つずつ見る形にするとき、見るカメラ
function applyReplayView(view, camId) {
  if (!player.isReplay) return;
  if (view === 'single') {
    player.setView('single', { render: false });
    if (camId && camId !== player.currentCamId) player.switchAngle(camId);
    else player._renderCurrentFrame();
  } else {
    player.setView('grid');
  }
  rememberReplayView(player.view);
  syncReplayViewUi();
  flashViewChange();
  replayUi.showControls();
}
// 並べて見ていてカメラが減り、自動で1つずつ見る形に戻ったとき
player.onViewChanged = () => syncReplayViewUi();
// 端末を回したら、並べ方(左右・上下・2×2)を新しい画面の形で選び直す
window.addEventListener('resize', () => {
  if (player.isReplay && player.view === 'grid') player._renderCurrentFrame();
});

// ブラウザの全画面表示(対応する端末だけ)。VARに入ったときに入り、LIVEに戻ったら解除する。
// iPhoneのブラウザは対応していないので何もしない。ホーム画面から開いていれば、すでにアドレスバーはない
function enterBrowserFullscreen() {
  try {
    const el = document.documentElement;
    if (getDisplayMode() === 'home_screen' || !document.fullscreenEnabled || !el.requestFullscreen || document.fullscreenElement) return;
    const result = el.requestFullscreen({ navigationUI: 'hide' });
    if (result && result.catch) result.catch(() => { /* 断られても、そのまま使える */ });
  } catch (err) { /* 全画面にできなくても、そのまま使える */ }
}

// 「録画」を押して入った全画面は、撮影が終わってもそのまま(LIVEに戻る・ディレイを終えるでは解除しない)。
// ブラウザ側で解除されたら、この印を外す(次に「録画」を押したときに、また入る)
let keepFullscreen = false;
let pendingKeep = false;
let fsExitAt = 0; // 全画面から出た時刻(自分で出たあと、すぐ入り直さないための印)
let fsEnterLand = false;
document.addEventListener('fullscreenchange', () => {
  const land = window.innerWidth > window.innerHeight;
  if (document.fullscreenElement) { keepFullscreen = pendingKeep; pendingKeep = false; fsEnterLand = land; }
  else {
    keepFullscreen = false;
    // 向きを変えたせいで解除された(横で入って縦に戻した、など)ときは「自分で出た」ではない。すぐ入り直せるようにする(2026-11-26 中山さん「横→縦を繰り返すと全画面にならない」)
    if (land === fsEnterLand) fsExitAt = Date.now();
  }
});
// 撮影画面は、何か触った瞬間に全画面に入る(中山さん 2026-11-26「なにか触った瞬間に全画面」)。
// ブラウザの決まりで、押す・触る操作の中でしか入れない。指を離した瞬間(pointerup)でも入れるので、ホイールを横にスワイプしただけ(クリックにならない)でも入る。
// 自分で全画面から出た直後(20秒)は、勝手に入り直さない(アドレスバーを使いたくて出たのかもしれない)。「全画面」ボタンはいつでも入る
function fsTouch(e) {
  const t = e.target;
  const btn = t.closest && t.closest('#mwFs');
  const anyTap = document.body.classList.contains('mode-monitor') && !document.fullscreenElement
    && (btn || Date.now() - fsExitAt > 20000) && !(t.closest && t.closest('[role="dialog"], dialog'));
  const rec = e.type === 'click' && t.closest && t.closest('#labRec');
  if (!btn && document.body.classList.contains('cam-guide-on')) return; // カメラの許可の案内が出ている間は入らない(アドレス欄を使うため)
  if (!anyTap && (!rec || document.getElementById('monitorArea').classList.contains('lab-recording'))) return; // 録画を始めるときだけ
  pendingKeep = true;
  enterBrowserFullscreen(); // 触った操作の中で呼ぶ(ブラウザの決まり)
  setTimeout(() => { pendingKeep = false; }, 1500); // 全画面に入れなかったときの後始末
}
document.addEventListener('pointerup', fsTouch, true);
document.addEventListener('click', fsTouch, true);

// 横向きにしたのに全画面でないとき、1回だけ「押すと全画面」と知らせる(Android の Chrome など、全画面に入れる端末だけ)
let fsHintShown = false;
function maybeHintFullscreen() {
  if (document.body.classList.contains('cam-guide-on')) return; // カメラの許可の案内が先
  if (cameraLink.localLent) return; // 素振ログを測っている間は、測る画面の知らせを優先する
  if (!document.fullscreenEnabled && document.body.classList.contains('mode-monitor') && window.innerWidth > window.innerHeight) { maybeShowHomeNudgeLandscape(); return; } // iPhone: 全画面にできないので、ホーム画面への追加を1回だけ勧める
  if (fsHintShown || document.fullscreenElement || !document.fullscreenEnabled || getDisplayMode() === 'home_screen') return;
  if (!document.body.classList.contains('mode-monitor') || window.innerWidth <= window.innerHeight) return;
  fsHintShown = true;
  showToast('画面を押すと全画面になります');
}
window.addEventListener('resize', () => setTimeout(maybeHintFullscreen, 400));
setTimeout(maybeHintFullscreen, 3000); // 横向きで開いたとき(向きを変えなくても)

function exitBrowserFullscreen() {
  // 一度入った全画面は、VARを閉じても・ディレイを止めても出ない(出入りのたびにChromeの「上からスワイプで終了」の案内が出て邪魔だった。中山さん 2026-11-15)。
  // 抜けたいときは、上からスワイプ(ブラウザの操作)
  if (document.body.classList.contains('mode-monitor')) return;
  try {
    if (keepFullscreen || !document.fullscreenElement || !document.exitFullscreen) return;
    const result = document.exitFullscreen();
    if (result && result.catch) result.catch(() => {});
  } catch (err) { /* 解除できなくても、そのまま使える */ }
}

function hideBackToReplay() {
  clearTimeout(backToReplayTimer);
  // 「元に戻す」のトーストが出ているときは、閉じる(別のVARに入ったあとに押されないように)
  const toastEl = document.getElementById('toast');
  if (backToReplayPoint && toastEl && toastEl.classList.contains('has-action')) toastEl.classList.remove('show');
  backToReplayPoint = null;
}

let varPreparing = false;
document.getElementById('btnRewind').addEventListener('click', async () => {
  if (player.delayMode) { // ディレイ中のVAR(2026-11-06 依頼): ディレイは止めず、ためてある動画から直近の写真を作って、今のVARに入る
    if (player.isReplay || varPreparing) return;
    if (player.delayHasCodec()) {
      varPreparing = true;
      const t0 = performance.now();
      let ok = false;
      try { ok = await player.prepareVarFromDelay(varSettings.rewindSeconds); } catch (err) { console.error(err); }
      diagTime('ディレイ中のVAR: 写真を作るms', performance.now() - t0);
      varPreparing = false;
      if (!ok || !player.delayMode) { showToast('見返せる映像がまだありません。'); return; }
    }
    monitorArea.classList.remove('delaying'); // VARの操作を出す(ディレイの全画面の隠しを外す)
  }
  enterVar();
});
function enterVar() {
  // 一瞬止めて(ため)から、キュッと巻き戻してリプレイに入る。値は css/style.css の --var-hold / --var-sweep
  recorder.hold(); // 見返している間は、録画の古いコマを捨てない(場面がずれないように)
  chooseReplayView(); // 2台以上なら並べて見る形から(最後に1つずつ見る形を使っていたら、そちら)
  const ok = player.rewind(varSettings.rewindSeconds, cameraLink.activeSource, {
    holdMs: motionMs('--var-hold'),
    sweepMs: motionMs('--var-sweep'),
  });
  if (!ok) {
    recorder.release();
    if (player.delayMode) monitorArea.classList.add('delaying');
    showToast('見返せる映像がまだありません。');
    return;
  }
  dismissRoleSurvey(); // 立場の問いが開いたまま次のVARに入ったら、閉じる
  markVarUsed();
  track('var_open', { cameras: cameraLink.getAllSources().filter((src) => src.connected).length });
  hideBackToReplay();
  enterBrowserFullscreen(); // 押した操作の中で呼ぶ(ブラウザの決まり)
  setReplayUI(true, { newVar: true });
}
// Androidの「戻る」(画面下の◀・スワイプ)で、ページを離れずにLIVEに戻る。VARの再生中だけ、履歴を1つ積んでおく(2026-11-14)
(() => {
  const area = document.getElementById('monitorArea');
  if (!area || !window.history || !history.pushState) return;
  let pushed = false;
  new MutationObserver(() => {
    const rep = area.classList.contains('replaying');
    if (rep && !pushed) { try { history.pushState({ mitoriVar: 1 }, ''); pushed = true; } catch (err) { /* 積めない環境は、今までどおり */ } }
    else if (!rep && pushed) { pushed = false; if (history.state && history.state.mitoriVar) history.back(); } // ボタンで戻ったときは、積んだ分を外す
  }).observe(area, { attributes: true, attributeFilter: ['class'] });
  window.addEventListener('popstate', () => {
    if (pushed && area.classList.contains('replaying')) { pushed = false; document.getElementById('btnGoLive').click(); }
  });
})();
document.getElementById('btnGoLive').addEventListener('click', () => {
  // 押し間違いに備えて、見ていた場面を少しの間だけ控えておく
  const point = player.getResumePoint();
  player.goLive();
  recorder.release(); // 録画を既定の長さに切り詰める
  setReplayUI(false);
  if (player.delayMode) { returnToDelay(); return; } // ディレイ中だったときは、ディレイの表示に戻る
  exitBrowserFullscreen();
  if (point) {
    hideBackToReplay();
    backToReplayPoint = point;
    backToReplayTimer = setTimeout(hideBackToReplay, BACK_TO_REPLAY_MS);
    // 下のボタンは増やさず、トーストで「元に戻す」を出す(ポリシー 3章)。「VAR」と「VARに戻る」が並んで紛らわしかった
    showToast('LIVEに戻りました', { duration: BACK_TO_REPLAY_MS, low: true, action: { label: '元に戻す', onClick: resumeLastVar } });
  }
  maybeAskRole(); // 見返し終わった直後に、立場を聞く(条件は role-survey.js)
  maybeShowHomeNudge(); // ホーム画面への追加を勧める(条件は home-nudge.js)
});
function returnToDelay() {
  monitorArea.classList.add('delaying');
  if (player.delayHasCodec()) recorder.setSuspended(true); // 動画方式: VAR用に作った写真は捨てる(ディレイ中は写真をためない)
  player.resumeDelayAfterVar();
}
function resumeLastVar() {
  dismissRoleSurvey(); // 戻る操作の直後に、立場の問いが出てしまわないようにする
  const point = backToReplayPoint;
  clearTimeout(backToReplayTimer);
  backToReplayPoint = null;
  if (!point) return;
  recorder.hold();
  chooseReplayView();
  if (!player.resumeAt(point)) {
    recorder.release();
    showToast('VARの映像が残っていません。');
    return;
  }
  enterBrowserFullscreen();
  setReplayUI(true);
}

// 保存する範囲: 今見ている場面の前後(中山さん決定、2026-10-14)。録画の端にかかるときは、ある分だけ
const SAVE_BEFORE_MS = 5000;
const SAVE_AFTER_MS = 5000;

// 撮影時刻で、見ている場面の前後だけを切り出す(カメラどうしは同じ時計で記録しているので、全カメラでも同じ時間帯になる)
function framesAround(frames, centerTs) {
  if (centerTs == null) return frames;
  return frames.filter((f) => f.ts >= centerTs - SAVE_BEFORE_MS && f.ts <= centerTs + SAVE_AFTER_MS);
}

// VAR設定の「保存するカメラ」に応じて、保存するクリップの対象を組み立てる
function buildSaveTargets() {
  const sources = cameraLink.getAllSources();
  const point = player.getResumePoint(); // 今見ている場面(カメラと撮影時刻)
  const centerTs = point ? point.ts : null;
  if (varSettings.saveScopeKey === 'all') {
    return sources
      .map((src) => ({ id: src.id, label: src.label, frames: framesAround(recorder.getFrames(src.id), centerTs) }))
      .filter((t) => t.frames.length > 0);
  }
  const src = sources.find((s) => s.id === player.currentCamId);
  const label = src ? src.label : 'カメラ';
  return [{ id: player.currentCamId, label, frames: framesAround(recorder.getFrames(player.currentCamId), centerTs) }];
}

const SAVED_NOTICE_MS = 1800; // 「保存しました」を出しておく時間
// 保存中はサブ帯で「保存中」を出す。手が震えて二度押ししても、二重に書き出さない
let savingClip = false;
document.getElementById('btnSaveClip').addEventListener('click', async () => {
  if (savingClip || sharingClip) return;
  savingClip = true;
  showSubBand('保存中');
  try {
    const saved = await saveClip(buildSaveTargets(), recorder.fps, {
      // 書き出しが終わった時点で「保存しました」を短く出す(共有画面が開く前に知らせる)
      onEncoded: (count) => {
        showSubBand(count > 1 ? `${count}件を保存しました` : '保存しました', { autoHideMs: SAVED_NOTICE_MS });
        track('clip_save', { count, all_cameras: varSettings.saveScopeKey === 'all' });
      },
    });
    if (saved) offerAppShare(); // 保存の直後だけ「仲間に送る」を出す(共有画面を閉じたあと)
  } finally {
    if (subBandText() === '保存中') hideSubBand(); // 失敗・データなしのときは「保存中」だけ消す
    savingClip = false;
  }
});
// 共有: 今見ている場面を、保存せずに共有の画面で送る(使えない端末ではボタンを出さない)
const btnShareClip = document.getElementById('btnShareClip');
if (btnShareClip && canShareVideoFiles()) btnShareClip.hidden = false;
let sharingClip = false;
if (btnShareClip) btnShareClip.addEventListener('click', async () => {
  if (sharingClip || savingClip) return;
  sharingClip = true;
  showSubBand('準備中');
  let files = [];
  try {
    files = await encodeClipFiles(buildSaveTargets(), recorder.fps);
  } catch (err) { files = []; }
  if (subBandText() === '準備中') hideSubBand();
  try {
    if (files.length === 0) { showToast('準備できませんでした'); return; }
    const r = await shareVideoFiles(files, 'MITORI クリップ');
    // 準備に時間がかかって、押した操作の効力が切れたときは、もう一度押してもらう
    if (r === 'blocked') showToast('準備ができました', { duration: 8000, action: { label: '共有', onClick: () => shareVideoFiles(files, 'MITORI クリップ') } });
    else if (r === 'failed') showToast('共有できませんでした');
  } finally {
    sharingClip = false;
  }
});
document.getElementById('btnPauseAll').addEventListener('click', () => {
  const paused = cameraLink.togglePauseAll();
  syncRecorderPauseState(cameraLink.getAllSources());
  updateStateBand();
  updatePauseButtonIcon(paused);
  if (!paused) camWatch.retry(); // 休んでいる間に止まっていたら、開き直す
});
document.getElementById('btnStepBack').addEventListener('click', () => player.stepFrame(-1));
document.getElementById('btnPlayPause').addEventListener('click', () => player.togglePlayPause());
document.getElementById('btnStepForward').addEventListener('click', () => player.stepFrame(1));
document.getElementById('btnSpeed').addEventListener('click', () => player.cycleSpeed());
document.getElementById('seekBar').addEventListener('input', (e) => player.onSeekInput(e.target.value));

document.getElementById('btnHelp').addEventListener('click', openHelp);
// ヘルプの一番上の「はじめる前に」から、準備ページをいつでも開ける
document.getElementById('btnOpenPrep').addEventListener('click', () => {
  closeHelp();
  openPrep();
});
// ヘルプの「立場を答える・変える」。ヘルプを閉じて、立場のシートを出す
document.getElementById('btnOpenRole').addEventListener('click', () => {
  closeHelp();
  openRoleSurveyFromHelp();
});
document.getElementById('btnLineContact').addEventListener('click', () => track('line_open'));
document.getElementById('btnHelpInline').addEventListener('click', openHelp); // 横向き時の親機用
document.getElementById('btnCloseHelp').addEventListener('click', closeHelp);
helpOverlay.addEventListener('click', closeHelp);

// --- 遅れて映す(2026-10-30 依頼 delay-display): ⚙から秒数を選ぶと、いま − N秒 の映像を全画面で流し続ける ---
const DELAY_OPTIONS = [10, 20, 30];
const delaySecSelector = document.getElementById('delaySecSelector');
function renderDelaySelector() {
  delaySecSelector.innerHTML = '';
  DELAY_OPTIONS.filter((sec) => sec <= varSettings.bufferSeconds).forEach((sec) => {
    const btn = document.createElement('button');
    btn.textContent = `${sec}秒`;
    btn.addEventListener('click', () => startDelayDisplay(sec));
    delaySecSelector.appendChild(btn);
  });
}
renderDelaySelector();
selectQuality(DEFAULT_QUALITY_KEY);
watchLoad();
// ⚙「なめらか(60コマ)」(2026-11-17)。親機のカメラだけ
function renderSmoothSelector() {
  const box = document.getElementById('smoothSelector');
  if (!box) return;
  box.innerHTML = '';
  [['off', 'ふつう'], ['on', 'なめらか(60コマ)']].forEach(([k, label]) => {
    const b = document.createElement('button');
    b.textContent = label;
    if ((k === 'on') === isSmooth60()) b.classList.add('btn-active');
    b.addEventListener('click', () => { setSmooth60(k === 'on'); renderSmoothSelector(); });
    box.appendChild(b);
  });
}
renderSmoothSelector();
initSmooth60({
  trackGetter: () => { const st = cameraLink.localMonitorVideo && cameraLink.localMonitorVideo.srcObject; return st ? st.getVideoTracks()[0] : null; },
  video: cameraLink.localMonitorVideo,
});
let delayStarting = false;
async function startDelayDisplay(sec) {
  if (player.delayMode && !player.isReplay) { changeDelaySec(sec); return; } // ディレイ中に秒数を選んだら、止めずに切り替える(2026-11-22)
  if (player.isReplay || player.delayMode || delayStarting) return;
  if (!hasAnyVideo()) { cameraGuide.nudge(); return; }
  delayStarting = true;
  diagSet('ディレイ秒', sec);
  closeSettings();
  // 動画専用の部品が使える端末では、そちらで圧縮する(使えなければ、今までの写真方式)。映像の長い辺は、選んだ画質に合わせる
  const opt = QUALITY_OPTIONS.find((o) => o.key === varSettings.qualityKey) || QUALITY_OPTIONS[1];
  let codec = null;
  try { codec = await DelayCodec.create(recorder, opt.maxEdge || Math.max(...opt.capture)); } catch (err) { codec = null; }
  delayStarting = false;
  if (player.isReplay || player.delayMode) return;
  if (!codec) diagSet('ディレイ方式', '写真');
  let delayStartSent = false; // 始めるごとに1回だけ(VARから戻ったときの出し直しでは送らない)
  player.startDelay(sec, {
    codec,
    varSec: varSettings.rewindSeconds,
    keepSec: delayKeepSec(),
    onFallback: () => { recorder.setSuspended(false); recorder.setDurationSec(Math.max(delayKeepSec(), varSettings.rewindSeconds) + 3); },
    onCodecLive: () => recorder.setSuspended(true), // 動画がN秒たまって動画に切り替わったら、写真をためるのを止める(CPUと熱を減らす)
    onState: (ready, remain) => {
      setBandState(ready ? 'delay' : 'delayWait');
      if (!delayStartSent) showDelayCountdown(ready, remain); // 始めてから映るまでのカウントダウン(VARから戻ったときは出さない)
      if (ready && !delayStartSent) { delayStartSent = true; track('delay_start', { delay_sec: sec }); } // ディレイ表示が実際に始まったとき
      updateDelayBand();
    },
  });
  // 写真は、ディレイの秒数ぶんまで伸ばしてためる(VAR用にためてある分から、押した瞬間に映し始める。足りない分だけ待つ)。
  // 動画方式は、動画がたまったら写真をやめる(onCodecLive)。写真方式は、このまま写真で映す
  recorder.setDurationSec(Math.max(delayKeepSec(), varSettings.rewindSeconds) + 3);
  // (写真方式の注: ディレイ中もVARで戻れるよう、VARの秒数ぶんは持つ。いま−N秒より古い写真は要らないので捨てる)
  monitorArea.classList.add('delaying');
  setBandState('delayWait');
  enterBrowserFullscreen();
}
// ディレイの途中で秒数を変えられるよう、選べるいちばん長い秒数ぶんを持っておく(動画方式なら30秒でも数十MB)
function delayKeepSec() { return Math.max(...DELAY_OPTIONS.filter((s) => s <= varSettings.bufferSeconds)); }
// 帯の言葉: 「10秒前の映像」(中山さん 2026-11-22「シンプルに」)。長くした秒数がたまるまでは「10秒前の映像 → 20秒まで あと8秒」
let delayBandTimer = null;
function updateDelayBand() {
  const t = document.querySelector('#stateBand .state-band-text');
  if (!t || !player.delayMode) return;
  const wait = player.delayPendingSec();
  const want = `${player.delaySec}秒前の映像`;
  if (t.textContent !== want) t.textContent = want;
  // 長くした秒数がたまるまでは、下の小さい帯に「あと8秒で20秒に」
  const sub = wait ? `あと${wait}秒で${player.delayWant}秒に` : '';
  if (sub) { delaySubShown = sub; showSubBand(sub); }
  else if (delaySubShown) { if (subBandText() === delaySubShown) hideSubBand(); delaySubShown = ''; }
}
let delaySubShown = '';
function changeDelaySec(sec) {
  diagSet('ディレイ秒', sec);
  player.setDelaySec(sec);
  updateDelayBand();
  clearInterval(delayBandTimer);
  delayBandTimer = setInterval(() => { if (!player.delayMode || !player.delayPendingSec()) clearInterval(delayBandTimer); updateDelayBand(); }, 500);
}

// ディレイを始めてから映るまでの間、画面の真ん中に大きく残り秒数を出す(何も映らないと不安。中山さん 2026-11-18「マリカみたいに」)。
// 映り始めたら「スタート!」を一瞬出して消す
const delayCountdown = (() => { const el = document.createElement('div'); el.className = 'delay-countdown'; el.setAttribute('aria-live', 'polite'); el.hidden = true; monitorArea.appendChild(el); return el; })();
let countdownLast = null; let countdownTimer = null;
function showDelayCountdown(ready, remain) {
  clearTimeout(countdownTimer);
  if (ready) {
    if (delayCountdown.hidden) return;
    countdownLast = null;
    delayCountdown.innerHTML = '<span class="go">スタート!</span>';
    countdownTimer = setTimeout(hideDelayCountdown, 900);
    return;
  }
  const n = Math.max(1, Math.ceil(Number(remain) || 0));
  delayCountdown.hidden = false;
  if (n === countdownLast) return;
  countdownLast = n;
  delayCountdown.innerHTML = `<span class="n${n <= 3 ? ' last' : ''}">${n}</span>`;
}
function hideDelayCountdown() { clearTimeout(countdownTimer); delayCountdown.hidden = true; delayCountdown.innerHTML = ''; countdownLast = null; }
function stopDelayDisplay() {
  if (!player.delayMode) return;
  const seen = delayCountdown.hidden || !!delayCountdown.querySelector('.go'); // さっきの映像が映るところまで見たか
  hideDelayCountdown();
  clearInterval(delayBandTimer);
  if (delaySubShown) { if (subBandText() === delaySubShown) hideSubBand(); delaySubShown = ''; }
  const t0 = performance.now();
  player.stopDelay();
  diagTime('ディレイ終了: 止める部分ms', performance.now() - t0);
  recorder.setSuspended(false);
  recorder.setDurationSec(varSettings.bufferSeconds); // VAR用の長さに戻す(捨てた分は、ためなおし)
  monitorArea.classList.remove('delaying');
  exitBrowserFullscreen();
  updateStateBand();
  if (seen) maybeShowHomeNudge(); // VARのあとと同じ(条件は home-nudge.js)
}
document.getElementById('btnDelayExit').addEventListener('click', stopDelayDisplay);
attachPress(document.getElementById('btnDelayExit'), { vibrate: 12 });

document.getElementById('btnSettings').addEventListener('click', openSettings);
document.getElementById('btnCloseSettings').addEventListener('click', closeSettings);
settingsOverlay.addEventListener('click', closeSettings);

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeHelp();
    closeSettings();
    closeJoinQr();
  }
});

// 録画の部品(lab/js/main.js)に、接続とカメラの映像を貸し出す。
// 録画は通常のページ(index.html)と試作ページ(lab/multi-rec.html、<html data-lab>)の両方で動く
{
  window.kendoVarApp = {
    openLocalCamera, // 素振ログで替えた向きを引き継ぐ(lab/js/suburi-mode.js)
    cameraLink,
    recorder,
    player,
    getRole: () => (document.body.classList.contains('camera-sending') ? 'camera' : document.body.classList.contains('mode-monitor') ? 'monitor' : ''),
    getCameraNumber: () => cameraNumber,
  };
  document.dispatchEvent(new CustomEvent('kendovar-app-ready'));
}

// 確認用: ?mockcams=2 のとき、2台目をつながったことにする(js/dev-mock.js)。通常は読み込まれない
{
  const m = /[?&]mockcams=(\d)/.exec(window.location.search);
  if (m) import('./dev-mock.js').then((mod) => mod.installMockCams(cameraLink, Number(m[1]))).catch(() => {});
}

// ?diag=1 のとき: カメラの取り込みの大きさと、端末の情報を数字に出す(js/diag.js)
if (diagOn) {
  diagSet('版(app/なめらか)', `11-22b / ${SMOOTH60_VER}`); // 古いファイルが端末に残っていないかの確認用。直したら数字を進める
  diagSet('端末', navigator.userAgent.slice(0, 80));
  setInterval(() => {
    const v = cameraLink.localMonitorVideo;
    if (v && v.videoWidth) diagSet('カメラの取り込み', `${v.videoWidth}x${v.videoHeight}`);
    // ズームの確認用(2026-11-03、光学ズームが使えるかの切り分け): 使っているカメラ・いまの倍率・倍率の範囲
    try {
      const t = v && v.srcObject && v.srcObject.getVideoTracks()[0]; // 親機のカメラ
      if (t) {
        const st = t.getSettings(); const cp = t.getCapabilities ? t.getCapabilities() : {};
        diagSet('カメラ名', t.label || '不明');
        diagSet('カメラの向き', st.facingMode || '不明');
        // 取り込みが小さいときの切り分け用(2026-11-22): なめらか(60コマちょうど)の有無・コマ数・頼んだ短い辺・カメラが出せる最大
        diagSet('なめらか/コマ数/頼んだ短い辺/最大', `${isSmooth60() ? 'オン' : 'オフ'} / ${st.frameRate ? Math.round(st.frameRate) : '?'} / ${cameraLink.wantShort || '?'} / ${cp.width && cp.height ? `${cp.width.max}x${cp.height.max}` : '?'}`);
        diagSet('いまのズーム', st.zoom != null ? Number(st.zoom).toFixed(2) : 'なし');
        diagSet('ズームの範囲', cp.zoom ? `${cp.zoom.min}〜${cp.zoom.max} 刻み${cp.zoom.step}` : 'なし');
        diagSet('カメラが対応している項目', Object.keys(cp).join(','));
      }
    } catch (e) { /* 取れないときは出さない */ }
  }, 1000);
  // 端末にあるカメラの一覧(レンズごとに別のカメラとして出る端末もある)
  if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
    const listCams = () => navigator.mediaDevices.enumerateDevices().then((ds) => {
      const cams = ds.filter((d) => d.kind === 'videoinput');
      diagSet('カメラの数', cams.length);
      cams.forEach((d, i) => diagSet(`カメラ一覧${i + 1}`, d.label || '(名前なし)'));
    }).catch(() => {});
    listCams(); setTimeout(listCams, 4000); // 許可が出たあとに名前が見えるようになる
  }
}
