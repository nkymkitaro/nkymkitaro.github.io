// clip-test.js: lab/clip-test.html の動き。選んだ動画をカメラの代わりに流し、ケンソク！を始めてから結果まで自動で通す(2026-12-30)
(() => {
  const $ = (id) => document.getElementById(id), MARK = 'clip-test-run', LEAD = 3; // LEAD: 準備が終わるまで、動画の始めの3秒をくり返す(読み込みの間に振り終わらないように)
  const store = window.localStorage, get = Storage.prototype.getItem, set = Storage.prototype.setItem, del = Storage.prototype.removeItem;
  const nap = (ms) => new Promise((z) => setTimeout(z, ms)), copy = async (s) => { try { await realClip.writeText(s); return true; } catch (e) { return false; } };
  const realClip = navigator.clipboard;
  let file = null;

  // 前の回が途中で終わっていたら(ページ落ち)、どこまで動いたかを出す
  try {
    const m = JSON.parse(get.call(store, MARK) || 'null'); del.call(store, MARK);
    if (m) {
      const s = `前の回は、始めてから約${m.sec}秒(${m.step})で途中で終わりました`, all = [s, `骨格の計算役の印 ${get.call(store, 'kensoku-pose2') || 'なし'}`, `端末 ${navigator.userAgent}`].join('\n');
      $('crash').hidden = false; $('crashMsg').textContent = s + '。';
      $('crashCopy').onclick = async () => { $('crashCopy').textContent = await copy(all) ? 'コピーしました' : 'コピーできませんでした。画面を撮ってください'; };
    }
  } catch (e) { /* 印が読めない */ }
  $('file').onchange = () => { file = $('file').files[0] || null; $('name').textContent = file ? file.name : '素振りの動画を選ぶ'; $('go').disabled = !file; };
  $('go').onclick = () => run(+document.querySelector('[name=min]:checked').value).catch((e) => done(['うまく動きませんでした', String(e && e.message || e)].join('\n')));

  // 記録を素振ログに混ぜない: 書き込みはこのページの中だけで覚える。計算役の数を決める印だけは、本物と同じに残す
  function shield() {
    const mem = new Map(), real = (k) => /^kensoku-(pose2|ai-one)$/.test(k);
    Storage.prototype.getItem = function (k) { k = String(k); return this === store && mem.has(k) ? mem.get(k) : get.call(this, k); };
    Storage.prototype.setItem = function (k, x) { k = String(k); if (this === store && !real(k)) mem.set(k, String(x)); else set.call(this, k, x); };
    Storage.prototype.removeItem = function (k) { k = String(k); if (this === store && !real(k)) mem.set(k, null); else del.call(this, k); };
  }
  async function run(min) {
    $('go').disabled = true;
    const v = document.createElement('video'); v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = URL.createObjectURL(file);
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error('この動画は開けませんでした')); v.load(); });
    await v.play(); // 押した流れの中で再生を始めておく
    const src = await (await fetch('./speedometer.html', { cache: 'no-cache' })).text();
    const k = Math.min(1, 1280 / Math.max(v.videoWidth, v.videoHeight)), cv = document.createElement('canvas'); cv.width = Math.round(v.videoWidth * k / 2) * 2; cv.height = Math.round(v.videoHeight * k / 2) * 2;
    const cx = cv.getContext('2d', { alpha: false }); let live = false, over = false, plays = 0, t0 = performance.now(), step = '読み込み';
    const paint = () => { if (over) return; cx.drawImage(v, 0, 0, cv.width, cv.height); if (!live && v.currentTime > LEAD) v.currentTime = 0; v.requestVideoFrameCallback(paint); };
    paint();
    shield();
    let note = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { note = s; } } });
    // 差し替えは大もと(prototype)にも入れる。navigator.mediaDevices だけだと、Safariで作り直されて本物のカメラに戻るおそれがある
    let asked = 0; const fake = async (ask) => { if (!ask || !ask.video) throw new DOMException('マイクは使いません', 'NotFoundError'); asked++; return cv.captureStream(30); };
    if (window.MediaDevices) MediaDevices.prototype.getUserMedia = fake;
    const md = navigator.mediaDevices || {}; if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: md });
    md.getUserMedia = fake; window.__clipKeep = { md, v, cv }; // 途中で片づけられないように持っておく
    const beat = setInterval(() => { try { set.call(store, MARK, JSON.stringify({ sec: Math.round((performance.now() - t0) / 1000), step })); } catch (e) { /* 残せない */ } }, 1000);
    document.open(); document.write(src.replace('data-lab-send', '')); document.close(); // 利用の回数も送らない
    v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';
    const until = async (f, sec) => { const a = performance.now(); while (!f()) { if (performance.now() - a > sec * 1000) return false; await nap(100); } return true; };
    if (!await until(() => $('ver') && $('ver').textContent && $('btnCam') && document.readyState === 'complete', 60)) throw new Error('ケンソク！が開きませんでした');
    document.body.append(v); if (v.paused) await v.play();
    // いま何をしているかを上に出す(見た目がふつうの計測と同じで、動いているか分からなかった。2026-12-30 yuta)
    const bar = document.createElement('div'); bar.id = 'clipBar'; bar.setAttribute('role', 'status'); bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99998;padding:calc(8px + env(safe-area-inset-top)) 12px 8px;background:#14213d;color:#fff;font:700 16px/1.4 system-ui,sans-serif;text-align:center;pointer-events:none'; document.body.append(bar);
    const tell = () => { const left = Math.max(0, min * 60 - (performance.now() - a1) / 1000); bar.textContent = step === '計測' ? `動画で確認中 あと約${Math.ceil(Math.max(left, v.duration - v.currentTime))}秒` : step === '速さの計算' ? '動画は終わりました。速さを計算しています' : '動画で確認中 準備しています'; };
    let a1 = performance.now(); tell(); const telling = setInterval(tell, 500);
    step = '準備'; const a0 = performance.now(); $('btnCam').click();
    if (!await until(() => /計測中/.test($('band').textContent), 180)) throw new Error(`準備OKになりませんでした: ${$('pMain').textContent} ${$('stat').textContent}`);
    live = true; step = '計測'; const wait = (performance.now() - a0) / 1000; a1 = performance.now(); if (!asked) throw new Error('動画に差し替えられず、本物のカメラで始まりました');
    v.onended = () => { plays++; if ((performance.now() - a1) / 60000 < min) { v.currentTime = 0; v.play(); } else over = true; };
    await until(() => { if (!over && !v.ended && v.paused) v.play().catch(() => {}); return over; }, min * 60 + v.duration + 60); over = true; const held = (performance.now() - a1) / 1000;
    step = '速さの計算'; $('btnCam').click(); const a2 = performance.now(); await nap(700);
    await until(() => !/計算中|計算しています|あと約/.test($('help').innerText), 240); const calc = (performance.now() - a2) / 1000;
    $('btnDiagCopy').click(); await until(() => note, 3); clearInterval(beat); clearInterval(telling); del.call(store, MARK); v.pause();
    done([`動画で確認 ${file.name}(${v.duration.toFixed(0)}秒・${v.videoWidth}x${v.videoHeight})を${plays}回`, `準備OKまで ${wait.toFixed(1)}秒 / 計測 ${held.toFixed(0)}秒 / 速さの計算 ${calc.toFixed(1)}秒`, `結果 ${$('help').innerText.replace(/\s+/g, ' ').slice(0, 160)}`, note].join('\n'));
  }
  function done(text) { // 結果の上に重ねて出す
    if ($('clipBar')) $('clipBar').remove();
    try { del.call(store, MARK); } catch (e) { /* そのまま */ }
    const d = document.createElement('div'); d.id = 'clipDone'; d.setAttribute('role', 'dialog'); d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:16px 20px calc(16px + env(safe-area-inset-bottom));background:#fff;color:#14213d;font:16px/1.6 system-ui,sans-serif;box-shadow:0 -4px 20px rgba(0,0,0,.4)';
    const p = document.createElement('p'); p.style.cssText = 'margin:0 0 12px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:35vh;overflow:auto'; p.textContent = text.split('\n').slice(0, 3).join('\n');
    const b = document.createElement('button'); b.type = 'button'; b.textContent = '結果をコピー'; b.style.cssText = 'display:block;width:100%;padding:14px;border:0;border-radius:12px;background:#14213d;color:#fff;font:700 17px system-ui,sans-serif';
    b.onclick = async () => { if (await copy(text)) { b.textContent = 'コピーしました'; return; } const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'width:100%;height:8em'; b.replaceWith(t); t.select(); };
    d.append(p, b); document.body.append(d);
  }
})();
