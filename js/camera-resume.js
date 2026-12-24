// camera-resume.js: 別のアプリ・電話・画面ロックなどで止まったカメラを、戻ってきたときに自動で動かし直す(yuta 2026-12-23「戻ったときにカメラがフリーズしてた」)。
// - 戻ったとき・表示中に映像が4秒進まないとき: 映像が1コマでも進むか確かめ、進まなければカメラを開き直す(向きはそのまま)
// - 開き直している間は「カメラを再開しています」。開けなければ、押すと再開するボタンを出す(押した操作の中でないと開けない端末がある)
// 映像が進んでいるかは requestVideoFrameCallback で見る。知らせが来ない端末では、表示中の見張りはカメラが閉じられた(ended)ときだけ
const FRAME_WAIT_MS = 1500;
const STALL_MS = 4000;

const canWatch = typeof HTMLVideoElement !== 'undefined' && 'requestVideoFrameCallback' in HTMLVideoElement.prototype;

// 次の1コマが ms のうちに来るか。strict でなければ、再生の時刻が進むことでもよい(隠した <video> では requestVideoFrameCallback が来ない端末があるかもしれないため)
export function nextFrame(video, ms, strict = false) {
  return new Promise((resolve) => {
    let id = 0; const ct = video.currentTime; let moved = 0; let last = ct;
    const end = (ok) => { clearTimeout(t); clearInterval(poll); if (id) video.cancelVideoFrameCallback(id); resolve(ok); };
    const t = setTimeout(() => end(false), ms);
    const poll = setInterval(() => { if (!strict && video.currentTime !== last) { last = video.currentTime; if (++moved >= 3) end(true); } }, 40);
    if (canWatch) id = video.requestVideoFrameCallback(() => { id = 0; end(true); });
  });
}

// video: カメラの映像の要素 / active(): 今このカメラを見張るか / reopen(): カメラを開き直す(開けたら true)
// onState('resuming' | 'ok' | 'failed' | 'idle')
export function watchCamera({ video, active, reopen, onState = () => {} }) {
  let checking = false; let failed = false; let lastFrame = performance.now(); let again = false; let seen = false; // seen: この端末で、コマの知らせが来たことがある
  const trackOf = () => { const s = video.srcObject; return s ? s.getVideoTracks()[0] : null; };

  if (canWatch) {
    const tick = () => { seen = true; lastFrame = performance.now(); video.requestVideoFrameCallback(tick); };
    video.requestVideoFrameCallback(tick);
  }

  async function check() {
    if (checking) { again = true; return; }
    if (document.hidden || !active()) return;
    checking = true;
    try {
      const t = trackOf();
      let ok = false;
      if (t && t.readyState === 'live') {
        if (video.paused) { try { await video.play(); } catch (err) { /* 下で開き直す */ } }
        ok = await nextFrame(video, FRAME_WAIT_MS, seen) && !t.muted;
      }
      if (document.hidden || !active()) return; // 確かめている間に離れた・別の画面に渡した
      if (ok) { if (failed) onState('ok'); failed = false; return; }
      onState('resuming');
      let opened = false;
      try { opened = !!(await reopen()); } catch (err) { console.error(err); }
      if (opened) opened = await nextFrame(video, 3000);
      if (document.hidden || !active()) { onState('idle'); return; }
      failed = !opened;
      onState(opened ? 'ok' : 'failed');
    } finally {
      checking = false; lastFrame = performance.now();
      if (again) { again = false; setTimeout(check, 0); }
    }
  }

  const back = () => { if (!document.hidden) { lastFrame = performance.now(); check(); } };
  document.addEventListener('visibilitychange', back);
  window.addEventListener('pageshow', (e) => { if (e.persisted) back(); });
  setInterval(() => {
    if (document.hidden || checking || failed || !active()) { lastFrame = performance.now(); return; }
    const t = trackOf();
    if (!t) return;
    if (t.readyState === 'ended' || (seen && performance.now() - lastFrame > STALL_MS)) check();
  }, 1000);

  return { retry() { failed = false; return check(); } };
}
