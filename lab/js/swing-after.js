// とめたあとに、録画から竹刀の向きを測り直して、1本ごとの速さを出す(2026-12-26)
// 振っている間の竹刀のAIは、ぶれて薄くなったコマで見失う。録画はカメラが動かないので、動かない背景を引けば、薄い竹刀も「手から伸びる細い線」として残る。
// その線の向きを、前後のコマで無理なくつながるように選ぶ。速さは、振り下ろしの中でいちばん速く回っている所から出す(swingSpeeds)。
// 確かめた動画: 家の録画 17:15(1秒約28コマ)。緑テープの剣先から付けた正解112コマで、向きが12度以内だったのは112(竹刀のAI v5 は82)
import { openFrames } from './mp4-frames.js?v=20261231b';
import { wristHeight, recount } from './swing-recount.js?v=20270101a';
export const N = 120, DEG = 360 / N; // 向きの刻み(3度)
const RS = []; for (let r = 0.6; r < 2.09; r += 0.07) RS.push(r); // 手からの距離(胴の長さが1)
const OFFS = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6].map((k) => k * 0.12); // 線の横のずれ。まん中の5本が候補、4つ隣が両わき
const UX = [], UY = []; for (let i = 0; i < N; i++) { UX.push(Math.cos(i * 2 * Math.PI / N)); UY.push(Math.sin(i * 2 * Math.PI / N)); }
const med = (a) => { const b = Array.from(a).sort((x, y) => x - y), h = b.length >> 1; return b.length % 2 ? b[h] : (b[h - 1] + b[h]) / 2; };

function blur3(a, w, h, out) { // 1-2-1 のぼかし(縦横)を1回
  const t = new Float32Array(a.length);
  for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) t[o + x] = (a[o + (x ? x - 1 : 0)] + 2 * a[o + x] + a[o + (x < w - 1 ? x + 1 : x)]) / 4; }
  for (let y = 0; y < h; y++) { const o = y * w, u = y ? o - w : o, d = y < h - 1 ? o + w : o; for (let x = 0; x < w; x++) out[o + x] = (t[u + x] + 2 * t[o + x] + t[d + x]) / 4; }
  return out;
}
// 背景と、画素ごとのゆれ。frames: 録画全体から取った RGBA の列
export function makeBg(frames, w, h) {
  const n = frames.length, m = n >> 1, rgb = new Uint8Array(w * h * 3), buf = new Uint8Array(n), noise = new Float32Array(w * h);
  const mid = () => { for (let i = 1; i < n; i++) { const v = buf[i]; let j = i - 1; while (j >= 0 && buf[j] > v) { buf[j + 1] = buf[j]; j--; } buf[j + 1] = v; } return buf[m]; };
  for (let p = 0; p < w * h; p++) {
    for (let c = 0; c < 3; c++) { for (let i = 0; i < n; i++) buf[i] = frames[i][p * 4 + c]; rgb[p * 3 + c] = mid(); }
    for (let i = 0; i < n; i++) { const f = frames[i]; buf[i] = Math.max(Math.abs(f[p * 4] - rgb[p * 3]), Math.abs(f[p * 4 + 1] - rgb[p * 3 + 1]), Math.abs(f[p * 4 + 2] - rgb[p * 3 + 2])); }
    noise[p] = mid();
  }
  const s = blur3(noise, w, h, new Float32Array(w * h)), wide = new Float32Array(w * h); // まわり5×5の最大
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { let v = 0; for (let j = Math.max(0, y - 2); j <= Math.min(h - 1, y + 2); j++) for (let i = Math.max(0, x - 2); i <= Math.min(w - 1, x + 2); i++) { const q = s[j * w + i]; if (q > v) v = q; } wide[y * w + x] = v; }
  return { rgb, noise: wide, w, h };
}
// 1コマの、向きごとの確からしさ。kp: 骨格17点(同じ画素の座標)、T: 胴の長さ
export function polar(img, bg, kp, T) {
  const { w, h, rgb, noise } = bg, d0 = new Float32Array(w * h);
  for (let p = 0; p < w * h; p++) {
    const r = img[p * 4], g = img[p * 4 + 1], b = img[p * 4 + 2], R = rgb[p * 3], G = rgb[p * 3 + 1], B = rgb[p * 3 + 2];
    let v = Math.max(Math.abs(r - R), Math.abs(g - G), Math.abs(b - B)); if (v < 4) { d0[p] = v; continue; }
    const q0 = (r + 8) / (R + 8), q1 = (g + 8) / (G + 8), q2 = (b + 8) / (B + 8), q = (q0 + q1 + q2) / 3;
    if (q < 0.99 && q > 0.45 && Math.max(q0, q1, q2) - Math.min(q0, q1, q2) < 0.07) v *= 0.15; // 影: 色が変わらず暗くなるだけ
    d0[p] = v;
  }
  const d = blur3(blur3(d0, w, h, new Float32Array(w * h)), w, h, new Float32Array(w * h));
  for (let p = 0; p < w * h; p++) d[p] = Math.min(30, Math.max(0, d[p] - Math.max(5, 3.5 * noise[p]))) / 30;
  // 体(胴・腕・頭)の上は見ない
  const seg = []; for (const [i, j, k] of [[5, 11, 0.55], [6, 12, 0.55], [5, 6, 0.55], [11, 12, 0.6], [5, 7, 0.32], [6, 8, 0.32], [7, 9, 0.24], [8, 10, 0.24]]) seg.push([kp[i][0], kp[i][1], kp[j][0], kp[j][1], (k * T / 2) ** 2]);
  let hx = 0, hy = 0; for (let i = 0; i < 5; i++) { hx += kp[i][0] / 5; hy += kp[i][1] / 5; } seg.push([hx, hy, hx, hy, (0.38 * T) ** 2]);
  const body = (x, y) => { for (const [ax, ay, bx, by, r2] of seg) { const vx = bx - ax, vy = by - ay, L = vx * vx + vy * vy, t = L ? Math.max(0, Math.min(1, ((x - ax) * vx + (y - ay) * vy) / L)) : 0, ex = x - ax - vx * t, ey = y - ay - vy * t; if (ex * ex + ey * ey <= r2) return true; } return false; };
  const cx = (kp[9][0] + kp[10][0]) / 2, cy = (kp[9][1] + kp[10][1]) / 2, E = new Float32Array(N), ray = E.ray = new Float32Array(N), K = RS.length, val = OFFS.map(() => new Float32Array(K)), ins = OFFS.map(() => new Uint8Array(K));
  for (let a = 0; a < N; a++) {
    for (let o = 0; o < OFFS.length; o++) for (let r = 0; r < K; r++) {
      const x = cx + UX[a] * RS[r] * T - UY[a] * OFFS[o] * T, y = cy + UY[a] * RS[r] * T + UX[a] * OFFS[o] * T;
      if (!(x >= 0 && x < w - 1 && y >= 0 && y < h - 1)) { val[o][r] = 0; ins[o][r] = 0; continue; }
      const X = x | 0, Y = y | 0, fx = x - X, fy = y - Y, p = Y * w + X;
      val[o][r] = (d[p] * (1 - fx) + d[p + 1] * fx) * (1 - fy) + (d[p + w] * (1 - fx) + d[p + w + 1] * fx) * fy;
      ins[o][r] = o >= 4 && o <= 8 && !body(x, y) ? 1 : 0;
    }
    { let n = 0, m = 0, q = 0; for (let r = 0; r < K; r++) if (ins[6][r]) { n++; m += RS[r]; q += RS[r] * val[6][r]; } ray[a] = n >= 5 ? q / m : 0; } // 手からまっすぐ伸ばした線の上の濃さ(遠いほど、手の位置のずれが向きに響かないので重く見る)
    let best = 0;
    for (let o = 4; o <= 8; o++) { let n = 0, s = 0; for (let r = 0; r < K; r++) if (ins[o][r]) { n++; s += val[o][r] - 0.6 * Math.max(val[o - 4][r], val[o + 4][r]); } if (n >= 5) best = Math.max(best, s / n * Math.min(1, n / 9)); }
    E[a] = best - (UY[a] > 0.8 ? 0.4 : 0); // ほぼ真下は、手の影や袴の動きなので下げる
  }
  return E;
}
// 前後のコマで無理なくつながる向きの列(度。ひと続きの値にして返す)
export function track(E, T) {
  const n = E.length; if (!n) return []; let C = Float64Array.from(E[0]); const back = [];
  for (let i = 1; i < n; i++) {
    const m = 1500 * Math.max(0.01, T[i] - T[i - 1]), D = new Float64Array(N), b = new Int16Array(N), nx = new Float64Array(N);
    for (let k = 0; k < N; k++) { const g = Math.min(k, N - k) * DEG; D[k] = 0.0012 * g + (g > m ? (g - m) * 0.05 : 0); }
    for (let a = 0; a < N; a++) { let bv = -1e9, bi = 0; for (let q = 0; q < N; q++) { const v = C[q] - D[(a - q + N) % N]; if (v > bv) { bv = v; bi = q; } } nx[a] = E[i][a] + bv; b[a] = bi; }
    back.push(b); C = nx;
  }
  let j = 0; for (let a = 1; a < N; a++) if (C[a] > C[j]) j = a;
  const R = new Array(n); for (let i = n - 1; i >= 0; i--) { R[i] = j; if (i) j = back[i - 1][j]; }
  let prev = null;
  return R.map((r, i) => { // 3度の刻みの間を、両どなりの値から補う
    const y0 = E[i][(r + N - 1) % N], y1 = E[i][r], y2 = E[i][(r + 1) % N], c = y0 - 2 * y1 + y2; let v = (r + (c < -1e-6 ? Math.max(-0.5, Math.min(0.5, 0.5 * (y0 - y2) / c)) : 0)) * DEG;
    if (prev != null) v += Math.round((prev - v) / 360) * 360; prev = v; return v;
  });
}
// 速く振ったコマでは、竹刀は扇形に薄く写る。細い線を探すと扇の端を拾い、1本ごとの速さがぶれた。選んだ向きのまわりで、扇のまん中(濃さの重心)に寄せる(2026-12-31)
// 緑の印つきの録画17本で、印から出した回る速さとのずれは、1本あたり約11% → 約5%(平均は印の0.95倍 → 1.04倍。幅と重みは、この録画で決めた。骨格を見る間隔も0.09秒にして)
const FAN = 24; // まわりを見る幅(度)
export function centre(A, E) {
  return A.map((a0, i) => {
    const y = E[i].ray; if (!y) return a0; let a = a0;
    for (let k = 0; k < 4; k++) {
      const L = []; let mx = 0, s = 0, m = 0;
      for (let d = -FAN; d <= FAN; d++) { const q = (a + d) / DEG, b = Math.floor(q), f = q - b, j = ((b % N) + N) % N, v = y[j] * (1 - f) + y[(j + 1) % N] * f; L.push(v); if (v > mx) mx = v; }
      if (mx < 0.02) return a0;
      for (let d = -FAN; d <= FAN; d++) { const z = Math.max(0, L[d + FAN] - 0.3 * mx); s += z; m += z * d; }
      a += m / s; if (Math.abs(m / s) < 0.2) break;
    }
    return Math.abs(a - a0) > FAN * 1.5 ? a0 : a;
  });
}
function cubic(P) { // [x, y] の列に3次の曲線を当て、x=0 の傾きを返す
  const M = [0, 1, 2, 3].map(() => [0, 0, 0, 0, 0]);
  for (const [x, y] of P) { const q = [1, x, x * x, x * x * x]; for (let r = 0; r < 4; r++) { for (let c = 0; c < 4; c++) M[r][c] += q[r] * q[c]; M[r][4] += q[r] * y; } }
  for (let c = 0; c < 4; c++) { let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r; if (Math.abs(M[p][c]) < 1e-18) return null; [M[c], M[p]] = [M[p], M[c]]; for (let r = 0; r < 4; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let q = c; q < 5; q++) M[r][q] -= k * M[c][q]; } }
  return M[1][4] / M[1][1];
}
// 1本の速さは、振り下ろし(竹刀の高さ75度〜20度)の中でいちばん速い所(2027-01-01)。前は「60度を通る瞬間」だけを見ていて、小さく振りかぶる人の振りが外れた
// 竹刀に付けたセンサー(TSUBAME)と動画3本で比べると、曲線を当てる幅がいつも前後0.125秒では、速い振りほど低く出た。逆に狭いままだと、遅い振りが高く出る。
// それで、前後に TURN 度ずつ回る時間を幅にする(速い振りほど狭い)
const MID = 45, UP = 62, WIDE = 0.125, TURN = 60;
// 小さい振りも測るので、構え直しや竹刀を下ろす動きに速さを出さないための関所(2027-01-02 yuta「誤検知しない対策の上なら」)。
// 速さは、手首で数えた振り(times: 手首がいちばん高い時)1本に1つだけ。数えた時刻の少し前から LATE 秒あとまで、次の振りの前までに下ろしたものを使う。2つあれば速いほう
// 手首の数えがない回は、前と同じく、BIG 度より上まで振りかぶった振りだけにする
// 確かめた録画5本: 本物84本は数えた時刻の0.06〜0.37秒あとで、全部残る。振り終わってからの動き2つは外れる
const EARLY = 0.15, LATE = 1.2, BIG = 85;
export function onlyCounted(S, times) {
  const C = (times || []).slice().sort((a, b) => a - b); if (!C.length) return S.filter((s) => s.top >= BIG);
  const best = new Map();
  for (const s of S) { let k = -1; while (k + 1 < C.length && C[k + 1] - EARLY <= s.t) k++; if (k < 0 || s.t - C[k] > LATE) continue; if (!best.has(k) || s.w > best.get(k).w) best.set(k, s); }
  return S.filter((s) => [...best.values()].includes(s));
}
// 撮っている間に数えた時刻 times を、録画の時刻に直す(2027-01-02)。2つは別の時計で、録画の始まりが遅れる端末では、そのまま比べると本物の振りまで外れる
// own: 録画から測り直した手首の頂点の時刻、seen: 録画の中で見た範囲 [始め, 終わり] の列。いちばん多くの頂点が重なるずれを探す。6割も重ならなければ null(時刻では選べない)
export function toFilm(times, own, seen) {
  const C = (times || []).slice().sort((a, b) => a - b), near = (t) => own.reduce((a, b) => (Math.abs(b - t) < Math.abs(a - t) ? b : a), Infinity); if (!C.length || !own.length) return null;
  const hit = (o, tol) => C.filter((c) => seen.some(([a, b]) => c + o >= a && c + o < b)).map((c) => [c, near(c + o) - c]).map((x) => [...x, Math.abs(x[1] - o) <= tol]);
  let best = null; for (let n = 0; n <= 80; n++) for (const o of n ? [-n / 50, n / 50] : [0]) { const q = hit(o, 0.15), k = q.filter((x) => x[2]).length; if (!best || k > best.k) best = { o, k }; } // 同じ数なら、ずれの小さいほう
  const d = hit(best.o, 0.15).filter((x) => x[2]).map((x) => x[1]).sort((a, b) => a - b); if (d.length < 2) return null;
  const all = hit(d[d.length >> 1], 0.25), ok = all.filter((x) => x[2]); if (ok.length < 2 || ok.length < 0.6 * all.length) return null;
  return C.map((c) => c + ok.reduce((a, b) => (Math.abs(b[0] - c) < Math.abs(a[0] - c) ? b : a))[1]); // 頂点が重ならなかった振りは、近くの振りのずれで直す
}
// 録画から測り直した手首の頂点。P: [[秒, 手首の高さ], …](見ていない所は間があく)
export function peaksOf(P) {
  const G = []; for (const p of P.slice().sort((a, b) => a[0] - b[0])) { const g = G[G.length - 1]; if (g && p[0] - g[g.length - 1][0] < 1e-4) continue; if (g && p[0] - g[g.length - 1][0] < 0.6) g.push(p); else G.push([p]); }
  return G.flatMap((g) => recount(g));
}
// ひと続きのコマから、振り下ろしごとの速さ。front: 向いている側(画面の右が 1)、hands: 両手のまん中、mpp: 1画素が何メートルか
export function swingSpeeds({ E, T, front, hands, mpp, effM, monoM }) {
  const A = centre(track(E, T), E), out = [], el = A.map((a) => { const r = a * Math.PI / 180; return Math.atan2(-Math.sin(r), Math.cos(r) * front) * 180 / Math.PI; });
  const gaps = T.slice(1).map((t, i) => t - T[i]).sort((x, y) => x - y), LEAST = Math.max(0.06, 2.6 * (gaps[gaps.length >> 1] || 0)); // 曲線を当てるのに足りるコマが入る、いちばん狭い幅
  const near = (t, win) => { const J = []; for (let q = 0; q < A.length; q++) if (Math.abs(T[q] - t) <= win) J.push(q); return J; }, slope = (Q, u) => cubic(Q.map((q) => [T[q] - u, A[q] * Math.PI / 180]));
  for (let i = 1; i < A.length; i++) {
    if (!(el[i - 1] > MID && el[i] <= MID && el[i - 1] < 150)) continue;
    let top = -180; for (let q = i - 1; q >= 0 && T[q] >= T[i] - 0.4; q--) top = Math.max(top, el[q]); if (top < UP) continue; // 振りかぶっていない
    const Q0 = near(T[i], WIDE), w0 = Q0.length < 5 ? 0 : Math.abs(slope(Q0, T[i]) || 0), win = Math.min(WIDE, Math.max(LEAST, TURN * Math.PI / 180 / Math.max(w0, 0.1)));
    let t = null, w = 0, J = null; // 振り下ろしの間で、いちばん速く回っている所を探す
    for (let u = T[i] - 0.1; u <= T[i] + 0.07; u += 0.008) {
      const Q = near(u, win); if (Q.length < 5 || T[Q[0]] > u - 0.05 || T[Q[Q.length - 1]] < u + 0.05) continue; // コマが足りない・録画の端
      const k = Q.reduce((a, b) => (Math.abs(T[b] - u) < Math.abs(T[a] - u) ? b : a)); if (el[k] > 75 || el[k] < 20) continue;
      const x = slope(Q, u); if (x == null || Math.sign(-Math.sin(A[k] * Math.PI / 180) * x) !== front) continue; // 前へ下りる動きだけ
      if (Math.abs(x) > Math.abs(w)) { t = u; w = x; J = Q; }
    }
    if (t == null || (out.length && t - out[out.length - 1].t < 0.25)) continue;
    if (J.reduce((s, q) => s + E[q][((Math.round(A[q] / DEG) % N) + N) % N], 0) / J.length < 0.08) continue; // 竹刀がほとんど写っていない
    let n = 1; while (n < T.length - 1 && T[n] < t) n++; const r = (A[n - 1] + (A[n] - A[n - 1]) * (t - T[n - 1]) / (T[n] - T[n - 1])) * Math.PI / 180;
    const vh = [0, 1].map((k) => { const q = J.map((m) => [T[m] - t, hands[m][k]]), mx = q.reduce((s, p) => s + p[0], 0) / q.length, my = q.reduce((s, p) => s + p[1], 0) / q.length; return q.reduce((s, p) => s + (p[0] - mx) * (p[1] - my), 0) / q.reduce((s, p) => s + (p[0] - mx) ** 2, 0) * mpp; });
    const at = (L) => Math.min(30, Math.hypot(vh[0] - w * L * Math.sin(r), vh[1] + w * L * Math.cos(r)));
    out.push({ t, top, w: Math.abs(w) * 180 / Math.PI, tip: at(effM), mono: at(monoM), hand: Math.min(30, Math.hypot(vh[0], vh[1])) });
  }
  return out;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const LONG = 480, CHUNK = 3, MAXSEC = 30, WANT = 16, POSE_GAP = 0.09, SLOW_GAP = 0.17, SLOW = 90, ENOUGH = 10, FAST = 2, KEEP = 0.92; // 絵の長い辺 / ひとまとまりの秒数 / 見る長さの合計 / 骨格を見る間隔(秒)。0.17 では、振り下ろしの間の手の位置を粗くつなぐので、見るコマが少しずれると1本の速さが動いた(2026-12-31)。骨格1回が SLOW ミリ秒より長い端末では、待ちが延びすぎないよう SLOW_GAP。WANT: これだけ振りが入れば、残りは見ない。ENOUGH: 結果に速さを出すのに要る本数(speedometer.html の REL_MIN と同じ)。FAST: 録画を読む速さ(倍)。はじめの1秒でコマが KEEP より減る端末では、等速で読み直す(コマが減ると、速さが低めに出て、測れない振りも増えた。2026-12-27)
// 録画(Blob)から速さを測る。pose(bitmap) → 骨格17点か null。cancelled() が true になったらやめて null
// times: 手首で数えた振りの時刻(録画の始まりから何秒)。分かれば、振っている所だけを見る
// sword(絵, 切り出し) → 竹刀のモデル B(前・今・後の3コマ)の答えか null。背景を引いた線と、モデルの答えの向きを足し合わせて選ぶ(2026-12-26)。
// 家の録画3本の正解177コマで、向きが12度以内だったのは、背景だけ160、足し合わせると171(試作)。モデルが使えないときは背景だけで測る
const CROPS = [3.5, 4, 4.5, 5, 6]; // 切り出しの一辺(胴の長さの何倍か)。録画ごとに、はじめの、手が動いている15コマで一番よく見える大きさを選ぶ
function swordVotes(F, kps, T, sword, w, h) { // 1コマの答え: [向き(度), 強さ]
  const full = new OffscreenCanvas(w, h), fx = full.getContext('2d'), cut = new OffscreenCanvas(192, 576), cc = cut.getContext('2d');
  return async (i, k) => {
    const kp = kps[i], side = T * k, x0 = (kp[9][0] + kp[10][0]) / 2 - side / 2, y0 = (kp[9][1] + kp[10][1]) / 2 - side / 2, z = 192 / side;
    cc.fillStyle = '#777'; cc.fillRect(0, 0, 192, 576);
    const ax = Math.max(0, x0), ay = Math.max(0, y0), bx = Math.min(w, x0 + side), by = Math.min(h, y0 + side); if (!(bx > ax && by > ay)) return null;
    [Math.max(0, i - 1), i, Math.min(F.length - 1, i + 1)].forEach((j, n) => { const q = Math.abs(F[j].t - F[i].t) <= 0.15 ? j : i; fx.putImageData(new ImageData(F[q].img, w, h), 0, 0); cc.drawImage(full, ax, ay, bx - ax, by - ay, (ax - x0) * z, (ay - y0) * z + 192 * n, (bx - ax) * z, (by - ay) * z); });
    const d = await sword(cut.transferToImageBitmap(), [x0, y0, side]); if (!d) return null;
    const dx = d.tip[0] - d.grip[0], dy = d.tip[1] - d.grip[1], ok = Math.hypot(dx, dy) > 0.6 * T && [9, 10].some((j) => Math.hypot(d.grip[0] - kp[j][0], d.grip[1] - kp[j][1]) < 0.9 * T);
    return [Math.atan2(dy, dx) * 180 / Math.PI, ok ? Math.min(1, d.sc) : 0];
  };
}
const gapOf = (F) => { const g = F.slice(1).map((f, i) => f.t - F[i].t).sort((x, y) => x - y); return g[Math.floor(g.length * 0.2)]; }; // 録画のコマの間隔(抜けたコマの分は長く出るので、短いほうから見る)
// iPhone は、一度も再生していない <video> の絵を渡さない(キャンバスに何も描かれない)。描く前に一瞬だけ流して止める(2026-12-31 実機: 本数18本に対し、速さが0本。PCで同じ条件をまねると0本になった)
export async function wakeVideo(v) {
  try { await Promise.race([v.play(), sleep(1500)]); if (v.requestVideoFrameCallback) await Promise.race([new Promise((z) => v.requestVideoFrameCallback(z)), sleep(400)]); } catch (e) { /* 流せない端末: そのまま読む */ } v.pause();
}
const noPic = (S) => !S.length || S.every((f) => f[3] === 0) || S.every((f) => { for (let i = 0; i < f.length; i += 404) if (f[i] !== S[0][i]) return false; return true; }); // 何も描かれていない・どこを読んでも同じ絵
export const memo = {}; // いちばん新しい回の、計算の中身(「数字をコピー」に出す。速さが出ない端末で、どこで止まったかを見るため)
export async function measure({ blob, times = null, pose, sword = null, debug = false, effM, monoM, onProgress = () => {}, onStill = null, cancelled = () => false }) {
  const v = document.createElement('video'), url = URL.createObjectURL(blob); v.muted = true; v.playsInline = true; v.preload = 'auto';
  v.style.cssText = 'position:fixed;left:0;top:0;width:2px;height:2px;opacity:0.01;pointer-events:none'; document.body.appendChild(v);
  const wait = (ev, ms) => new Promise((res) => { const f = () => { clearTimeout(k); v.removeEventListener(ev, f); res(true); }, k = setTimeout(() => { v.removeEventListener(ev, f); res(false); }, ms); v.addEventListener(ev, f); });
  const seek = async (t) => { const p = wait('seeked', 3000); v.currentTime = t; return p; };
  for (const k in memo) delete memo[k]; memo.step = '読み込み';
  try {
    if (!v.requestVideoFrameCallback) return null;
    // iPhone(iOS 26.6)では、src を入れただけの <video> は中身を読みに行かず、loadeddata が来ないまま8秒であきらめていた(2026-12-31 実機: 本数18本に対し、速さが0本)。
    // すぐ流し始めて読ませる。それでも開けなければ、コマを直接取り出せる録画なら <video> なしで測る
    const film0 = await openFrames(blob), ld = wait('loadeddata', film0 ? 3000 : 8000); v.src = url; v.load(); v.play().catch(() => {}); const vid = await ld; memo.video = vid; if (!vid && !film0) return null;
    if (vid && !Number.isFinite(v.duration)) { const p = wait('durationchange', 4000); v.currentTime = 1e7; await p; await sleep(50); await seek(0); }
    const times0 = film0 ? film0.times : null, dur = vid ? v.duration : Math.max(...times0) + 0.03; if (!Number.isFinite(dur) || dur < 2) return null;
    if (vid) await wakeVideo(v); memo.step = '背景';
    const [W, H0] = vid ? [v.videoWidth, v.videoHeight] : film0.size, sc = LONG / Math.max(W, H0), w = Math.round(W * sc), h = Math.round(H0 * sc), cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const cx = cv.getContext('2d', { willReadFrequently: true }), grab = (src = v) => { cx.drawImage(src, 0, 0, w, h); return cx.getImageData(0, 0, w, h).data; };
    const S = []; for (let i = 0; vid && i < 21; i++) { if (cancelled()) return null; if (await seek(dur * (i + 0.5) / 21)) S.push(grab()); if (S.length === 1 && onStill) { onStill(cv); onStill = null; } onProgress(0.1 * (i + 1) / 22); } memo.bg = `頭出し${S.length}枚`;
    if (film0 && (S.length < 9 || noPic(S))) { // 頭出しでは絵が読めない端末: 録画のコマから、同じ間隔で21枚選ぶ
      S.length = 0; let n = 0; await film0.read(0, dur, async (f, t) => { if (cancelled()) return false; if (t >= dur * (n + 0.5) / 21) { S.push(grab(f)); n++; if (n === 1 && onStill) { onStill(cv); onStill = null; } onProgress(0.1 * n / 22); } return n < 21; }).catch(() => {}); if (cancelled()) return null; memo.bg = `録画のコマ${S.length}枚`;
    }
    if (S.length < 9 || noPic(S)) return null;
    const bg = makeBg(S, w, h); S.length = 0; onProgress(0.1);
    // 長い録画は、全体から同じ間隔で選んだ所だけ見る
    const tm = (times || []).filter((t) => t > 0 && t < dur), lo = tm.length ? Math.max(0, tm[0] - 0.8) : 0, hi = tm.length ? Math.min(dur, tm[tm.length - 1] + 1.5) : dur;
    const nAll = Math.max(1, Math.ceil((hi - lo) / CHUNK)), at = (n) => { const q = []; for (let i = 0; i < n; i++) q.push(n === nAll ? lo + i * CHUNK : lo + (hi - lo - CHUNK) * i / Math.max(1, n - 1)); return q; };
    const inside = (q) => tm.filter((t) => q.some((a) => t + 0.3 >= a && t + 0.3 < a + CHUNK)).length; let nUse = Math.min(nAll, Math.floor(MAXSEC / CHUNK)); if (tm.length) for (let n = 1; n <= nUse; n++) if (inside(at(n)) >= WANT) { nUse = n; break; }
    const starts = at(nUse);
    const Ps = [], wrist = []; let frames = 0, crop = 0, job = null, asked = 0, lag = 0, rate = FAST, tried = false, gap = POSE_GAP; const ms = [];
    const chunks = []; let film = film0; // 録画のコマを直接読む(コマが抜けない)。途中でだめになったら、その先は再生して拾う
    memo.step = 'コマ'; memo.read = memo.pose = 0;
    const speedsOf = (c, E) => swingSpeeds({ ...c, E, front: med(Ps.map((p) => p[1])) >= 0 ? 1 : -1, mpp: 0.5 / med(Ps.map((p) => p[0])), effM, monoM }).filter((s) => s.t >= c.from && s.t < c.to); // 胴(肩〜腰)は約50cm とみる(手の速さに使うだけ)
    for (let c = 0; c < starts.length; c++) {
      if (cancelled()) return null; const a = Math.max(0, starts[c] - 0.3), b = Math.min(dur, starts[c] + CHUNK + 0.3); if (!film) await seek(a);
      const part = (x) => onProgress(0.1 + 0.9 * (c + Math.max(0, Math.min(1, x))) / starts.length); // ひとまとまりの中の進み(流す所までで0.7)
      const F = [], K = []; let busy = false, lastPose = -1, on = true, lost = false; v.playbackRate = rate;
      const ask = async (t) => { busy = true; lastPose = t; const p0 = performance.now(); try { const bm = await createImageBitmap(cv), kp = await pose(bm); if (kp) K.push([t, kp]); } catch (e) { /* 次のコマで */ } busy = false; if (ms.push(performance.now() - p0) === 12) { memo.poseMs = Math.round(med(ms)); if (memo.poseMs > SLOW) gap = SLOW_GAP; } };
      if (film) {
        try { await film.read(a, b, async (f, t) => { if (cancelled()) return false; if (F.length && t <= F[F.length - 1].t) return true; F.push({ t, img: grab(f) }); part(0.7 * (t - a) / (b - a)); if (t - lastPose >= gap) await ask(t); else if (F.length % 4 === 0) await sleep(0); return true; }); } catch (e) { if (!vid) return null; film = null; F.length = K.length = 0; lastPose = -1; await seek(a); }
        if (cancelled()) return null;
      }
      if (!film) await new Promise((done) => {
        const end = () => { if (!on) return; on = false; clearTimeout(k); v.pause(); done(); }, k = setTimeout(end, (b - a) * 2500 + 2000);
        const step = (now, md) => { if (!on) return; if (rate > 1 && !lost && !tried && md.mediaTime >= a + 1 && F.length > 5) { tried = true; if (F.length < KEEP * (F[F.length - 1].t - F[0].t) / gapOf(F)) { lost = true; end(); return; } } if (cancelled() || md.mediaTime >= b) { end(); return; } if (!F.length || md.mediaTime > F[F.length - 1].t) { F.push({ t: md.mediaTime, img: grab() }); part(0.7 * (md.mediaTime - a) / (b - a)); if (!busy && md.mediaTime - lastPose >= gap) ask(md.mediaTime); } v.requestVideoFrameCallback(step); };
        v.requestVideoFrameCallback(step); v.addEventListener('ended', end, { once: true }); v.play().catch(end);
      });
      for (let i = 0; i < 100 && busy; i++) await sleep(50);
      if (!film && rate > 1 && F.length > 5 && F.length < KEEP * (F[F.length - 1].t - F[0].t) / gapOf(F)) lost = true; // はじめの1秒は足りていても、あとからコマが抜けることがある(2026-12-31 PC: 417コマのうち311しか読めなかった)。ひとまとまりごとに見て、足りなければ等速で読み直す
      if (lost) { rate = 1; c--; continue; }
      memo.read += F.length; memo.pose += K.length; memo.film = !!film; K.sort((x, y) => x[0] - y[0]); if (F.length < 12 || K.length < 3) { part(1); continue; }
      const kpAt = (t) => { let i = 1; while (i < K.length - 1 && K[i][0] < t) i++; const [t0, p] = K[i - 1], [t1, q] = K[i], f = Math.max(0, Math.min(1, (t - t0) / Math.max(1e-6, t1 - t0))); return p.map((z, j) => [z[0] + (q[j][0] - z[0]) * f, z[1] + (q[j][1] - z[1]) * f]); };
      for (const [t, k] of K) wrist.push([t, wristHeight(k)]);
      for (const [, k] of K) Ps.push([Math.hypot((k[5][0] + k[6][0] - k[11][0] - k[12][0]) / 2, (k[5][1] + k[6][1] - k[11][1] - k[12][1]) / 2), k[9][0] + k[10][0] - k[5][0] - k[6][0]]);
      const torso = med(Ps.map((p) => p[0])); if (torso < 12) continue;
      const E = [], H = [], kps = []; for (let i = 0; i < F.length; i++) { const kp = kpAt(F[i].t); kps.push(kp); E.push(polar(F[i].img, bg, kp, torso)); if (!sword) F[i].img = null; H.push([(kp[9][0] + kp[10][0]) / 2, (kp[9][1] + kp[10][1]) / 2]); if (i % 6 === 5) { part(0.7 + 0.3 * i / F.length); await sleep(0); } }
      const E0 = sword ? E.map((e) => Object.assign(e.slice(), { ray: e.ray })) : E; // モデルの答えを足す前の、背景だけの分
      const mine = { T: F.map((f) => f.t), hands: H, from: starts[c], to: starts[c] + CHUNK }, want = tm.filter((t) => t + 0.3 >= mine.from && t + 0.3 < mine.to).length;
      const plain = want ? speedsOf(mine, E0).length : 0; // 背景だけで、数えた振りの6割以上が測れたら、モデルには聞かない(待ちが短くなる)
      if (sword && want && plain >= want * 0.6) { for (const f of F) f.img = null; } else if (sword && lag > (film ? 24000 : 12000)) { if (job) await job; job = null; for (const f of F) f.img = null; } else if (sword) { // 待ちが合わせて12秒(再生せずに読めた分だけ早く終わるので、そのときは24秒)を超えた遅い端末では、残りは背景だけで測る。次のひとまとまりを再生している間に計算する(絵を持ちすぎないよう、前の分が終わってから)
        const q0 = performance.now(); if (job) await job; lag += performance.now() - q0; if (cancelled()) return null;
        const Ts = med(K.map(([, k]) => Math.max(Math.hypot((k[5][0] + k[6][0] - k[11][0] - k[12][0]) / 2, (k[5][1] + k[6][1] - k[11][1] - k[12][1]) / 2), 2 * Math.hypot(k[5][0] - k[6][0], k[5][1] - k[6][1])))), ask1 = swordVotes(F, kps, Ts, sword, w, h);
        job = (async () => {
          if (!crop) { const s = CROPS.map(() => 0); const mv = H.map((p, i) => [i ? Math.hypot(p[0] - H[i - 1][0], p[1] - H[i - 1][1]) : 0, i]).sort((x, y) => y[0] - x[0]).slice(0, F.length >> 1).map((x) => x[1]); // 手が動いているコマだけで選ぶ(構えたままのコマでは、合う大きさが違った)
            for (let n = 0; n < 15; n++) for (let q = 0; q < CROPS.length; q++) { if (cancelled()) return; const a = await ask1(mv[Math.floor((n + 0.5) * mv.length / 15)], CROPS[q]); if (a) s[q] += a[1]; } crop = CROPS[s.indexOf(Math.max(...s))]; }
          for (let i = 0; i < F.length; i++) {
            if (cancelled()) return; const a = await ask1(i, crop); if (!a || !a[1]) continue; asked++;
            for (let n = 0; n < N; n++) { const g = ((n * DEG - a[0]) % 360 + 540) % 360 - 180; E[i][n] += a[1] * Math.exp(-g * g / 72); }
          }
          for (const f of F) f.img = null;
        })().catch(() => {});
      }
      frames += F.length; chunks.push({ ...mine, E, E0 }); part(1);
    }
    if (job) await job; if (cancelled()) return null;
    if (!Ps.length) return null;
    const all = (key) => { const q = []; for (const c of chunks) for (const s of speedsOf(c, c[key])) if (!q.some((r) => Math.abs(r.t - s.t) < 0.25)) q.push(s); return onlyCounted(q, gate); };
    const gate = tm.length ? toFilm(tm, peaksOf(wrist), chunks.map((c) => [c.from, c.to])) : null; memo.gate = gate ? med(gate.map((t, i) => t - tm[i])).toFixed(2) : 'なし';
    // 背景だけで足りる本数が測れたら、そちらを使う。モデルを足すと、回る速さが緑の印より15〜39%高く出た(背景だけは -10〜+7%。家の録画3本、2026-12-27)。暗くて背景だけでは足りないときは、モデルを足した答えを使う
    let useB = false, res = all('E0'); if (asked && res.length < ENOUGH) { const q = all('E'); if (q.length > res.length) { res = q; useB = true; } }
    const m0 = res.length ? med(res.map((s) => s.tip)) : 0, ok = res.filter((s) => s.tip <= m0 * 1.4); // ふつうの振りの1.4倍を超えるものは、向きの読み違いとみて使わない(撮っている間の測り方と同じ上限)
    memo.step = '最後まで'; memo.n = ok.length;
    return { film: !!film, rate, swings: ok, dropped: res.length - ok.length, frames, sec: chunks.length * CHUNK, all: nUse === nAll, crop, asked: useB ? asked : 0, lag: Math.round(lag), ...(debug ? { dbg: chunks.map((c) => [c.T, track(useB ? c.E : c.E0, c.T)]) } : {}) };
  } finally { v.pause(); v.removeAttribute('src'); v.load(); v.remove(); URL.revokeObjectURL(url); }
}
