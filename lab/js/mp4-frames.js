// 録画(MP4)から、コマを1枚も落とさずに取り出す(2026-12-27)。
// 録画を再生しながらコマを拾うと、スマホでは計算が重なってコマが抜け、速さを測れない振りが増えた(実機で18本中9本。同じ録画をPCでは16本)。
// ここでは、ファイルの中の表(moov)からコマの場所を読み、WebCodecs の VideoDecoder に順に渡す。再生の時計を待たないので、待ち時間も短くなる。
// 使えないとき(MP4でない・細切れのMP4・回転つき・VideoDecoder がない)は null を返す。呼ぶ側は、今までどおり再生して拾う
const kids = (d, a, b) => { const o = []; while (a + 8 <= b) { let n = d.getUint32(a), h = 8; if (n === 1) { n = Number(d.getBigUint64(a + 8)); h = 16; } else if (n === 0) n = b - a; if (n < h || a + n > b) break; o.push({ k: String.fromCharCode(d.getUint8(a + 4), d.getUint8(a + 5), d.getUint8(a + 6), d.getUint8(a + 7)), a: a + h, b: a + n }); a += n; } return o; };
const find = (d, box, ...path) => { for (const k of path) { box = box && kids(d, box.a, box.b).find((x) => x.k === k); } return box; };

// moov の中身から、映像のコマの一覧を作る。[{ at: ファイルの中の場所, n: バイト数, t: 時刻(秒), key }](書かれている順)
export function readTable(d) {
  const moov = { a: 0, b: d.byteLength };
  const mvScale = (() => { const m = find(d, moov, 'mvhd'); return m ? d.getUint32(m.a + (d.getUint8(m.a) ? 20 : 12)) : 0; })();
  for (const trak of kids(d, moov.a, moov.b).filter((x) => x.k === 'trak')) {
    const hd = find(d, trak, 'mdia', 'hdlr'); if (!hd || d.getUint32(hd.a + 8) !== 0x76696465) continue; // 'vide'
    const tk = find(d, trak, 'tkhd'), mx = tk.a + (d.getUint8(tk.a) ? 52 : 40); if (d.getInt32(mx) !== 65536 || d.getInt32(mx + 4) !== 0 || d.getInt32(mx + 12) !== 0 || d.getInt32(mx + 16) !== 65536) return null; // 回転つき
    const md = find(d, trak, 'mdia', 'mdhd'), scale = d.getUint32(md.a + (d.getUint8(md.a) ? 20 : 12)), st = find(d, trak, 'mdia', 'minf', 'stbl'), T = {}; for (const x of kids(d, st.a, st.b)) T[x.k] = x.a;
    const e = T.stsd + 8, avc1 = { a: e + 8, b: e + d.getUint32(e) }, name = d.getUint32(e + 4); if (name !== 0x61766331 && name !== 0x61766333) return null; // avc1・avc3
    const cc = kids(d, avc1.a + 78, avc1.b).find((x) => x.k === 'avcC'); if (!cc) return null;
    const hex = (i) => d.getUint8(cc.a + i).toString(16).padStart(2, '0'), codec = 'avc1.' + hex(1) + hex(2) + hex(3), description = new Uint8Array(d.buffer.slice(d.byteOffset + cc.a, d.byteOffset + cc.b));
    const N = d.getUint32(T.stsz + 8), same = d.getUint32(T.stsz + 4), S = []; if (!N) return null;
    let tick = 0; for (let i = 0, p = T.stts + 8, n = d.getUint32(T.stts + 4); i < n; i++, p += 8) { const c = d.getUint32(p), dt = d.getUint32(p + 4); for (let j = 0; j < c && S.length < N; j++) { S.push({ at: 0, n: same || d.getUint32(T.stsz + 12 + 4 * S.length), t: tick, key: !T.stss }); tick += dt; } }
    if (S.length !== N) return null;
    if (T.ctts) for (let i = 0, k = 0, p = T.ctts + 8, n = d.getUint32(T.ctts + 4); i < n; i++, p += 8) for (let j = d.getUint32(p); j > 0 && k < N; j--) S[k++].t += d.getInt32(p + 4);
    if (T.stss) for (let i = 0, n = d.getUint32(T.stss + 4); i < n; i++) S[d.getUint32(T.stss + 8 + 4 * i) - 1].key = true;
    const co = T.stco || T.co64, big = !T.stco, nc = d.getUint32(co + 4), sc = T.stsc, ns = d.getUint32(sc + 4);
    for (let c = 0, k = 0, r = 0; c < nc && k < N; c++) { while (r + 1 < ns && d.getUint32(sc + 8 + 12 * (r + 1)) <= c + 1) r++; let at = big ? Number(d.getBigUint64(co + 8 + 8 * c)) : d.getUint32(co + 8 + 4 * c); for (let j = d.getUint32(sc + 8 + 12 * r + 4); j > 0 && k < N; j--) { S[k].at = at; at += S[k++].n; } }
    let shift = 0; const el = find(d, trak, 'edts', 'elst'); // 始まりのずれ
    if (el) { const v1 = d.getUint8(el.a), n = d.getUint32(el.a + 4); let p = el.a + 8; for (let i = 0; i < n; i++, p += v1 ? 20 : 12) { const dur = v1 ? Number(d.getBigUint64(p)) : d.getUint32(p), mt = v1 ? Number(d.getBigInt64(p + 8)) : d.getInt32(p + 4); if (mt < 0) shift += dur / mvScale; else { shift -= mt / scale; break; } } }
    for (const s of S) s.t = s.t / scale + shift;
    return S[0].key && S.every((s) => s.at > 0 && s.n > 0) ? { S, codec, description, size: [d.getUint16(avc1.a + 24), d.getUint16(avc1.a + 26)] } : null;
  }
  return null;
}
async function moovOf(blob) { // ファイルの一番外の並びをたどって moov を読む
  for (let at = 0, k = 0; at + 16 <= blob.size && k < 50; k++) {
    const d = new DataView(await blob.slice(at, at + 16).arrayBuffer()); let n = d.getUint32(0), h = 8; const name = d.getUint32(4); if (n === 1) { n = Number(d.getBigUint64(8)); h = 16; } else if (n === 0) n = blob.size - at; if (n < h) return null;
    if (name === 0x6d6f6f76) return n < 2e7 ? new DataView(await blob.slice(at + h, at + n).arrayBuffer()) : null;
    at += n;
  }
  return null;
}
// read(a, b, 受け取る役): 時刻 a〜b(秒)のコマを順に渡す。受け取る役(VideoFrame, 時刻)が終わるのを待って、次へ進む。受け取る役が false を返したらやめる
export async function openFrames(blob) {
  try {
    if (typeof VideoDecoder === 'undefined') return null;
    const m = await moovOf(blob), tb = m && readTable(m); if (!tb) return null;
    const { S, codec, description } = tb, config = { codec, description, optimizeForLatency: true }; if (!(await VideoDecoder.isConfigSupported(config)).supported) return null;
    const read = async (a, b, take) => {
      let i0 = 0; for (let i = 0; i < S.length && S[i].t <= a; i++) if (S[i].key) i0 = i;
      let i1 = i0; while (i1 < S.length && S[i1].t < b) i1++; if (i1 <= i0) return 0;
      const from = S[i0].at, bytes = new Uint8Array(await blob.slice(from, S[i1 - 1].at + S[i1 - 1].n).arrayBuffer());
      const Q = []; let err = null, wake = null, given = 0, stop = false, ended = false; const ring = () => { if (wake) { wake(); wake = null; } };
      const dec = new VideoDecoder({ output: (f) => { if (stop) f.close(); else Q.push(f); ring(); }, error: (e) => { err = e; ring(); } });
      const rest = () => new Promise((z) => { const k = setTimeout(() => { err = err || new Error('コマが出てこない'); z(); }, 5000); wake = () => { clearTimeout(k); z(); }; });
      try {
        dec.configure(config); let i = i0;
        for (;;) {
          if (err) throw err;
          while (i < i1 && i - i0 - given < 6) { const s = S[i++]; dec.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: Math.round(s.t * 1e6), data: bytes.subarray(s.at - from, s.at - from + s.n) })); } // 6コマずつ預ける(ためすぎると、スマホの絵の置き場が足りなくなる)
          if (i >= i1 && !ended) { ended = true; dec.flush().then(() => { ended = 'done'; ring(); }, (e) => { err = err || e; ring(); }); }
          if (!Q.length) { if (ended === 'done') break; await rest(); continue; }
          const f = Q.shift(), t = f.timestamp / 1e6; given++;
          let go = true; try { if (t >= a && t < b) go = await take(f, t); } finally { f.close(); }
          if (go === false) break;
        }
        return given;
      } finally { stop = true; for (const f of Q) f.close(); if (dec.state !== 'closed') dec.close(); }
    };
    return { read, count: S.length, times: S.map((s) => s.t), size: tb.size };
  } catch (e) { return null; }
}
