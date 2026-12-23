// tv-cast.js: テレビに映す(試験中。2026-12-23 yuta「よい」)。
// 親機の画面(displayCanvas。ライブ・ディレイ・VARがそのまま描かれる)を、テレビの「見る専用の画面」(tv/)へ送る。
// - テレビのブラウザ(Fire TV の Silk など)で kendovar.jp/tv/ を開くと番号が出る。⚙「テレビに映す」でその番号を入れる
// - Android の Chrome では「キャスト」ボタンも出す(Presentation API)。Chromecast・Google TV に tv/?id=番号 を開かせて、その番号へ送る
// - 試験中なので、URL に ?tv=1 を付けて開いたときだけ出す(端末に覚える。?tv=0 で消す)
// - 計測(GA4)には何も足さない
import { showToast } from './toast.js';
import { readLocal, writeLocal } from './safe-storage.js';

const TRIAL_KEY = 'mitori-tv-trial';
const ID_PREFIX = 'kendo-var-tv-';
const FPS = 30;
const TRY_MS = 6000;        // 1回つなぎに行って、映り始めるまで待つ時間
const CAST_WAIT_MS = 45000; // キャストのとき、テレビ側のページが開くのを待つ長さ

function trialOn() {
  const m = location.search.match(/[?&]tv=([01])(&|$)/);
  if (m) writeLocal(TRIAL_KEY, m[1] === '1' ? '1' : '');
  return readLocal(TRIAL_KEY) === '1';
}

export function initTvCast({ canvas, getPeer }) {
  const section = document.getElementById('tvCastSection');
  if (!section) return;
  if (!trialOn() || !canvas.captureStream) { section.hidden = true; return; }
  section.hidden = false;

  const field = document.getElementById('tvCode');
  const btnConnect = document.getElementById('btnTvConnect');
  const btnCast = document.getElementById('btnTvCast');
  const btnStop = document.getElementById('btnTvStop');
  const stateEl = document.getElementById('tvState');

  let stream = null;
  let call = null;
  let busy = false;
  let presentation = null;

  const canPresent = typeof window.PresentationRequest === 'function';
  btnCast.hidden = !canPresent;

  function setState(text) { stateEl.textContent = text || ''; }
  function render() {
    btnStop.hidden = !call;
    btnConnect.disabled = busy;
    btnCast.disabled = busy;
    field.disabled = busy;
  }

  function getStream() {
    if (!stream || stream.getVideoTracks().every((t) => t.readyState === 'ended')) stream = canvas.captureStream(FPS);
    return stream;
  }

  // 1回つなぎに行く。映り始めたら true
  function tryOnce(peer, code) {
    return new Promise((resolve) => {
      let c;
      try { c = peer.call(ID_PREFIX + code, getStream()); } catch (err) { resolve(null); return; }
      if (!c) { resolve(null); return; }
      const pc = c.peerConnection;
      let done = false;
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (!ok) { try { c.close(); } catch (e) { /* 閉じるだけ */ } }
        resolve(ok ? c : null);
      };
      const timer = setTimeout(() => finish(false), TRY_MS);
      if (pc) {
        pc.addEventListener('connectionstatechange', () => {
          if (pc.connectionState === 'connected') finish(true);
          else if (pc.connectionState === 'failed') finish(false);
        });
      }
      c.on('error', () => finish(false));
    });
  }

  async function connect(code, waitMs) {
    const peer = getPeer();
    if (!peer || peer.destroyed) { showToast('準備中です。少し待ってから、もう一度押してください。'); return; }
    if (call) { const old = call; call = null; try { old.close(); } catch (e) { /* 前の接続は閉じるだけ */ } }
    busy = true;
    render();
    setState('つないでいます…');
    const until = Date.now() + waitMs;
    let c = null;
    do {
      c = await tryOnce(peer, code);
      if (!c && Date.now() < until) await new Promise((r) => setTimeout(r, 1500));
    } while (!c && Date.now() < until);
    busy = false;
    if (!c) {
      setState('つながりませんでした。テレビの番号と、同じWi-Fiかを確かめてください。');
      render();
      return;
    }
    call = c;
    setState(`テレビ(${code})に映しています。`);
    showToast('テレビに映しています。');
    const ended = () => {
      if (call !== c) return;
      call = null;
      setState('テレビとの接続が切れました。');
      render();
    };
    c.on('close', ended);
    if (c.peerConnection) c.peerConnection.addEventListener('connectionstatechange', () => {
      if (['failed', 'closed'].includes(c.peerConnection.connectionState)) ended();
    });
    render();
  }

  function stop() {
    if (call) { const c = call; call = null; try { c.close(); } catch (e) { /* 閉じるだけ */ } }
    if (presentation) { try { presentation.terminate(); } catch (e) { /* 閉じるだけ */ } presentation = null; }
    setState('止めました。');
    render();
  }

  field.addEventListener('input', () => {
    const v = field.value.replace(/\D/g, '').slice(0, 4);
    if (field.value !== v) field.value = v;
  });
  btnConnect.addEventListener('click', () => {
    const code = field.value;
    if (!/^\d{4}$/.test(code)) { setState('テレビに出ている4桁の番号を入れてください。'); return; }
    connect(code, TRY_MS * 2);
  });

  btnCast.addEventListener('click', async () => {
    const code = String(Math.floor(100000 + Math.random() * 900000)); // キャストのときは6桁(テレビで打たないので長くてよい)
    const url = new URL('tv/?id=' + code, location.href).href;
    let req;
    try { req = new PresentationRequest([url]); } catch (err) { setState('この端末ではキャストを使えません。番号でつないでください。'); return; }
    try {
      presentation = await req.start(); // Chromeのキャスト先を選ぶ画面が出る
    } catch (err) {
      if (err && err.name === 'NotAllowedError') return; // 選ばずに閉じた
      setState('キャスト先が見つかりませんでした。番号でつないでください。');
      return;
    }
    connect(code, CAST_WAIT_MS);
  });

  btnStop.addEventListener('click', () => stop());
  render();
}
