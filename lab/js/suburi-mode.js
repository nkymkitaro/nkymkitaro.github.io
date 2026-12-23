// suburi-mode.js: 撮影画面の中で「素振ログ」を使う部品(yuta 2026-12-23「カメラ撮影とすぶろぐ(ケンソク含む)をいい感じにガッチャンコしたい」)。
// lab/js/mode-wheel.js が、<html data-mw-log> のページ(lab/mitori-suburog.html)でだけ使う。本番の index.html では読み込むだけで何もしない。
// - 測る: lab/speedometer.html?embed=1 を、撮影画面の映像の場所に重ねる。始める・止めるは、撮影画面の真ん中のボタンで
// - 記録: lab/kensoku-record.html?embed=1 を、画面いっぱいに重ねる(撮影は裏で続く)
// 計算と記録の残し方は、それぞれのページのまま。ここは出し入れと、カメラの受け渡しだけ。
// カメラは、開いたまま映像の流れだけを測る画面に渡し、閉じたら戻す(share。2026-12-23 yuta「接続をもっと良くできないかな」)。
// 渡しても映らない端末では、撮影画面のカメラを止めて測る画面で開き、閉じたら同じ向きで開き直す(reopen。前の方式)。
// ?join=reopen / ?join=share で、方式を決めて試せる(くらべるページ lab/join-test.html)

const DEMO = new URLSearchParams(location.search).get('demo'); // 見た目の確認用: ?demo=1 で、記録の画面を見本の数字で出す
const JOIN = new URLSearchParams(location.search).get('join');
const lab = (path) => new URL(`lab/${path}`, document.baseURI).href;

export function createSuburiMode({ app, root, note, onChange, goToMode }) {
  let frame = null; // 測る画面
  let open = false; // 測る画面を出しているか(準備中・計測中・結果)
  let busy = false; // カメラの受け渡し中
  let pausedByUs = false; let facing = 'user';
  let way = JOIN === 'reopen' ? 'reopen' : 'share'; // 一度でも渡せなかったら、このページの間は reopen
  let shared = null; let before = null; // 渡している映像の流れと、渡す前の大きさなどの頼み
  const times = []; // 切り替わりにかかった時間(くらべるページが読む。端末の外には出さない)
  const api = () => { try { return (frame && frame.contentWindow.mitoriEmbed) || null; } catch (err) { return null; } };

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button'; closeBtn.className = 'mw-ic mw-log-close'; closeBtn.hidden = true; closeBtn.setAttribute('aria-label', '結果を閉じる');
  closeBtn.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
  closeBtn.addEventListener('click', () => { if (mayClose()) close(); });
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
  // 映像の1コマ目が出るまで待つ
  const firstFrame = (video, ms) => new Promise((res) => {
    const end = setTimeout(() => res(false), ms); const ok = () => { clearTimeout(end); res(true); };
    if (video.requestVideoFrameCallback) video.requestVideoFrameCallback(ok); else video.addEventListener('timeupdate', ok, { once: true });
  });
  async function takeBackCamera() {
    const link = app.cameraLink; const video = link.localMonitorVideo; let ok = false;
    const t = shared && shared.getVideoTracks()[0];
    if (t && t.readyState === 'live') {
      video.srcObject = shared; shared = null;
      const shown = firstFrame(video, 2000);
      try { await video.play(); } catch (err) { /* 自動再生が許されないときは、そのまま */ }
      ok = await shown;
      t.applyConstraints(before || {}).catch(() => {}); // 大きさを撮影用に戻す(待たない)
    } else dropShared();
    if (!ok) {
      const short = link.wantShort || 480;
      ok = !!(await link.switchLocalCamera(facing, [Math.round(short * 4 / 3), short]));
      if (ok) await firstFrame(video, 1500);
    }
    app.recorder.setSuspended(false);
    if (pausedByUs && link.isPaused) document.getElementById('btnPauseAll').click();
    pausedByUs = false;
    if (!ok) note('カメラを開けませんでした。ページを開き直してください');
  }

  const running = () => { const a = api(); return !!(open && a && a.running); };

  async function start() {
    if (busy) return; busy = true; onChange();
    try {
      const a = await ready();
      if (!a) { note('読み込めませんでした。もう一度押してください'); unload(); return; }
      const t0 = performance.now(); const first = !open;
      if (first) { lendCamera(); open = true; onChange(); }
      let used = shared ? 'share' : 'reopen';
      let ok = await a.start(facing, shared);
      if (!ok && shared) { a.stop(); dropShared(); way = 'reopen'; used = 'reopen'; ok = await a.start(facing, null); } // 渡しても映らない端末
      if (!ok) { note('カメラを開けませんでした。もう一度押してください'); await shut(); return; }
      frame.classList.add('on'); // 映像が出てから見せる(黒い画面をはさまない)
      if (first) times.push({ to: 'log', way: used, ms: Math.round(performance.now() - t0) });
    } finally { busy = false; onChange(); }
  }
  async function shut() {
    if (!open) return;
    const t0 = performance.now(); const used = shared ? 'share' : 'reopen';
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
  async function close() {
    if (busy || running()) return; armed = 0; busy = true;
    try { await shut(); } finally { busy = false; onChange(); }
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
    else if (e.data.mitori === 'log-measure') { closeRecord(); goToMode(); }
  });

  return {
    start,
    stop() { const a = api(); if (a && !busy) { a.stop(); onChange(); } },
    close,
    openRecord,
    // モードを選んだとき・離れたとき
    enter() { preload(); },
    leave() { if (open) close(); else unload(); },
    mayClose,
    times,
    get open() { return open; },
    get busy() { return busy; },
    get running() { return running(); },
    // 画面の置き場所(撮影画面の配置が決まったあとに呼ぶ)
    place(w, h, closeX, closeY) {
      if (frame) { frame.style.width = `${Math.round(w)}px`; frame.style.height = `${Math.round(h)}px`; }
      closeBtn.hidden = !open || busy || running();
      closeBtn.style.left = `${Math.round(closeX)}px`; closeBtn.style.top = `${Math.round(closeY)}px`;
    },
  };
}
