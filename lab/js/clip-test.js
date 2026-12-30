// clip-test.js: lab/clip-test.html の動き。選んだ動画をカメラの代わりに流し、ケンソク！を始めてから結果まで自動で通す(2026-12-30)
(() => {
  const $ = (id) => document.getElementById(id), MARK = 'clip-test-run', LEAD = 3; // LEAD: 計測が始まるまで、動画の始めの3秒をくり返す(読み込みの間に振り終わらないように)
  const store = window.localStorage, get = Storage.prototype.getItem, set = Storage.prototype.setItem, del = Storage.prototype.removeItem;
  const nap = (ms) => new Promise((z) => setTimeout(z, ms)), copy = async (s) => { try { await realClip.writeText(s); return true; } catch (e) { return false; } };
  const realClip = navigator.clipboard;
  let file = null, beat = 0;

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
    const open = async () => { // 開けるかと、長さ・大きさを見る(読めなければ3回まで)
      for (let i = 0; ; i++) {
        const x = document.createElement('video'); x.muted = true; x.playsInline = true; x.preload = 'auto';
        try { return await new Promise((ok, no) => { x.onloadeddata = () => ok({ w: x.videoWidth, h: x.videoHeight, sec: x.duration }); x.onerror = () => no(new Error('この動画は開けませんでした')); setTimeout(() => no(new Error('この動画を開くのに時間がかかりすぎました')), 15000); x.src = URL.createObjectURL(file); x.load(); }); }
        catch (e) { if (i >= 2) throw e; await nap(500); } finally { x.onerror = null; x.removeAttribute('src'); x.load(); }
      }
    };
    const size = await open(), src = await (await fetch('./speedometer.html', { cache: 'no-cache' })).text();
    let live = false, over = false, plays = 0, asked = 0, player = null, t0 = performance.now(), a1 = t0, step = '読み込み';
    shield();
    let note = ''; Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (s) => { note = s; } } });
    // カメラの代わり: getUserMedia は形だけの映像を返し、それが <video> に入れられたら、選んだ動画をそのまま流す。
    // キャンバスを映像にして渡す形(前の版)はやめた。iPhone の Safari では、キャンバスの映像を録ると最初の1コマだけになる(speedometer.html の startRec の説明)
    const cv = document.createElement('canvas'); cv.width = size.w; cv.height = size.h; cv.getContext('2d').fillRect(0, 0, 1, 1); let st = null;
    const fake = async (ask) => { if (!ask || !ask.video) throw new DOMException('マイクは使いません', 'NotFoundError'); asked++; return (st = cv.captureStream(1)); };
    // navigator.mediaDevices だけだと、Safari(WebKit)では差し替えが外れて本物のカメラで始まる(2026-12-30 SE2 で発生、WebKitGTK で再現)。大もと(prototype)にも入れる
    if (window.MediaDevices) MediaDevices.prototype.getUserMedia = fake;
    const md = navigator.mediaDevices || {}; if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: md });
    md.getUserMedia = fake;
    const M = HTMLMediaElement.prototype, so = Object.getOwnPropertyDescriptor(M, 'srcObject'), cut = Element.prototype.removeAttribute, held = new Map(); // held: 動画を流している <video> → 形だけの映像
    Object.defineProperty(M, 'srcObject', { configurable: true, enumerable: true,
      get() { return held.has(this) ? held.get(this) : so.get.call(this); },
      set(x) {
        if (x && x === st) { held.set(this, x); player = this; this.muted = true; this.loop = false; this.src = URL.createObjectURL(file); return; }
        if (held.delete(this)) { cut.call(this, 'src'); this.load(); } so.set.call(this, x);
      } });
    M.removeAttribute = function (k) { if (k === 'src' && held.has(this)) return; cut.call(this, k); };
    // 録画の代わり: 録画が始まったら動画を頭から流し、とめたら選んだ動画そのものを渡す(録画の始まり = 動画の始まり)
    const Rec = window.MediaRecorder;
    window.MediaRecorder = class {
      constructor(s, o) { if (s !== st) return new Rec(s, o); this.state = 'inactive'; this.mimeType = o && o.mimeType || ''; }
      static isTypeSupported(m) { return !Rec || Rec.isTypeSupported(m); }
      start() { this.state = 'recording'; begin(); }
      stop() { if (this.state === 'inactive') return; this.state = 'inactive'; setTimeout(() => { this.ondataavailable && this.ondataavailable({ data: file }); this.onstop && this.onstop(); }, 0); }
    };
    const begin = () => { if (live || !player) return; live = true; a1 = performance.now(); player.currentTime = 0; };
    beat = setInterval(() => { try { set.call(store, MARK, JSON.stringify({ sec: Math.round((performance.now() - t0) / 1000), step })); } catch (e) { /* 残せない */ } }, 1000);
    window.__clipKeep = { md, cv }; // 途中で片づけられないように持っておく
    document.open(); document.write(src.replace('data-lab-send', '')); document.close(); // 利用の回数も送らない
    const until = async (f, sec) => { const a = performance.now(); while (!f()) { if (performance.now() - a > sec * 1000) return false; await nap(100); } return true; };
    if (!await until(() => $('ver') && $('ver').textContent && $('btnCam') && document.readyState === 'complete', 60)) throw new Error('ケンソク！が開きませんでした');
    // いま何をしているかを上に出す(見た目がふつうの計測と同じで、動いているか分からなかった。2026-12-30 yuta)
    const bar = document.createElement('div'); bar.id = 'clipBar'; bar.setAttribute('role', 'status'); bar.style.cssText = 'position:fixed;left:0;right:0;top:0;z-index:99998;padding:calc(8px + env(safe-area-inset-top)) 12px 8px;background:#14213d;color:#fff;font:700 16px/1.4 system-ui,sans-serif;text-align:center;pointer-events:none'; document.body.append(bar);
    const tell = () => { bar.textContent = step === '計測' ? `動画で確認中 あと約${Math.ceil(Math.max(0, min * 60 - (performance.now() - a1) / 1000, size.sec - player.currentTime))}秒` : step === '速さの計算' ? '動画は終わりました。速さを計算しています' : '動画で確認中 準備しています'; };
    tell(); const telling = setInterval(tell, 500);
    step = '準備'; const a0 = performance.now(); $('btnCam').click();
    if (!await until(() => asked && player && player.currentTime > .2, 20)) throw new Error(asked ? `動画を再生できませんでした ${$('stat').textContent}` : '動画に差し替えられず、本物のカメラで始まりました');
    const wait4 = async () => { if (!live && player.currentTime > Math.min(LEAD, size.sec / 2)) player.currentTime = 0; return live || /計測中/.test($('band').textContent); };
    { const a = performance.now(); while (!await wait4()) { if (performance.now() - a > 180000) throw new Error(`準備OKになりませんでした: ${$('pMain').textContent} ${$('stat').textContent}`); await nap(100); } }
    begin(); step = '計測'; const wait = (performance.now() - a0) / 1000, v = player;
    v.addEventListener('ended', () => { plays++; if ((performance.now() - a1) / 60000 < min) { v.currentTime = 0; v.play(); } else over = true; });
    await until(() => { if (!over && !v.ended && v.paused) v.play().catch(() => {}); return over; }, min * 60 + size.sec + 60); over = true; const ran = (performance.now() - a1) / 1000;
    step = '速さの計算'; $('btnCam').click(); const a2 = performance.now(); await nap(700);
    const fin = await until(() => !/計算中|計算しています|あと約/.test($('help').innerText), 240), calc = (performance.now() - a2) / 1000;
    $('btnDiagCopy').click(); await until(() => note, 3); clearInterval(beat); clearInterval(telling);
    done([`動画で確認 ${file.name}(${size.sec.toFixed(0)}秒・${size.w}x${size.h})を${plays}回`, `準備OKまで ${wait.toFixed(1)}秒 / 計測 ${ran.toFixed(0)}秒 / 速さの計算 ${calc.toFixed(1)}秒${fin ? '' : 'で終わらず'}`, `結果 ${$('help').innerText.replace(/\s+/g, ' ').replace(/素振ログに.*?残しました。/, '(確認用なので、素振ログには残していません)').replace(/本数を変える.*$/, '')}`, note].join('\n'));
  }
  function done(text) { // 結果の上に重ねて出す
    if ($('clipBar')) $('clipBar').remove();
    clearInterval(beat); try { del.call(store, MARK); } catch (e) { /* そのまま */ }
    const d = document.createElement('div'); d.id = 'clipDone'; d.setAttribute('role', 'dialog'); d.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:99999;padding:16px 20px calc(16px + env(safe-area-inset-bottom));background:#fff;color:#14213d;font:16px/1.6 system-ui,sans-serif;box-shadow:0 -4px 20px rgba(0,0,0,.4)';
    const p = document.createElement('p'); p.style.cssText = 'margin:0 0 12px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:35vh;overflow:auto'; p.textContent = text.split('\n').slice(0, 3).join('\n');
    const b = document.createElement('button'); b.type = 'button'; b.textContent = '結果をコピー'; b.style.cssText = 'display:block;width:100%;padding:14px;border:0;border-radius:12px;background:#14213d;color:#fff;font:700 17px system-ui,sans-serif';
    b.onclick = async () => { if (await copy(text)) { b.textContent = 'コピーしました'; return; } const t = document.createElement('textarea'); t.value = text; t.style.cssText = 'width:100%;height:8em'; b.replaceWith(t); t.select(); };
    d.append(p, b); document.body.append(d);
  }
})();
