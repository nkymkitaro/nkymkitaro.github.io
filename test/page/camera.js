// camera.js: 点検用のカメラの代わり。ページより先に入れ、getUserMedia が「描いた剣士」か、手元の動画を返すようにする
// 描いた剣士は、骨格のAIが人と見分けられる程度に描く。人の映像は使わない(公開リポジトリのため)
// __cam.swing(n): 数え始めてから、面の素振りを n 本する
(() => {
  if (window.__cam) return;
  const W = 1280, H = 720, SEC = 1.0; // 1本の長さ(秒)
  let from = 0, total = 0, video = null, cv = null; const given = []; // given: 渡したカメラの流れ
  const smooth = (u) => { const x = Math.max(0, Math.min(1, u)); return x * x * (3 - 2 * x); };
  // 手の高さ 0(構え) → 1(頭の上) → 0
  function lift(now) {
    const t = (now - from) / 1000; if (!from || t < 0 || t >= total * SEC) return 0;
    const u = t % SEC; return u < 0.45 ? smooth(u / 0.45) : u < 0.5 ? 1 : 1 - smooth((u - 0.5) / 0.25);
  }
  function limb(c, pts, w, color) { c.strokeStyle = color; c.lineWidth = w; c.lineCap = c.lineJoin = 'round'; c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); }
  function draw(c, up) {
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#d9d4c8'); g.addColorStop(0.72, '#c9c2b2'); g.addColorStop(0.73, '#a5805a'); g.addColorStop(1, '#8d6a48'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    if (window.__cam.dark) { c.fillStyle = 'rgba(0,0,0,.93)'; c.fillRect(0, 0, W, H); }
    if (window.__cam.away) return; // 画面の外へ出た
    const X = 640, skin = '#d9a27c', gi = '#2b3a63', hk = '#1c2542';
    // 足と袴
    limb(c, [[X - 28, 640], [X - 44, 648]], 20, skin); limb(c, [[X + 30, 640], [X + 50, 648]], 20, skin);
    c.fillStyle = hk; c.beginPath(); c.moveTo(X - 42, 380); c.lineTo(X + 42, 380); c.lineTo(X + 72, 636); c.lineTo(X + 8, 636); c.lineTo(X, 480); c.lineTo(X - 8, 636); c.lineTo(X - 72, 636); c.closePath(); c.fill();
    // 胴・首・頭
    c.fillStyle = gi; c.beginPath(); c.moveTo(X - 62, 222); c.quadraticCurveTo(X, 200, X + 62, 222); c.lineTo(X + 44, 390); c.lineTo(X - 44, 390); c.closePath(); c.fill();
    c.fillStyle = '#eee'; c.beginPath(); c.moveTo(X - 16, 208); c.lineTo(X + 16, 208); c.lineTo(X, 262); c.closePath(); c.fill();
    limb(c, [[X, 190], [X, 214]], 28, skin);
    c.fillStyle = skin; c.beginPath(); c.ellipse(X, 158, 31, 40, 0, 0, 7); c.fill();
    c.fillStyle = '#231a16'; c.beginPath(); c.ellipse(X, 138, 34, 28, 0, Math.PI, 0); c.fill();
    for (const s of [-1, 1]) { c.fillStyle = skin; c.beginPath(); c.ellipse(X + s * 32, 160, 6, 10, 0, 0, 7); c.fill(); c.fillStyle = '#fff'; c.beginPath(); c.ellipse(X + s * 12, 156, 7, 4, 0, 0, 7); c.fill(); c.fillStyle = '#1a1210'; c.beginPath(); c.arc(X + s * 12, 156, 3.4, 0, 7); c.fill(); limb(c, [[X + s * 5, 146], [X + s * 19, 145]], 3, '#231a16'); }
    limb(c, [[X, 160], [X - 3, 172], [X + 3, 173]], 2.5, '#b07a58'); limb(c, [[X - 9, 184], [X + 9, 184]], 3, '#9c4b41');
    // 腕と竹刀: 手は腰の前(構え)から頭の上へ
    const hy = 352 - up * 270, ex = 84 + 14 * Math.sin(up * Math.PI), ey = 304 - up * 128;
    const tip = [X + 6, hy - 190 + up * 60];
    limb(c, [[X, hy + 26], tip], 9, '#d8b26a');
    for (const s of [-1, 1]) { limb(c, [[X + s * 56, 234], [X + s * ex, ey]], 34, gi); limb(c, [[X + s * ex, ey], [X + s * 9, hy + s * 9]], 20, skin); c.fillStyle = skin; c.beginPath(); c.arc(X + s * 7, hy + s * 9, 14, 0, 7); c.fill(); }
  }
  function stream() {
    if (window.__camFile) { // 手元の動画: 1回だけ流し、終わったら最後のコマのまま
      video = document.createElement('video'); video.muted = true; video.playsInline = true; video.src = window.__camFile;
      cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d'); let first = true;
      video.onloadedmetadata = () => { cv.width = video.videoWidth; cv.height = video.videoHeight; };
      video.onended = () => { window.__cam.ended = true; };
      const put = () => { c.drawImage(video, 0, 0, cv.width, cv.height); if (first) { first = false; video.pause(); setInterval(() => { if (video.paused) c.drawImage(video, 0, 0, cv.width, cv.height); }, 33); } video.requestVideoFrameCallback(put); };
      video.requestVideoFrameCallback(put); video.play().catch(() => { /* 最初のコマで止めたとき */ });
      return cv.captureStream(30);
    }
    cv = document.createElement('canvas'); cv.width = W; cv.height = H; const c = cv.getContext('2d');
    draw(c, 0); setInterval(() => { if (!window.__cam.frozen) draw(c, lift(performance.now())); }, 33);
    return cv.captureStream(30);
  }
  window.__cam = { ended: false, away: false, dark: false, frozen: false, deny: false,
    get live() { return given.filter((x) => x.getTracks().some((t) => t.readyState === 'live')).length; }, // 開いたままのカメラの数
    kill() { for (const x of given) for (const t of x.getTracks()) if (t.readyState === 'live') { t.stop(); t.dispatchEvent(new Event('ended')); } }, // 電話などでカメラを取られた
    calm() { this.away = this.dark = this.frozen = this.deny = false; },
    draw, swing(n) { total = n; from = performance.now() + 700; return n * SEC + 1.2; }, play() { video.play(); } };
  const md = navigator.mediaDevices; if (!md) return;
  md.getUserMedia = async (ask) => { if (!ask.video) throw new DOMException('マイクなし', 'NotFoundError'); if (window.__cam.deny) throw new DOMException('許可されていません', 'NotAllowedError'); await new Promise((z) => setTimeout(z, 80 + Math.random() * 250)); const x = stream(); given.push(x); return x; };
})();
