// account.js: 素振ログのアカウント(試験中。yuta 2026-12-24「測るのは誰でも、記録を残すときに登録」)。
// 今は lab/account-test.html だけが使う。本番の画面・記録の画面からは読み込まない。
// - 登録・ログイン: Google、または確認メールのリンク(パスワードなし)
// - 預けるもの: 日ごとのまとめ(日付・道具・本数・速さの合計と最高)と、手で入れた本数。1本ごとの記録・映像は送らない
// - 置き場所: users/{uid}/days/{日付}_{端末の印}。端末ごとに分けて置き、見るときに足す(2台で同じ日に振っても、上書きしない)
import { LOG_KEY, DAYS_KEY, HAND_KEY, HAND_TOOL, summarize, mergeDays } from './kensoku-log.js?v=20270101d';
import { FIREBASE_CONFIG } from './account-config.js';

const SDK = 'https://www.gstatic.com/firebasejs/13.5.1/';
const DEV_KEY = 'mitori.account.dev'; // この端末の印(でたらめな文字)
const OWNER_KEY = 'mitori.account.owner'; // この端末の記録を預けたアカウント
const MAIL_KEY = 'mitori.account.mail'; // 確認メールを送ったアドレス(リンクで戻るまで)
const GUARD_KEY = 'mitori.account.guardian'; // 保護者の同意(登録が終わるまで)

const get = (k) => { try { return localStorage.getItem(k); } catch (err) { return null; } };
const put = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (err) { /* 覚えられない端末は、その場だけ */ } };
const readJson = (k, d) => { try { return JSON.parse(get(k)) || d; } catch (err) { return d; } };
// 手元での試験: localhost で ?emu=1 のときだけ、試験用の Firebase につなぐ
const EMU = ['localhost', '127.0.0.1'].includes(location.hostname) && new URLSearchParams(location.search).has('emu');
const CONFIG = EMU ? { apiKey: 'demo', projectId: 'demo-mitori', authDomain: 'demo-mitori.firebaseapp.com' } : FIREBASE_CONFIG;

function deviceId() {
  let id = get(DEV_KEY);
  if (!/^[a-z0-9]{8,16}$/.test(id || '')) {
    id = [...crypto.getRandomValues(new Uint8Array(12))].map((b) => (b % 36).toString(36)).join('');
    put(DEV_KEY, id);
  }
  return id;
}

// この端末の記録 → 日ごとの { d, rows, hand }
export function localDays() {
  const days = mergeDays(readJson(DAYS_KEY, {}), summarize(readJson(LOG_KEY, [])));
  const out = {};
  const at = (d) => out[d] || (out[d] = { d, rows: [], hand: [] });
  for (const s of Object.values(days)) if (!s.hand) at(s.d).rows.push({ tool: s.tool, old: !!s.old, cnt: !!s.cnt, ...(s.how ? { how: s.how } : {}), n: s.n, sum: s.sum, best: s.best });
  for (const h of readJson(HAND_KEY, [])) if (h && h.d && Number.isFinite(h.n)) at(h.d).hand.push({ id: String(h.id), n: h.n, fix: !!h.fix });
  return out;
}

// 預けた記録(端末ごと) → 記録の画面と同じ形の、日ごとのまとめ
export function joinDays(docs) {
  const out = {}; const seen = new Set();
  for (const doc of docs) {
    for (const r of doc.rows) {
      const same = `${doc.d}|${r.tool}|${r.old}|${r.cnt}|${r.n}|${r.sum}|${r.how || ''}`; // バックアップで写した同じ記録は、2回足さない
      if (seen.has(same)) continue; seen.add(same);
      const k = `${doc.d}|${r.tool}${r.old ? '|old' : ''}${r.cnt ? '|cnt' : ''}${r.how ? `|${r.how}` : ''}`;
      const s = out[k] || (out[k] = { d: doc.d, tool: r.tool, old: r.old, ...(r.cnt ? { cnt: true } : {}), ...(r.how ? { how: r.how } : {}), n: 0, sum: 0, best: 0 });
      s.n += r.n; s.sum = +(s.sum + r.sum).toFixed(2); s.best = Math.max(s.best, r.best);
    }
    for (const h of doc.hand) {
      if (seen.has(`h|${h.id}`)) continue; seen.add(`h|${h.id}`);
      const k = `${doc.d}|${HAND_TOOL}|hand`;
      const s = out[k] || (out[k] = { d: doc.d, tool: HAND_TOOL, hand: true, old: false, n: 0, sum: 0, best: 0 });
      s.n += h.n;
    }
  }
  return out;
}

// onUser(user | null): ログインの状態が変わったとき。まだ設定がなければ null を返す
export async function openAccount(onUser) {
  if (!CONFIG) return null;
  const [appM, A, F] = await Promise.all(['app', 'auth', 'firestore'].map((m) => import(`${SDK}firebase-${m}.js`)));
  const app = appM.initializeApp(CONFIG); const auth = A.getAuth(app); const db = F.getFirestore(app);
  if (EMU) { A.connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); F.connectFirestoreEmulator(db, '127.0.0.1', 8080); }
  auth.languageCode = 'ja';
  const daysOf = (uid) => F.collection(db, 'users', uid, 'days');
  A.onAuthStateChanged(auth, onUser);

  // 登録の印。保護者の同意があったかだけを残す
  async function join(user) {
    const ref = F.doc(db, 'users', user.uid);
    if (!(await F.getDoc(ref)).exists()) await F.setDoc(ref, { guardian: get(GUARD_KEY) === '1', at: F.serverTimestamp() });
    put(GUARD_KEY, null);
  }
  const google = () => { const p = new A.GoogleAuthProvider(); p.setCustomParameters({ prompt: 'select_account' }); return p; };

  return {
    // guardian: 保護者の方が同意して登録したか。押した操作の中で呼ぶ(別の窓が開く)
    async withGoogle(guardian = false) {
      put(GUARD_KEY, guardian ? '1' : null);
      const r = await A.signInWithPopup(auth, google()); await join(r.user); return r.user;
    },
    async sendMail(mail, guardian = false) {
      await A.sendSignInLinkToEmail(auth, mail, { url: location.origin + location.pathname + (EMU ? '?emu=1' : ''), handleCodeInApp: true });
      put(MAIL_KEY, mail); put(GUARD_KEY, guardian ? '1' : null);
    },
    // メールのリンクで開いたページか
    fromMail: () => A.isSignInWithEmailLink(auth, location.href),
    mailSaved: () => get(MAIL_KEY),
    async finishMail(mail) {
      const r = await A.signInWithEmailLink(auth, mail, location.href);
      put(MAIL_KEY, null); history.replaceState(null, '', location.pathname + (EMU ? '?emu=1' : ''));
      await join(r.user); return r.user;
    },
    // この端末の記録を預けて、全部の端末の記録を読む。other: この端末の記録が、別のアカウントのもの(混ぜない)
    async sync() {
      const user = auth.currentUser; const dev = deviceId();
      const saved = {}; (await F.getDocs(daysOf(user.uid))).forEach((s) => { saved[s.id] = s.data(); });
      const mine = localDays(); const owner = get(OWNER_KEY);
      const other = !!owner && owner !== user.uid && Object.keys(mine).length > 0;
      let sent = 0;
      if (!other) {
        const todo = Object.values(mine).map((x) => ({ d: x.d, dev, rows: x.rows.slice(0, 40), hand: x.hand.slice(-100) }))
          .filter((x) => { const o = saved[`${x.d}_${dev}`]; return !o || JSON.stringify([o.rows.map(rowKey), o.hand.map(handKey)]) !== JSON.stringify([x.rows.map(rowKey), x.hand.map(handKey)]); });
        for (let i = 0; i < todo.length; i += 400) { // まとめて書けるのは1回500件まで
          const w = F.writeBatch(db);
          for (const x of todo.slice(i, i + 400)) { const id = `${x.d}_${dev}`; w.set(F.doc(daysOf(user.uid), id), x); saved[id] = x; }
          await w.commit();
        }
        sent = todo.length; if (Object.keys(mine).length) put(OWNER_KEY, user.uid);
      }
      return { days: joinDays(Object.values(saved)), sent, other };
    },
    signOut: () => A.signOut(auth),
    // 預けた記録とアカウントを消す。この端末の記録は残る
    async remove() {
      const user = auth.currentUser;
      // 記録だけ消えてアカウントが残らないように、本人の確かめ直しを先に行う(ログインから時間がたつと、消せないため)
      const last = Date.parse(user.metadata.lastSignInTime || 0);
      if (Date.now() - last > 4 * 60000) {
        if (user.providerData.some((p) => p.providerId === 'google.com')) await A.reauthenticateWithPopup(user, google());
        else { const e = new Error('ログインし直してください'); e.code = 'mitori/login-again'; throw e; }
      }
      const list = []; (await F.getDocs(daysOf(user.uid))).forEach((s) => list.push(s.ref));
      list.push(F.doc(db, 'users', user.uid));
      for (let i = 0; i < list.length; i += 400) { const w = F.writeBatch(db); list.slice(i, i + 400).forEach((r) => w.delete(r)); await w.commit(); }
      await A.deleteUser(user);
      if (get(OWNER_KEY) === user.uid) put(OWNER_KEY, null);
    },
  };
}
const rowKey = (r) => [r.tool, r.old, r.cnt, r.n, r.sum, r.best, r.how || ''];
const handKey = (h) => [h.id, h.n, h.fix];
