// camera-guide.js: 自分のカメラの映像がまだないときに、映像の場所へ出す案内(2026-12-25)。
// - waiting: 許可を待っている間。何のための許可かを伝える / denied: 許可がない / busy: ほかのアプリが使っている / nocam: カメラがない(スマホで開くQR)
// - 以前は短い知らせだけで、消えたあとは紺一色の画面が残っていた
// - 操作のボタンは隠さない(カメラのないパソコンも、「カメラを追加」でスマホの映像を見られる)
import { attachPress } from './press-feedback.js';
import { createQrSvg } from './join-qr.js';

const PHONE_URL = 'https://kendovar.jp/?utm_source=pc_qr&openExternalBrowser=1';
const WAIT_MS = 600; // 前に許可した端末では、すぐ映る。その間に案内がちらつかないようにする

const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

// | は、折り返してよい所(言葉の途中で折り返さないように、かたまりごとに置く)
const TEXT = {
  waiting: () => ({ title: 'カメラを許可すると、|自分が映ります', body: '映像は、|この端末の中だけにあります。' }),
  denied: () => ({
    title: 'カメラを許可すると、|自分が映ります',
    body: isStandalone() ? '端末の設定で、|カメラを「許可」にしてください。' : 'アドレス欄の左の印を押して、|カメラを「許可」にしてください。',
    button: 'もう一度開く',
  }),
  busy: () => ({ title: 'カメラは、|ほかのアプリで使用中です', body: 'そのアプリを閉じてから、|開き直してください。', button: 'もう一度開く' }),
  nocam: () => ({ title: 'スマホで開くと、|自分が映ります', body: 'スマホのカメラで|読み取ってください。', qr: true }),
};

// getUserMedia の失敗の名前から、出す案内を決める
export function guideKindOf(err) {
  const name = err && err.name;
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') return 'nocam';
  if (name === 'NotReadableError' || name === 'TrackStartError' || name === 'AbortError') return 'busy';
  return 'denied';
}

// parent: 案内を置く要素 / onRetry: 「もう一度開く」を押したとき・あとから許可されたとき
export function createCameraGuide({ parent, onRetry }) {
  const el = document.createElement('div');
  el.className = 'cam-guide';
  el.setAttribute('role', 'status');
  el.hidden = true;
  parent.appendChild(el);
  let kind = null;
  let waitTimer = null;

  function show(next) {
    clearTimeout(waitTimer);
    kind = next;
    const t = TEXT[next]();
    el.innerHTML = '';
    const add = (tag, className, text) => {
      const node = document.createElement(tag);
      node.className = className;
      text.split('|').forEach((part) => { const span = document.createElement('span'); span.textContent = part; node.appendChild(span); });
      el.appendChild(node);
      return node;
    };
    add('p', 'cam-guide-title', t.title);
    if (t.qr) {
      const box = add('div', 'cam-guide-qr', '');
      createQrSvg(PHONE_URL, 'スマホで MITORI を開くQRコード').then((svg) => { if (svg) box.innerHTML = svg; else box.remove(); });
    }
    add('p', 'cam-guide-body', t.body);
    if (t.button) {
      const button = add('button', 'cam-guide-btn', t.button);
      button.type = 'button';
      attachPress(button, { vibrate: 12 });
      button.addEventListener('click', onRetry);
    }
    el.hidden = false;
    document.body.classList.add('cam-guide-on'); // 映っていないのに「LIVE」と出さない(css/style.css)
  }

  function hide() {
    clearTimeout(waitTimer);
    kind = null;
    el.hidden = true;
    document.body.classList.remove('cam-guide-on');
  }

  // あとから許可されたら、押さなくても開き直す(知らせが来ない端末では、ボタンを使う)
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'camera' }).then((status) => {
      status.addEventListener('change', () => { if (status.state === 'granted' && kind === 'denied') onRetry(); });
    }).catch(() => { /* カメラの許可を調べられない端末 */ });
  }

  return {
    wait() { clearTimeout(waitTimer); waitTimer = setTimeout(() => show('waiting'), WAIT_MS); },
    fail(err) { show(guideKindOf(err)); },
    hide,
    // 映像がないまま撮影のボタンを押したとき、案内のほうへ目を向けてもらう
    nudge() {
      if (el.hidden) return;
      el.classList.remove('is-nudged');
      void el.offsetWidth; // 続けて押しても、毎回動くように
      el.classList.add('is-nudged');
    },
  };
}
