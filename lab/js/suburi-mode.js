// suburi-mode.js: 撮影画面の中で「素振ログ」を使う部品(yuta 2026-12-23「カメラ撮影とすぶろぐ(ケンソク含む)をいい感じにガッチャンコしたい」)。
// lab/js/mode-wheel.js が、<html data-mw-log> のページ(試しの lab/mitori-suburog.html)だけで使う。本番の index.html では読み込むだけで何もしない。
// - 測る: lab/speedometer.html?embed=1 を、撮影画面の映像の場所に重ねる。始める・止めるは、撮影画面の真ん中のボタンで
// - 記録: lab/kensoku-record.html?embed=1 を、画面いっぱいに重ねる(撮影は裏で続く)
// 計算と記録の残し方は、それぞれのページのまま。ここは出し入れと、カメラの受け渡しだけ。
// カメラは、開いたまま映像の流れだけを測る画面に渡し、閉じたら戻す(share。2026-12-23 yuta「接続をもっと良くできないかな」)。
// 渡しても映らない端末では、撮影画面のカメラを止めて測る画面で開き、閉じたら同じ向きで開き直す(reopen。前の方式)。
// ?join=reopen / ?join=share で、方式を決めて試せる(くらべるページ lab/join-test.html)

import { nextFrame } from '../../js/camera-resume.js';

const DEMO = new URLSearchParams(location.search).get('demo'); // 見た目の確認用: ?demo=1 で、記録の画面を見本の数字で出す
const JOIN = new URLSearchParams(location.search).get('join');
const lab = (path) => new URL(`lab/${path}`, document.baseURI).href;

export function createSuburiMode({ app, root, note, onChange, goToMode }) {
  let frame = null; // 測る画面
  let open = false; // 測る画面を出しているか(準備中・計測中・結果)
  let want = false; // 測る画面を出したいか。出し入れは settle() が1つずつ順番に行う(素早く回しても、カメラの受け渡しが重ならない)
  let busy = false; // カメラの受け渡し中
  let pausedByUs = false; let facing = 'user';
  let way = JOIN === 'reopen' ? 'reopen' : 'share'; // 一度でも渡せなかったら、このページの間は reopen
  let shared = null; let before = null; // 渡している映像の流れと、渡す前の大きさなどの頼み
  const times = []; // 切り替わりにかかった時間(くらべるページが読む。端末の外には出さない)
  const api = () => { try { return (frame && frame.contentWindow.mitoriEmbed) || null; } catch (err) { return null; } };

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 'mw-ic mw-log-close'; closeBtn.hidden = true; closeBtn.setAttribute('aria-label', '結果を閉じる');
  closeBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  closeBtn.addEventListener('click', () => { if (mayClose()) set(false); });
  root.appendChild(closeBtn);

  // 測る画面を先に読んでおく(押したらすぐ始まるように)
  function preload() {
    if (frame) return;
    frame = document.createElement('iframe');
    frame.className = 'mw-log-frame'; frame.title = '素振ログ'; frame.allow = 'camera; autoplay; screen-wake-lock; web-share; clipboard-write';
    frame.src = lab('speedometer.html?embed=1');
    root.prepend(frame);
  }
  // 測る画面を片づける。AI の計算役は1つ約95MB使うので、ページごと外す前に、はっきり止める(端末によっては、外しただけではすぐ空かない)
  function unload() { if (!frame) return; const a = api(); if (a) { try { a.dispose(); } catch (err) { /* 外せば消える */ } } frame.remove(); frame = null; }
  async function ready() {
    preload();
    for (let i = 0; i < 100; i++) { const a = api(); if (a) return a; await new Promise((r) => setTimeout(r, 100)); }
    return null;
  }

  // ---- カメラの受け渡し ----
  function lendCamera() {
    const link = app.cameraLink; const s = link.localMonitorVideo.srcObject; const t = s && s.getVideoTracks()[0];
    const got = t && t.getSettings ? t.getSettings().facingMode : '';
    let saved = ''; try { saved = localStorage.getItem('mitori.cameraFacing') || ''; } catch (err) { /* 読めない端末 */ }
    facing = got || saved || 'user';
    // 撮りためを休ませる(元の「撮影を一時停止」と同じ。2台目も休む)。もともと一時停止中なら、そのまま
    if (!link.isPaused) { document.getElementById('btnPauseAll').click(); pausedByUs = true; }
    app.recorder.setSuspended(true); // VAR・ディレイ用にためた映像も手放す(測る間は使わない。閉じたら、またたまり始める)
    if (way === 'share' && t && t.readyState === 'live') {
      shared = s; before = t.getConstraints ? t.getConstraints() : {};
      t.enabled = true; // 一時停止で黒くなった映像を戻す
      link.localMonitorVideo.srcObject = null; // 撮影画面は手を離す(大きさの頼みがぶつからない・二重に描かない)
    } else if (s) s.getTracks().forEach((x) => x.stop());
  }
  function dropShared() { if (shared) { shared.getTracks().forEach((x) => x.stop()); shared = null; } }
  async function takeBackCamera() {
    const link = app.cameraLink; const video = link.localMonitorVideo; let ok = false;
    const t = shared && shared.getVideoTracks()[0];
    if (t && t.readyState === 'live') {
      video.srcObject = shared; shared = null;
      const shown = nextFrame(video, 2000);
      try { await video.play(); } catch (err) { /* 自動再生が許されないときは、そのまま */ }
      ok = await shown;
      t.applyConstraints(before || {}).catch(() => {}); // 大きさを撮影用に戻す(待たない)
    } else dropShared();
    if (!ok) {
      const short = link.wantShort || 480;
      ok = !!(await (app.openLocalCamera ? app.openLocalCamera(facing) : link.switchLocalCamera(facing, [Math.round(short * 4 / 3), short])));
      if (ok) await nextFrame(video, 1500);
    }
    app.recorder.setSuspended(false);
    if (pausedByUs && link.isPaused) document.getElementById('btnPauseAll').click();
    pausedByUs = false; link.localLent = false; // 開けなかったときは、js/camera-resume.js が開き直す・ボタンを出す
  }

  const running = () => { const a = api(); return !!(open && a && a.running); };

  // want に合わせて、出す・しまうを1つずつ行う。途中で want が変わったら、終わってから続けて合わせる
  let settling = null;
  function set(on) {
    want = on;
    if (!settling) settling = settle().finally(() => { settling = null; onChange(); });
    return settling;
  }
  async function settle() {
    busy = true; onChange();
    try {
      while (want !== open) { if (want) { if (!(await show())) want = false; } else { armed = 0; await shut(); } }
      if (!open) unload();
    } finally { busy = false; }
  }
  // 測る画面を出して、測り始める
  async function show() {
    const a = await ready();
    if (!a) { note('読み込めませんでした。もう一度押してください'); unload(); return false; }
    if (!want) return true; // 読み込みの間に、別のモードへ移った
    const link = app.cameraLink; link.localLent = true; // 撮影画面の「止まったカメラの再開」を休ませる(js/camera-resume.js)
    await link.localSwitching; // カメラを開き直している途中なら、終わってから渡す
    const t0 = performance.now(); lendCamera(); open = true; onChange();
    const used = await begin(a);
    if (!used) { note('カメラを開けませんでした。もう一度押してください'); return false; }
    frame.classList.add('on'); // 映像が出てから見せる(黒い画面をはさまない)
    times.push({ to: 'log', way: used, ms: Math.round(performance.now() - t0) });
    return true;
  }
  async function begin(a) {
    if (shared && shared.getVideoTracks()[0].readyState !== 'live') dropShared(); // 測っている間に止まった映像は使わない
    const used = shared ? 'share' : 'reopen';
    if (await a.start(facing, shared)) return used;
    if (!shared) return null;
    a.stop(); dropShared(); way = 'reopen'; // 渡しても映らない端末
    return (await a.start(facing, null)) ? 'reopen' : null;
  }
  // 結果を見ているときに、もう一度測る
  async function again() {
    if (busy) return; const a = api(); if (!a) return;
    busy = true; onChange(); let ok = false;
    try { ok = !!(await begin(a)); } finally { busy = false; }
    if (!ok || want !== open) await set(ok && want); else onChange();
  }

  // インカメと外カメラを替える(準備中だけ。数え始めたら、途中で映像を替えない)。同時に2つ開けない端末があるので、先に今の映像を手放す。
  // 開けなければ元の向きで開き直す。替えた向きは撮影画面にも引き継ぐ(shut で、その向きで開き直す)
  async function flip() {
    const a = api(); if (busy || !open || !running() || a.began) return;
    busy = true; onChange(); const old = facing; let ok = false;
    try {
      a.stop(); dropShared(); facing = old === 'user' ? 'environment' : 'user';
      ok = !!(await a.start(facing, null));
      if (!ok) { a.stop(); facing = old; note('カメラを切り替えられませんでした'); ok = !!(await a.start(facing, null)); }
    } finally { busy = false; }
    if (!ok || want !== open) await set(ok && want); else onChange();
  }

  async function shut() {
    if (!open) return;
    const t0 = performance.now();
    if (shared && shared.getVideoTracks()[0].readyState !== 'live') dropShared(); // 測っている間に止まった映像は使わない
    const used = shared ? 'share' : 'reopen';
    if (!shared) { open = false; unload(); } // 開き直す方式では、先に測る側のカメラとメモリを空ける
    await takeBackCamera();
    open = false; unload(); // 渡す方式では、撮影の映像が出てから外す
    times.push({ to: 'live', way: used, ms: Math.round(performance.now() - t0) });
  }
  // 保存していない録画があるときは、1回目で知らせ、4秒以内にもう1回で閉じる(測る画面の「←」と同じ)
  let armed = 0;
  function mayClose() {
    const a = api(); if (!open || !(a && a.unsaved) || performance.now() < armed) return true;
    armed = performance.now() + 4000; note('もう一度で閉じます(録画は消えます)'); return false;
  }
  // ホイールに触れたとき。数え始めていたら、まず測り終えて結果を出す(うっかり触れて記録を失わないように)。まだ0本なら、そのまま替えてよい
  function mayTurn() {
    const a = api();
    if (running() && !busy && a.count > 0) { a.stop(); armed = performance.now() + 6000; note('もう一度回すと、切り替わります'); onChange(); return false; }
    return running() || mayClose();
  }
  // ---- 記録(画面いっぱい)。Android の「戻る」でも閉じる ----
  let sheet = null;
  function openRecord() {
    if (sheet) return;
    sheet = document.createElement('iframe');
    sheet.className = 'mw-log-sheet'; sheet.title = '素振ログの記録';
    sheet.src = lab(`kensoku-record.html?embed=1${DEMO ? `&demo=${encodeURIComponent(DEMO)}` : ''}`);
    document.body.appendChild(sheet);
    try { history.pushState({ mitoriLog: 1 }, ''); } catch (err) { /* 積めない環境は、画面の「←」だけ */ }
  }
  function dropSheet() { if (sheet) { sheet.remove(); sheet = null; } }
  function closeRecord() { if (!sheet) return; dropSheet(); if (history.state && history.state.mitoriLog) history.back(); }
  window.addEventListener('popstate', () => { if (sheet && !(history.state && history.state.mitoriLog)) dropSheet(); });
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data) return;
    if (e.data.mitori === 'log-open') openRecord();
    else if (e.data.mitori === 'log-close') closeRecord();
    else if (e.data.mitori === 'log-measure') { closeRecord(); if (settling) settling.then(goToMode); else goToMode(); } // カメラを撮影に戻している途中なら、終わってから測る
  });

  return {
    // 真ん中のボタン: 測っていなければ始める。測っていれば終えて結果を出す。とめたあとに数え直しても0本なら、撮影の映像に戻る
    // (前は、振っている間の数が0なら結果を見せずに閉じていた。4本以下だと、記録には残るのに結果が出なかった。2026-12-30。had: 測る画面だけ前の版が端末に残っているとき用)
    press() {
      if (busy) return;
      const a = api();
      if (running()) { const began = a.began, had = a.count > 0; a.stop(); if (a.result ?? had) onChange(); else { if (began) note('5本ほど続けて振ると、本数が出ます'); set(false); } } else if (open) again(); else set(true);
    },
    set,
    get want() { return want; },
    openRecord,
    flip,
    get canFlip() { const a = api(); return !!(open && !busy && running() && !a.began); },
    // 「記録」のボタン: 準備中なら測るのをやめて開く(見ている間に数え始めない)。結果を見ているときは、そのまま重ねる
    showRecord() { if (running() || busy) set(false); openRecord(); },
    get counting() { const a = api(); return !!(running() && a.began); }, // 準備が終わって、数えている
    preload,
    unlock() { const a = api(); if (a) a.unlock(); },
    mayTurn,
    times,
    get open() { return open; },
    get busy() { return busy; },
    get running() { return running(); },
    get ar() { const a = api(); return (a && a.ar) || 0; }, // 測る画面の映像の縦横比
    // 画面の置き場所(撮影画面の配置が決まったあとに呼ぶ)
    place(w, h, closeX, closeY) {
      if (frame) { frame.style.width = `${Math.round(w)}px`; frame.style.height = `${Math.round(h)}px`; }
      closeBtn.hidden = !open || busy || running();
      closeBtn.style.left = `${Math.round(closeX)}px`; closeBtn.style.top = `${Math.round(closeY)}px`;
    },
  };
}
