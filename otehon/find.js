// 動画の中から素振りを1本ずつ探す。返すのは、振り下ろした瞬間と、そのときの体の位置(重ねるときに使う)。
// 上げた手首がすばやく下りた所を粗く探し、見つかったらその前後だけ細かく見る。動画も骨格もどこにも送らない
const SIZE = 192;                // 骨格のモデルに入れる絵の大きさ
const COARSE = 0.1, FINE = 1 / 30; // 探すときと、決めるときの間隔(秒)
// 手首の高さ(肩から。胴の長さ = 1)。TOP より上がった所から、DROP 秒のうちに FALL 以上下がったら、1本と数える
// (高く振りかぶると手首が頭に隠れて低めに読まれるので、上がった高さより、下がった大きさで見る)
const TOP = -0.1, FALL = 0.22, DROP = 0.5;
const SCORE = 0.2;
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
const median = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];

export class Finder {
  constructor(url) {
    this.closed = false; this.done = false; this.waits = new Map(); this.no = 0; this.box = null; this.torso = [];
    this.at = 0; // ここまで探した(秒)
    this.worker = new Worker(new URL('./pose-worker.js', import.meta.url));
    this.worker.onmessage = ({ data }) => { this.waits.get(data.id)?.(data); this.waits.delete(data.id); };
    this.worker.onerror = () => { this.broken = true; for (const w of this.waits.values()) w({ error: 'worker' }); this.waits.clear(); };
    this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = SIZE;
    this.g = this.canvas.getContext('2d', { willReadFrequently: true });
    if (url) this.open(url);
  }
  // 見せている映像を動かさないように、別の video で読む
  open(url) {
    const v = this.video = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    this.opened = this.once('loadeddata');
    this.opened.catch(() => {});
    v.src = url; v.play().then(() => v.pause()).catch(() => {});
    this.box = null; this.torso = []; this.at = 0;
  }
  once(ev) {
    return new Promise((ok, ng) => {
      const timer = setTimeout(() => ng(new Error(ev)), 8000);
      this.video.addEventListener(ev, () => { clearTimeout(timer); ok(); }, { once: true });
    });
  }
  close() {
    this.closed = true; this.worker.terminate();
    for (const w of this.waits.values()) w({ error: 'closed' });
    this.waits.clear();
    if (this.video) { this.video.removeAttribute('src'); this.video.load(); }
  }
  // 正方形の範囲(映像の座標)を読む
  async read([x, y, side]) {
    const v = this.video, k = SIZE / side;
    const ax = Math.max(0, x), ay = Math.max(0, y), bx = Math.min(v.videoWidth, x + side), by = Math.min(v.videoHeight, y + side);
    this.g.fillStyle = '#000'; this.g.fillRect(0, 0, SIZE, SIZE);
    if (bx > ax && by > ay) this.g.drawImage(v, ax, ay, bx - ax, by - ay, (ax - x) * k, (ay - y) * k, (bx - ax) * k, (by - ay) * k); // はみ出した切り出しは Safari が描かない
    const px = this.g.getImageData(0, 0, SIZE, SIZE).data; const id = ++this.no;
    const res = await new Promise((ok) => { if (this.broken || this.closed) { ok({ error: 'worker' }); return; } this.waits.set(id, ok); this.worker.postMessage({ id, px }, [px.buffer]); });
    if (res.error) throw new Error(res.error);
    const kp = []; for (let i = 0; i < 17; i++) kp.push([res.kp[i * 3 + 1] * side + x, res.kp[i * 3] * side + y, res.kp[i * 3 + 2]]);
    return kp;
  }
  // その時刻の体。見えなければ null
  async pose(t) {
    const v = this.video;
    if (Math.abs(v.currentTime - t) > 0.001) { const done = this.once('seeked'); v.currentTime = t; await done; }
    const W = v.videoWidth, H = v.videoHeight, big = Math.max(W, H);
    const good = (kp) => [5, 6, 11, 12].reduce((s, i) => s + kp[i][2], 0) / 4 > SCORE;
    let kp = null;
    if (this.box) { kp = await this.read(this.box); if (!good(kp)) kp = null; }
    if (!kp) {
      const tries = [[(W - big) / 2, (H - big) / 2, big]];
      if (W > H) for (const f of [0.5, 0, 1]) tries.push([(W - H) * f, 0, H]);
      for (const r of tries) { const k = await this.read(r); if (good(k)) { kp = k; break; } }
    }
    if (!kp) { this.box = null; return null; }
    const neck = mid(kp[5], kp[6]), hip = mid(kp[11], kp[12]), len = Math.hypot(neck[0] - hip[0], neck[1] - hip[1]);
    const seen = kp.filter((p) => p[2] > SCORE);
    const far = Math.max(len * 2.2, ...seen.map((p) => 1.2 * Math.max(Math.abs(p[0] - hip[0]), Math.abs(p[1] - hip[1]))));
    this.box = [hip[0] - far, hip[1] - far, far * 2];
    this.torso.push(len);
    const T = median(this.torso.slice(-15)), feet = Math.max(kp[15][1], kp[16][1]);
    const hand = Math.max(kp[9][2], kp[10][2]) > SCORE ? mid(kp[9], kp[10]) : null; // いつも両手の真ん中で見る(片手ずつ入れ替わると、高さが跳ねる)
    return { t, neck, hip, T, feet, feetSeen: Math.max(kp[15][2], kp[16][2]) > SCORE && feet - hip[1] > T, hand, h: hand ? (neck[1] - hand[1]) / T : null, kp };
  }
  // 次の1本を探す。なければ null
  async next(end) {
    await this.opened;
    let top = null; // 振りかぶりのいちばん高い所(そこにいた最後の時刻)
    for (let t = this.at; t <= end; t += COARSE) {
      const p = await this.pose(t); this.at = t;
      if (!p || p.h == null) continue;
      if (top && t - top.t > DROP) top = null;
      if (top && top.h - p.h > FALL) {
        const hit = await this.refine(top.t, Math.min(end, top.t + DROP + 0.1));
        top = null; this.at = Math.max(t, hit ? hit.mark + 0.2 : 0) + COARSE;
        if (hit) return hit;
      } else if (p.h > TOP && (!top || p.h > top.h - 0.08)) top = { t, h: Math.max(p.h, top ? top.h : p.h) };
    }
    this.at = end + 1;
    return null;
  }
  async refine(from, to) {
    const ps = [];
    for (let t = from; t <= to; t += FINE) { const p = await this.pose(t); if (p && p.h != null) ps.push(p); }
    if (ps.length < 5) return null;
    // 1コマだけの外れを、前後の真ん中の値でならす
    const h = ps.map((p, i) => median([ps[Math.max(0, i - 1)].h, p.h, ps[Math.min(ps.length - 1, i + 1)].h]));
    // 上がりきってから下がりきるまでを、順にたどる(次の振りかぶりが始まったら、そこで終わり)
    let hi = 0, lo = 0;
    for (let i = 1; i < h.length; i++) {
      if (h[hi] - h[lo] < 0.1 && h[i] >= h[hi]) hi = lo = i;
      else if (h[i] < h[lo]) lo = i;
      else if (h[hi] - h[lo] > FALL && h[i] > h[lo] + 0.12) break;
    }
    if (h[hi] < TOP || h[hi] - h[lo] < FALL) return null;
    const i = h.findIndex((x, k) => k > hi && x <= h[lo] + (h[hi] - h[lo]) * 0.1);
    const p = ps[i], near = ps.slice(Math.max(0, i - 2), i + 3);
    const m = (f) => median(near.map(f));
    const hipX = m((q) => q.hip[0]), T = m((q) => q.T);
    return { mark: p.t, body: { x: hipX, neck: m((q) => q.neck[1]), hip: m((q) => q.hip[1]), feet: near.every((q) => q.feetSeen) ? m((q) => q.feet) : null, T, dir: m((q) => q.hand[0]) >= m((q) => q.neck[0]) ? 1 : -1 } };
  }
}
