// CameraLink: WebRTC(PeerJS)による複数カメラ映像の取得・配信を担当するクラス。
// 親機自身のカメラ + 子機(最大3台) = 合計4台までの映像ソースを管理する。
// 「今どんなカメラが繋がっているか」が変わるたびに onCamsChanged で外部(composition root)
// に知らせるだけで、ボタンなどのDOM組み立てはこのクラスの外に任せる(疎結合)。
import { peerOptions, watchRoute, registerPeer, relayReady } from './relay.js';
import { showToast } from './toast.js';

const MAX_REMOTE_CAMS = 3; // 親機1台 + 子機最大3台 = 合計4台まで
const LOCAL_CAMERA_NUMBER = 1; // 親機自身のカメラは「カメラ1」。参加してきた子機は「カメラ2」から(ゲームのプレイヤー番号のように)
const MAX_STALE_DISCONNECTED = 2; // 切断済みでも直後はレビューできるよう少しだけ残しておく数
const JOIN_TIMEOUT_MS = 10000; // 子機が参加を試みてから、あきらめるまでの時間
const RECONNECT_INTERVAL_MS = 3000; // 子機の通信が切れたとき、繋ぎ直しを試す間隔
const RECONNECT_ATTEMPT_MS = 8000; // 繋ぎ直し1回ぶんの待ち時間
const RECONNECT_UNREACHABLE_LIMIT = 2; // 繋ぎ直しで、直接つながらない状態が何回続いたら打ち切るか
const RECONNECT_GRACE_MS = 3000; // 回線が不安定になってから、切れたと見なすまでの待ち時間

export class CameraLink {
  constructor() {
    this.peer = null;
    this.myId = '';
    this.activeSource = 'local';
    this.remoteCams = []; // { id, label, videoEl, connected, call, dataConn }
    this.onCamsChanged = null; // (sources) => void
    this.onPauseStateChanged = null; // 子機側: (isPaused) => void
    this.onConnectionLost = null; // 子機側: 参加後に通信が切れた
    this.onReconnected = null; // 子機側: 繋ぎ直せた (number) => void
    this.onReconnectGaveUp = null; // 子機側: 繋ぎ直しを打ち切った (reason) => void
    this.onCamRemoved = null; // (camId) => void: 切断済みカメラを完全に破棄した時に呼ばれる(録画バッファの解放用)

    this.isPaused = false; // 親機側: 全カメラを一時停止中かどうか
    this.ownStream = null; // 子機側: 自分がカメラから取得した映像(一時停止トグル用)

    this.localMonitorVideo = document.getElementById('localMonitorVideo');
  }

  static generateShortId() {
    return Math.floor(1000 + Math.random() * 9000).toString();
  }

  getAllSources() {
    return [
      { id: 'local', label: `カメラ${LOCAL_CAMERA_NUMBER}`, videoEl: this.localMonitorVideo, connected: true },
      ...this.remoteCams.map((c) => ({ id: c.id, label: c.label, videoEl: c.videoEl, connected: c.connected })),
    ];
  }

  getActiveVideoElement() {
    const src = this.getAllSources().find((s) => s.id === this.activeSource);
    return src ? src.videoEl : this.localMonitorVideo;
  }

  _notifyCamsChanged() {
    if (this.onCamsChanged) this.onCamsChanged(this.getAllSources());
  }

  // 親機として起動: 自分のカメラを取得し、子機からの着信も受け付ける(最大3台まで)
  async startAsMonitor(onLocalStreamReady) {
    this.myId = CameraLink.generateShortId();

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: this.monitorFacing || 'environment', width: { ideal: 640 }, height: { ideal: 480 } }, // 向きは app.js が決める(最後に使った向き。初めては自撮り)
        audio: false,
      });
      this.localMonitorVideo.srcObject = stream;
      this.localMonitorVideo.onloadedmetadata = () => {
        this.localMonitorVideo.play();
        onLocalStreamReady(this.localMonitorVideo);
        this._notifyCamsChanged();
      };
    } catch (err) {
      console.error(err);
      if (this.onLocalCameraError) this.onLocalCameraError(err); // 案内を出す(js/camera-guide.js)
    }

    this.peer = new Peer('kendo-var-room-' + this.myId, peerOptions());
    registerPeer(this.peer); // 中継: 合言葉があとから届いても使う
    this.peer.on('call', (call) => this._handleIncomingCall(call));
  }

  _handleIncomingCall(call) {
    const camId = 'remote-' + call.peer;
    const existing = this.remoteCams.find((c) => c.id === camId);
    // 満員判定は「現在接続中」の子機だけで数える。切断済みの子機はスロットを
    // 塞いだままにしない(でないと切れたはずの子機のせいで新しい子機が入れなくなる)。
    // すでに繋がっている同じ子機が繋ぎ直してきた場合は、台数を増やさないので満員でも受け入れる。
    const connectedCount = this.remoteCams.filter((c) => c.connected).length;
    const isRejoinOfConnected = existing && existing.connected;
    if (!isRejoinOfConnected && connectedCount >= MAX_REMOTE_CAMS) {
      // 満員。繋いできた子機にその旨を伝えてから切る。
      const rejectConn = this.peer.connect(call.peer);
      rejectConn.on('open', () => rejectConn.send('FULL'));
      rejectConn.on('error', (e) => console.error(e));
      call.close();
      return;
    }

    // 通信が切れた子機が同じ端末のまま繋ぎ直してきた場合は、新しい子機として数えず元の枠に戻す
    // (名前・録画の続きを引き継ぐ。でないと、再接続のたびに子機が増えてしまう)
    if (existing) {
      const wasConnected = existing.connected;
      const oldCall = existing.call;
      existing.connected = true;
      this._attachCall(existing, call);
      if (oldCall && oldCall !== call) {
        try { oldCall.close(); } catch (err) { console.error(err); }
      }
      if (!wasConnected) showToast(`${existing.label}をつなぎ直しました`);
      this._notifyCamsChanged();
      return;
    }

    this._pruneStaleDisconnected();
    const number = this._freeCameraNumber();
    const videoEl = document.createElement('video');
    videoEl.autoplay = true;
    videoEl.playsInline = true;
    videoEl.muted = true;
    videoEl.style.display = 'none';
    document.body.appendChild(videoEl);

    const camEntry = { id: camId, label: `カメラ${number}`, number, videoEl, connected: true, call: null, dataConn: null };
    this.remoteCams.push(camEntry);
    this._attachCall(camEntry, call);
  }

  // 新しく参加してきたカメラの番号。使われていない中でいちばん小さい番号にする
  // (切断済みで残っているカメラの番号とも重ならないようにして、同じ名前が2つ並ばないようにする)
  _freeCameraNumber() {
    const used = new Set(this.remoteCams.map((c) => c.number));
    let n = LOCAL_CAMERA_NUMBER + 1;
    while (used.has(n)) n++;
    return n;
  }

  // 子機1台ぶんの着信(映像)と、合図用の回線を、camEntryに結びつける。
  // 新しく繋いできたときも、繋ぎ直してきたときも同じ手順で使う。
  _attachCall(camEntry, call) {
    camEntry.call = call;
    call.answer();

    // 映像(call)とは別に、一時停止/再開などの合図を送るための専用回線を張っておく
    if (camEntry.dataConn) {
      try { camEntry.dataConn.close(); } catch (err) { console.error(err); }
    }
    const dataConn = this.peer.connect(call.peer);
    camEntry.dataConn = dataConn;
    dataConn.on('error', (e) => console.error(e));
    dataConn.on('open', () => {
      // 子機側が「参加できた」と分かるよう、まず受け入れたことと、カメラの番号(カメラ2なら2)を返す
      dataConn.send({ type: 'JOINED', number: camEntry.number });
      if (this.isPaused) dataConn.send('PAUSE'); // 一時停止中に繋いできた子機にも合わせる
    });

    const markDisconnected = () => {
      // 繋ぎ直しで置き換わった古い回線の終了には反応しない
      if (camEntry.call !== call || !camEntry.connected) return;
      camEntry.connected = false;
      if (this.activeSource === camEntry.id) {
        // ライブ表示中に切断された場合、固まった最後のコマを映し続けないよう親機に戻す
        this.activeSource = 'local';
        showToast(`${camEntry.label} ✕ カメラ${LOCAL_CAMERA_NUMBER}に戻しました`);
      }
      this._notifyCamsChanged();
    };
    call.on('close', markDisconnected);

    call.on('stream', (remoteStream) => {
      camEntry.videoEl.srcObject = remoteStream;
      camEntry.videoEl.onloadedmetadata = () => {
        camEntry.videoEl.play();
        this._notifyCamsChanged();
      };
      remoteStream.getVideoTracks().forEach((track) => {
        track.addEventListener('ended', markDisconnected);
      });
      // ブラウザによってはcall.on('close')が発火しないことがあるための保険
      const pc = call.peerConnection;
      watchRoute(pc, { isSender: false }); // 中継(?relay=0 のときは動かない)
      if (pc) {
        pc.addEventListener('iceconnectionstatechange', () => {
          if (['disconnected', 'failed', 'closed'].includes(pc.iceConnectionState)) {
            markDisconnected();
          }
        });
      }
    });
  }

  // 切断済みの子機が溜まりすぎないように、古いものから片付ける。
  // (直近に切れた分は少しだけ残して、VARで見返せる余地を残す)
  _pruneStaleDisconnected() {
    const disconnected = this.remoteCams.filter((c) => !c.connected);
    const excess = disconnected.length - MAX_STALE_DISCONNECTED;
    if (excess <= 0) return;
    disconnected.slice(0, excess).forEach((c) => this._removeCam(c));
  }

  // 切断済みの子機を完全に破棄する(DOM要素・回線・録画バッファをすべて解放)
  _removeCam(camEntry) {
    this.remoteCams = this.remoteCams.filter((c) => c !== camEntry);
    if (camEntry.videoEl && camEntry.videoEl.parentNode) {
      camEntry.videoEl.parentNode.removeChild(camEntry.videoEl);
    }
    if (camEntry.dataConn) {
      try { camEntry.dataConn.close(); } catch (err) { console.error(err); }
    }
    if (this.onCamRemoved) this.onCamRemoved(camEntry.id);
    this._notifyCamsChanged();
  }

  // ---- 子機側 ----
  // 子機として起動: 映像を送るだけの軽量ピア
  startAsCamera() {
    this.peer = new Peer(undefined, peerOptions());
    registerPeer(this.peer); // 中継: 合言葉があとから届いても使う
    // 中継の試作のときは、合言葉を取り終えてから呼びかける(QRで開いた直後は、まだ届いていないことがある。2026-11-06)
    this._peerReady = Promise.all([new Promise((resolve) => this.peer.on('open', resolve)), relayReady()]);
    this.peer.on('connection', (conn) => {
      conn.on('data', (data) => this._onMonitorMessage(data));
    });
    this.peer.on('error', (err) => this._onCameraPeerError(err));
    this.peer.on('disconnected', () => {
      // 通信サーバーとの接続が切れただけなら、つなぎ直せる
      try { this.peer.reconnect(); } catch (err) { console.error(err); }
    });
  }

  // 親機からの合図を受ける
  _onMonitorMessage(data) {
    if (data === 'FULL') {
      if (this._pendingJoin) this._pendingJoin.finish({ ok: false, reason: 'full' });
    } else if (data && data.type === 'JOINED') {
      if (this._pendingJoin) this._pendingJoin.finish({ ok: true, number: data.number });
    } else if (data === 'PAUSE' || data === 'RESUME') {
      const enabled = data === 'RESUME';
      if (this.ownStream) {
        this.ownStream.getVideoTracks().forEach((t) => { t.enabled = enabled; });
      }
      if (this.onPauseStateChanged) this.onPauseStateChanged(!enabled);
    }
  }

  _onCameraPeerError(err) {
    console.error(err);
    if (!this._pendingJoin) return;
    if (err && err.type === 'peer-unavailable') {
      this._pendingJoin.finish({ ok: false, reason: 'not-found' });
    } else if (err && ['network', 'server-error', 'socket-error', 'socket-closed'].includes(err.type)) {
      this._pendingJoin.finish({ ok: false, reason: 'network' });
    }
  }

  // 子機のカメラの取り込みの頼み。いつも640×480(横長)で頼むと、スマホを縦に置いても横向きの映像になっていた(2026-11-26 利用者の報告)。
  // 今の画面の向きに合わせて、縦なら480×640(3:4)で頼む
  _ownConstraints() {
    const port = window.innerHeight > window.innerWidth;
    const w = port ? 480 : 640; const h = port ? 640 : 480;
    return { width: { ideal: w }, height: { ideal: h }, aspectRatio: { ideal: w / h } };
  }
  // 取り込みの形が画面の向きと合っているか確かめ、合わなければ頼み直す。
  // 端末によって、縦長(480×640)で頼むと縦で返るもの・横長(640×480)で頼むと縦で返るものがあるので、合うまで両方の形を順に試す(最大4回。
  // 2026-11-26 Pixelで、縦に持っているのにカメラ2の映像が横向きだった)
  async _fixOwnShape() {
    const tr = this.ownStream && this.ownStream.getVideoTracks().find((x) => x.readyState === 'live');
    if (!tr) return;
    const wantPort = window.innerHeight > window.innerWidth;
    const s = tr.getSettings();
    if (!s.width || !s.height || (s.height > s.width) === wantPort) { this._shapeTry = 0; return; }
    const n = (this._shapeTry = (this._shapeTry || 0) + 1);
    if (n > 4) return;
    const a = this._ownConstraints(); const long = 640; const short = 480;
    const flipped = { width: { ideal: wantPort ? long : short }, height: { ideal: wantPort ? short : long }, aspectRatio: { ideal: wantPort ? long / short : short / long } };
    try { await tr.applyConstraints(n % 2 === 1 ? a : flipped); } catch (err) { /* 端末が替えられなければ、今のまま */ }
  }
  // 向きが変わったとき・取り込み始めのあいだ、形を確かめる(流れは作り直さないので、親機への送りは途切れない)
  _watchOwnOrientation() {
    if (this._ownOrientWatch) return; this._ownOrientWatch = true;
    let t = null;
    window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { this._shapeTry = 0; this._fixOwnShape(); }, 500); });
    setInterval(() => this._fixOwnShape(), 1500); // 向きの通知が来ない端末でも、映像の向きがずれていれば直す
  }

  // 自分のカメラの映像を用意する(つなぎ直しのたびに許可を求めないよう、取れていれば使い回す)
  async _ensureOwnStream() {
    if (this.ownStream && this.ownStream.getVideoTracks().some((t) => t.readyState === 'live')) return true;
    try {
      this.ownStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', ...this._ownConstraints() },
        audio: false,
      });
      this._watchOwnOrientation();
      return true;
    } catch (err) {
      console.error(err);
      return false;
    }
  }

  // 通信サーバーとの接続が切れていたら、つなぎ直す(Wi-Fiを切り替えたあとに番号を入れ直したときなど)。
  // 作り直した場合は、新しいピアで「開いた」を待つ
  _ensurePeerOpen() {
    if (!this.peer || this.peer.destroyed) {
      this.startAsCamera();
    } else if (this.peer.disconnected) {
      this._peerReady = new Promise((resolve) => this.peer.on('open', () => resolve()));
      try { this.peer.reconnect(); } catch (err) { console.error(err); }
    }
  }

  // 親機に映像を送り始め、「参加できた」の合図が返るまで待つ。
  // 結果: { ok: true, number } か
  //   { ok: false, reason: 'camera' | 'not-found' | 'full' | 'unreachable' | 'closed' | 'timeout' | 'network' }
  // unreachable: 番号の照会は通ったのに、映像の経路(WebRTCのICE)を作れなかった。
  //   同じネットワークにいない、または会場のWi-Fiが端末どうしの通信を遮断しているときに起きる。
  _callMonitor(timeoutMs) {
    this._ensurePeerOpen();
    return new Promise((resolve) => {
      let settled = false;
      let call = null;
      let closeTimer = null;
      // 経路づくりの進み具合。「探し始めたが、一度もつながらなかった」なら、直接つながらない場合と見なす
      const ice = { checking: false, connected: false };
      const unreachable = () => ice.checking && !ice.connected;
      const timer = setTimeout(() => {
        if (!this._peerIsOpen) finish({ ok: false, reason: 'network' });
        else finish({ ok: false, reason: unreachable() ? 'unreachable' : 'timeout' });
      }, timeoutMs);
      const finish = (result) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        clearTimeout(closeTimer);
        this._pendingJoin = null;
        if (result.ok) {
          this._watchCall(call);
        } else if (call) {
          try { call.close(); } catch (err) { console.error(err); }
        }
        resolve(result);
      };
      this._pendingJoin = { finish };
      this._peerReady.then(() => {
        this._peerIsOpen = true;
        if (settled) return;
        call = this.peer.call('kendo-var-room-' + this.targetId, this.ownStream);
        if (!call) {
          // 通信サーバーとの接続が切れていて、呼びかけられなかった
          finish({ ok: false, reason: 'network' });
          return;
        }
        this.cameraCall = call;
        const pc = call.peerConnection;
        if (pc) {
          pc.addEventListener('iceconnectionstatechange', () => {
            const state = pc.iceConnectionState;
            if (state === 'checking') ice.checking = true;
            if (state === 'connected' || state === 'completed') ice.connected = true;
          });
        }
        // 参加できる前に回線が閉じられたとき。理由を伝える合図(FULL)が少し遅れて届くことがあるので、少しだけ待つ。
        // 経路づくりが失敗して閉じられた場合(PeerJSはICEが失敗すると回線を閉じる)は、直接つながらなかったと見なす
        call.on('close', () => {
          if (!settled) {
            closeTimer = setTimeout(() => finish({ ok: false, reason: unreachable() ? 'unreachable' : 'closed' }), 1200);
          }
        });
      });
    });
  }

  // 参加できたあとの回線を見張り、切れたら onConnectionLost で知らせて自動で繋ぎ直す
  _watchCall(call) {
    if (!call) return;
    let lost = false;
    let softTimer = null;
    const markLost = () => {
      if (lost || this.cameraCall !== call) return;
      lost = true;
      clearTimeout(softTimer);
      this._startReconnecting();
    };
    call.on('close', markLost);
    const pc = call.peerConnection;
    watchRoute(pc, { isSender: true }); // 中継(?relay=0 のときは動かない)
    if (pc) {
      pc.addEventListener('iceconnectionstatechange', () => {
        const state = pc.iceConnectionState;
        if (state === 'failed' || state === 'closed') {
          markLost();
        } else if (state === 'disconnected') {
          // 一瞬の途切れで戻ることがあるので、少し待っても戻らなければ切れたと見なす
          clearTimeout(softTimer);
          softTimer = setTimeout(markLost, RECONNECT_GRACE_MS);
        } else {
          clearTimeout(softTimer);
        }
      });
    }
  }

  // 参加を試みる。番号が4桁そろったら呼ぶ(自動でつなぐ)
  async connectToMonitor(targetId) {
    this.targetId = targetId;
    this._userLeft = false;
    if (!(await this._ensureOwnStream())) return { ok: false, reason: 'camera' };
    const result = await this._callMonitor(JOIN_TIMEOUT_MS);
    if (result.ok) {
      this.ownStream.getVideoTracks().forEach((t) => { t.enabled = true; });
      if (this.onPauseStateChanged) this.onPauseStateChanged(false);
    }
    return result;
  }

  // 切れたあと、親機が見つかるまで一定間隔で繋ぎ直しを試す(「接続を切る」を押すまで続ける)。
  // ただし、直接つながらない状態(unreachable)が続くときは、ネットワークを変えない限りつながらないので打ち切る。
  // 一瞬の電波の乱れで早まって諦めないよう、2回続けて直接つながらなかったときだけ止める
  async _startReconnecting() {
    if (this._reconnecting || this._userLeft) return;
    this._reconnecting = true;
    if (this.onConnectionLost) this.onConnectionLost();
    let unreachableCount = 0;
    while (!this._userLeft) {
      await new Promise((r) => setTimeout(r, RECONNECT_INTERVAL_MS));
      if (this._userLeft) break;
      try { if (this.cameraCall) this.cameraCall.close(); } catch (err) { /* すでに閉じている */ }
      const result = await this._callMonitor(RECONNECT_ATTEMPT_MS);
      if (result.ok) {
        this._reconnecting = false;
        this.ownStream.getVideoTracks().forEach((t) => { t.enabled = true; });
        if (this.onReconnected) this.onReconnected(result.number);
        return;
      }
      unreachableCount = result.reason === 'unreachable' ? unreachableCount + 1 : 0;
      if (unreachableCount >= RECONNECT_UNREACHABLE_LIMIT) {
        this._reconnecting = false;
        if (this.onReconnectGaveUp) this.onReconnectGaveUp('unreachable');
        return;
      }
    }
    this._reconnecting = false;
  }

  // 自分から参加をやめる(カメラも止める)
  disconnectFromMonitor() {
    this._userLeft = true;
    this._reconnecting = false;
    if (this._pendingJoin) this._pendingJoin.finish({ ok: false, reason: 'cancelled' });
    const call = this.cameraCall;
    this.cameraCall = null;
    try { if (call) call.close(); } catch (err) { console.error(err); }
    if (this.ownStream) {
      this.ownStream.getTracks().forEach((t) => t.stop());
      this.ownStream = null;
    }
  }

  // 親機自身のカメラ + 全ての子機のカメラを、まとめて一時停止/再開する。
  // (子機のカメラハードウェア自体は止めず、映像を黒画面にすることで
  //  通信量・エンコード負荷を下げる。休憩中などに使う想定)
  togglePauseAll() {
    this.isPaused = !this.isPaused;
    this._setLocalTrackEnabled(!this.isPaused);
    const message = this.isPaused ? 'PAUSE' : 'RESUME';
    this.remoteCams.forEach((c) => {
      if (c.connected && c.dataConn && c.dataConn.open) {
        c.dataConn.send(message);
      }
    });
    return this.isPaused;
  }

  // 親機のカメラの向きを替える(背面 'environment' / 前面 'user')。映像の枠(<video>)はそのままで、中の流れだけ替える。
  // 同時に2つのカメラを開けない端末があるので、先に今の流れを止める。替えられなければ、元の向きに戻す。
  // 戻り値: 実際に使っている向き。どちらも開けなかったときは null
  // 重ねて呼ばれたら、1つずつ順番に行う(カメラの再開と切り替えが重なると、使わないカメラが開いたまま残る。2026-12-23)
  switchLocalCamera(facing, size) {
    const run = (this.localSwitching || Promise.resolve()).then(() => this._switchLocalCamera(facing, size));
    this.localSwitching = run.catch(() => {});
    return run;
  }

  async _switchLocalCamera(facing, size) {
    const [w, h] = size || [640, 480];
    const old = this.localMonitorVideo.srcObject;
    if (old) old.getTracks().forEach((t) => t.stop());
    const open = (f) => navigator.mediaDevices.getUserMedia({
      video: { facingMode: f, width: { ideal: w }, height: { ideal: h } },
      audio: false,
    });
    let used = facing;
    let stream = null;
    try { stream = await open(facing); } catch (err) {
      used = facing === 'user' ? 'environment' : 'user';
      try { stream = await open(used); } catch (err2) { console.error(err2); return null; }
    }
    this.localMonitorVideo.srcObject = stream;
    this._setLocalTrackEnabled(!this.isPaused); // 一時停止中に替えても、止まったまま
    const played = this.localMonitorVideo.play().catch(() => {}); // 自動再生が許されないときは、そのまま
    await Promise.race([played, new Promise((r) => setTimeout(r, 2000))]); // 画面を離れている間は、返事が来ないことがある
    this._notifyCamsChanged();
    return used;
  }

  _setLocalTrackEnabled(enabled) {
    const stream = this.localMonitorVideo.srcObject;
    if (stream) stream.getVideoTracks().forEach((t) => { t.enabled = enabled; });
  }

  // ライブ表示するカメラを切り替える。切断済みのカメラへはライブ切り替えできない。
  switchSource(id) {
    const src = this.getAllSources().find((s) => s.id === id);
    if (!src) return false;
    if (!src.connected) {
      // つながっていないカメラは、ボタンの✕で分かる。文字の知らせは出さない
      return false;
    }
    this.activeSource = id;
    return true;
  }
}
