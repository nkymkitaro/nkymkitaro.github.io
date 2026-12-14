// mp4-flat.js: スマホのChromeの録画(細切れのMP4)を、保存のときにふつうのMP4に作り直す(2026-12-14 中山さん「ファイルの保存方法だけ変えりゃええやん」)
// 細切れのままだと、再生する側によっては最初のひと切れ(数秒)しか再生されない。映像の中身(圧縮されたデータ)はそのまま、目次だけ作り直す
// 使い方: const out = await flattenMp4(blob)  失敗したら、元の blob をそのまま返す(保存を止めない)
(function (root) {
  const CONT = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'mvex', 'moof', 'traf', 'edts', 'dinf']);
  const str = (u, o) => String.fromCharCode(u[o], u[o + 1], u[o + 2], u[o + 3]);
  function boxes(u, dv, o, e) { // [{t, o, h, s}] 箱の一覧(o=箱の頭、h=見出しの長さ、s=箱の長さ)
    const out = [];
    while (o + 8 <= e) {
      let s = dv.getUint32(o), h = 8; const t = str(u, o + 4);
      if (s === 1) { s = Number(dv.getBigUint64(o + 8)); h = 16; } else if (s === 0) s = e - o;
      if (s < h || o + s > e) throw new Error('bad box ' + t);
      const b = { t, o, h, s }; if (CONT.has(t)) b.kids = boxes(u, dv, o + h, o + s); out.push(b); o += s;
    }
    return out;
  }
  const find = (bs, t) => bs && bs.find((b) => b.t === t);
  // ---- 書き出しの部品 ----
  function box(t, ...parts) { let n = 8; for (const p of parts) n += p.length; const u = new Uint8Array(n), dv = new DataView(u.buffer); dv.setUint32(0, n); for (let i = 0; i < 4; i++) u[4 + i] = t.charCodeAt(i); let o = 8; for (const p of parts) { u.set(p, o); o += p.length; } return u; }
  function u32s(arr) { const u = new Uint8Array(arr.length * 4), dv = new DataView(u.buffer); arr.forEach((v, i) => dv.setUint32(i * 4, v >>> 0)); return u; }
  const full = (t, words) => box(t, u32s([0, ...words])); // 版0・旗0
  async function flattenMp4(blob) {
    try {
      const ab = await blob.arrayBuffer(), u = new Uint8Array(ab), dv = new DataView(ab);
      const top = boxes(u, dv, 0, u.length), moov = find(top, 'moov'), ftyp = find(top, 'ftyp');
      if (!moov || !ftyp || !top.some((b) => b.t === 'moof')) return blob; // 細切れでなければ、そのまま
      // 目次(moov)から、トラックごとの決まりを読む
      const trex = {}; const mvex = find(moov.kids, 'mvex');
      if (mvex) for (const b of mvex.kids.filter((x) => x.t === 'trex')) { const p = b.o + b.h + 4; trex[dv.getUint32(p)] = { dur: dv.getUint32(p + 8), size: dv.getUint32(p + 12), flags: dv.getUint32(p + 16) }; }
      const tracks = {};
      for (const tk of moov.kids.filter((b) => b.t === 'trak')) {
        const tkhd = find(tk.kids, 'tkhd'), v = u[tkhd.o + tkhd.h], id = dv.getUint32(tkhd.o + tkhd.h + 4 + (v === 1 ? 16 : 8));
        tracks[id] = { tk, samples: [], t: null };
      }
      // 細切れ(moof)を順に読み、1コマずつの位置・大きさ・長さを集める
      for (const mf of top.filter((b) => b.t === 'moof')) {
        for (const tf of mf.kids.filter((b) => b.t === 'traf')) {
          const th = find(tf.kids, 'tfhd'); let p = th.o + th.h; const fl = dv.getUint32(p) & 0xffffff, id = dv.getUint32(p + 4); p += 8;
          const T = tracks[id], d = trex[id] || { dur: 0, size: 0, flags: 0 }; if (!T) continue;
          let base = mf.o; if (fl & 1) { base = Number(dv.getBigUint64(p)); p += 8; } if (fl & 2) p += 4;
          let dDur = d.dur, dSize = d.size, dFlags = d.flags; if (fl & 8) { dDur = dv.getUint32(p); p += 4; } if (fl & 0x10) { dSize = dv.getUint32(p); p += 4; } if (fl & 0x20) { dFlags = dv.getUint32(p); p += 4; }
          const tfdt = find(tf.kids, 'tfdt');
          if (tfdt) { const v = u[tfdt.o + tfdt.h], bt = v === 1 ? Number(dv.getBigUint64(tfdt.o + tfdt.h + 4)) : dv.getUint32(tfdt.o + tfdt.h + 4); if (T.t == null) T.t0 = bt; else if (bt !== T.t && T.samples.length) { const L = T.samples[T.samples.length - 1]; L.dur = Math.max(1, L.dur + bt - T.t); } T.t = bt; } // 切れ目の時刻に合わせて、直前のコマの長さを直す(隙間・重なり)
          if (T.t == null) { T.t = 0; T.t0 = 0; }
          let next = null;
          for (const tr of tf.kids.filter((b) => b.t === 'trun')) {
            let q = tr.o + tr.h; const ver = u[q], rf = dv.getUint32(q) & 0xffffff, n = dv.getUint32(q + 4); q += 8;
            let off = next == null ? base : next; if (rf & 1) { off = base + dv.getInt32(q); q += 4; }
            let first = null; if (rf & 4) { first = dv.getUint32(q); q += 4; }
            for (let i = 0; i < n; i++) {
              let dur = dDur, size = dSize, sf = i === 0 && first != null ? first : dFlags, cto = 0;
              if (rf & 0x100) { dur = dv.getUint32(q); q += 4; } if (rf & 0x200) { size = dv.getUint32(q); q += 4; }
              if (rf & 0x400) { sf = dv.getUint32(q); q += 4; if (i === 0 && first != null) sf = first; }
              if (rf & 0x800) { cto = ver ? dv.getInt32(q) : dv.getUint32(q); q += 4; }
              T.samples.push({ off, size, dur, cto, sync: !(sf & 0x10000) }); off += size; T.t += dur;
            }
            next = off;
          }
        }
      }
      const ids = Object.keys(tracks).filter((id) => tracks[id].samples.length);
      if (!ids.length) return blob;
      for (const id of ids) for (const s of tracks[id].samples) if (s.off + s.size > u.length) return blob; // 途中で切れたファイル
      // 新しい目次を作る(コマの位置は、あとで入れる)
      const mvhd = find(moov.kids, 'mvhd'), mvTs = dv.getUint32(mvhd.o + mvhd.h + (u[mvhd.o + mvhd.h] === 1 ? 20 : 12));
      const raw = (b) => u.slice(b.o, b.o + b.s);
      function withDur(b, durOff32, durOff64, val) { const c = raw(b), cv = new DataView(c.buffer); if (c[b.h] === 1) cv.setBigUint64(b.h + durOff64, BigInt(val)); else cv.setUint32(b.h + durOff32, Math.min(val, 0xffffffff)); return c; }
      let movieDur = 0; const stcoAt = []; // [トラック, 新しい目次の中で stco の中身が始まる位置]
      function buildTrak(id) {
        const T = tracks[id], S = T.samples, mdia = find(T.tk.kids, 'mdia'), mdhd = find(mdia.kids, 'mdhd');
        const ts = dv.getUint32(mdhd.o + mdhd.h + (u[mdhd.o + mdhd.h] === 1 ? 20 : 12)), mediaDur = S.reduce((a, s) => a + s.dur, 0), mvDur = Math.round(mediaDur * mvTs / ts);
        movieDur = Math.max(movieDur, mvDur);
        const minf = find(mdia.kids, 'minf'), stbl = find(minf.kids, 'stbl'), stsd = find(stbl.kids, 'stsd');
        const stts = []; for (const s of S) { const L = stts.length; if (L && stts[L - 1] === s.dur) stts[L - 2]++; else stts.push(1, s.dur); }
        const kids = [raw(stsd), full('stts', [stts.length / 2, ...stts])];
        if (S.some((s) => s.cto)) { const c = []; for (const s of S) { const L = c.length; if (L && c[L - 1] === s.cto) c[L - 2]++; else c.push(1, s.cto); } const ct = full('ctts', [c.length / 2, ...c]); if (S.some((s) => s.cto < 0)) ct[8] = 1; kids.push(ct); } // 負があれば版1
        kids.push(full('stsc', [1, 1, 1, 1]), full('stsz', [0, S.length, ...S.map((s) => s.size)]));
        const stco = full('stco', [S.length, ...S.map(() => 0)]); kids.push(stco);
        if (S.some((s) => !s.sync)) { const k = []; S.forEach((s, i) => { if (s.sync) k.push(i + 1); }); kids.push(full('stss', [k.length, ...k])); }
        const nStbl = box('stbl', ...kids);
        const nMinf = box('minf', ...minf.kids.map((b) => (b === stbl ? nStbl : raw(b))));
        const nMdia = box('mdia', ...mdia.kids.map((b) => (b === minf ? nMinf : b === mdhd ? withDur(b, 16, 24, mediaDur) : raw(b))));
        const tkhd = find(T.tk.kids, 'tkhd');
        const kidsT = T.tk.kids.filter((b) => b.t !== 'edts').map((b) => (b === mdia ? nMdia : b === tkhd ? withDur(b, 20, 28, mvDur) : raw(b)));
        const trak = box('trak', ...kidsT);
        return { trak, stcoLen: stco.length, id };
      }
      const traks = ids.map(buildTrak);
      const others = moov.kids.filter((b) => b.t !== 'trak' && b.t !== 'mvex' && b.t !== 'mvhd').map(raw);
      const nMoov = box('moov', withDur(mvhd, 16, 24, movieDur), ...traks.map((x) => x.trak), ...others);
      // stco の位置を探して、コマの位置を書き込む
      const ft = raw(ftyp), total = ids.reduce((a, id) => a + tracks[id].samples.reduce((b, s) => b + s.size, 0), 0);
      const big = total + 8 > 0xffffffff, mdatHead = big ? 16 : 8; let pos = ft.length + nMoov.length + mdatHead;
      const mv = new DataView(nMoov.buffer); let scan = 0;
      for (const tr of traks) {
        const S = tracks[tr.id].samples;
        let at = -1; for (let i = scan; i < nMoov.length - 4; i++) if (nMoov[i] === 115 && nMoov[i + 1] === 116 && nMoov[i + 2] === 99 && nMoov[i + 3] === 111 && mv.getUint32(i - 4) === tr.stcoLen) { at = i; break; }
        if (at < 0) return blob; scan = at + tr.stcoLen; const first = at + 4 + 4 + 4; // 'stco' の後: 版・旗、数、位置の並び
        for (let i = 0; i < S.length; i++) { if (pos > 0xffffffff) return blob; mv.setUint32(first + i * 4, pos); pos += S[i].size; }
      }
      const head = new Uint8Array(mdatHead), hv = new DataView(head.buffer);
      if (big) { hv.setUint32(0, 1); hv.setBigUint64(8, BigInt(total + 16)); } else hv.setUint32(0, total + 8);
      head.set([109, 100, 97, 116], 4);
      const parts = [ft, nMoov, head]; for (const id of ids) for (const s of tracks[id].samples) parts.push(u.subarray(s.off, s.off + s.size));
      return new Blob(parts, { type: blob.type || 'video/mp4' });
    } catch (e) { return blob; } // 作り直せないときは、元のまま保存する
  }
  root.flattenMp4 = flattenMp4;
})(typeof self !== 'undefined' ? self : globalThis);
