# SwordNet v1 をブレたコマで学習し直す(元のモデルの答えを先生にして、自信のあるコマは今のまま保つ)
import torch, numpy as np, math, random, sys, torch.nn.functional as F
torch.set_num_threads(4); torch.manual_seed(0); random.seed(0); np.random.seed(0)
VIDS = sys.argv[1].split(','); EP = int(sys.argv[2]); LR = float(sys.argv[3]); OUT = sys.argv[4]
imgs, meta = [], []
for n in VIDS:
    d = np.load(f'data/{n}.npz'); m = d['meta']; keep = m[:, 4] < 2  # 2=つなぎで作った答え(使わない)
    tmax = m[:, 5].max(); imgs.append(d['img'][keep]); mm = m[keep].copy(); mm[:, 5] = mm[:, 5] > 0.8 * tmax; meta.append(mm)  # 最後の2割は確かめ用
for n in VIDS:  # ありえない答えのコマ(剣先は自信なしを学ぶ)。3回ずつ入れる
    try: d = np.load(f'data/neg-{n}.npz')
    except FileNotFoundError: continue
    mm = d['meta'].copy(); mm[:, 5] = 0
    for _ in range(3): imgs.append(d['img']); meta.append(mm)
I = torch.from_numpy(np.concatenate(imgs)).permute(0, 3, 1, 2).float(); M = torch.from_numpy(np.concatenate(meta))
tr = torch.where(M[:, 5] == 0)[0]; va = torch.where(M[:, 5] == 1)[0]
print('train', len(tr), 'neg', int((M[tr, 4] == 3).sum()), 'blur', int((M[tr, 4] == 1).sum()), 'val', len(va), 'blur', int((M[va, 4] == 1).sum()))
teacher = torch.load('base.pt', weights_only=False).eval(); net = torch.load('base.pt', weights_only=False).train()
for p in teacher.parameters(): p.requires_grad = False
def warp(x, pts, train):  # 240の画像 → 192(ページと同じ範囲)を、ずらし・拡大・回転・左右反転して取り出す
    B = x.shape[0]
    if train:
        s = torch.empty(B).uniform_(0.88, 1.12); r = torch.empty(B).uniform_(-0.26, 0.26); tx = torch.empty(B).uniform_(-0.06, 0.06); ty = torch.empty(B).uniform_(-0.06, 0.06); fl = (torch.rand(B) < 0.5).float() * 2 - 1
    else: s = torch.ones(B); r = torch.zeros(B); tx = torch.zeros(B); ty = torch.zeros(B); fl = torch.ones(B)
    k = 0.8 * s  # 出力の[-1,1]が入力の±0.8(=192/240)
    A = torch.zeros(B, 2, 3); A[:, 0, 0] = k * torch.cos(r) * fl; A[:, 0, 1] = -k * torch.sin(r); A[:, 1, 0] = k * torch.sin(r) * fl; A[:, 1, 1] = k * torch.cos(r); A[:, 0, 2] = tx; A[:, 1, 2] = ty
    g = F.affine_grid(A, (B, 3, 192, 192), align_corners=False); y = F.grid_sample(x - 119, g, align_corners=False) + 119
    # 点: 出力座標 u → 入力 = A·u なので 入力→出力は逆行列
    P = pts.view(B, 2, 2) / 120 - 1  # 240画素 → [-1,1]
    Ai = torch.linalg.inv(torch.cat([A, torch.tensor([0, 0, 1.]).expand(B, 1, 3)], 1))
    Ph = torch.cat([P, torch.ones(B, 2, 1)], 2) @ Ai.transpose(1, 2); Q = (Ph[..., :2] + 1) * 96  # 192画素
    if train:
        y = (y - 119) * torch.empty(B, 1, 1, 1).uniform_(0.8, 1.2) + 119 + torch.empty(B, 1, 1, 1).uniform_(-20, 20)
        for b in range(B):  # 3割にぶれを足す
            if random.random() < 0.3:
                L = random.randint(3, 9); a = random.uniform(0, math.pi); ker = torch.zeros(1, 1, 9, 9)
                for t in np.linspace(-1, 1, L * 2): ker[0, 0, int(round(4 + t * (L - 1) / 2 * math.sin(a))), int(round(4 + t * (L - 1) / 2 * math.cos(a)))] = 1
                ker /= ker.sum(); y[b] = F.conv2d(F.pad(y[b:b + 1], (4, 4, 4, 4), mode='replicate').transpose(0, 1), ker).transpose(0, 1)[0]
    return y.clamp(0, 255), Q
yy, xx = torch.meshgrid(torch.arange(48.), torch.arange(48.), indexing='ij')
def gauss(Q):  # 192画素の点 → 48の地図
    c = Q / 4; return torch.exp(-((xx - c[..., 0, None, None]) ** 2 + (yy - c[..., 1, None, None]) ** 2) / (2 * 1.5 ** 2))
def softarg(h):
    B = h.shape[0]; w = torch.softmax((h.view(B, 2, -1)) * 8, -1).view(B, 2, 48, 48); return torch.stack([(w * xx).sum((2, 3)), (w * yy).sum((2, 3))], -1) * 4
def run(x): return net(x.permute(0, 2, 3, 1).contiguous())
opt = torch.optim.AdamW(net.parameters(), lr=LR, weight_decay=1e-4)
steps = EP * math.ceil(len(tr) / 32); sch = torch.optim.lr_scheduler.OneCycleLR(opt, LR, total_steps=steps, pct_start=0.15)
def evaluate(model_fn):
    out = {}
    with torch.no_grad():
        for kind in (0, 1):
            idx = va[M[va, 4] == kind]
            if not len(idx): continue
            x, Q = warp(I[idx], M[idx, :4], False); h = model_fn(x); c = torch.sigmoid(h.amax((2, 3))); p = softarg(h)
            ag = lambda P: torch.atan2(P[:, 1, 1] - P[:, 0, 1], P[:, 1, 0] - P[:, 0, 0])
            e = (ag(p) - ag(Q) + math.pi) % (2 * math.pi) - math.pi
            out[kind] = dict(conf=round(c.min(1).values.mean().item(), 3), used=round(((c > 0.3).all(1)).float().mean().item(), 3), angErr=round(e.abs().rad2deg().median().item(), 1), bad=round((e.abs() > math.radians(20)).float().mean().item(), 3))
    return out
print('before', evaluate(lambda x: teacher(x.permute(0, 2, 3, 1).contiguous())))
for ep in range(EP):
    perm = tr[torch.randperm(len(tr))]; tot = 0
    for i in range(0, len(perm), 32):
        b = perm[i:i + 32]; x, Q = warp(I[b], M[b, :4], True); kind = M[b, 4]
        with torch.no_grad(): th = torch.sigmoid(teacher(x.permute(0, 2, 3, 1).contiguous()))
        tgt = torch.where((kind == 1)[:, None, None, None], gauss(Q), th)
        ng = kind == 3
        if ng.any(): tgt[ng, 1] = 0
        h = run(x); loss = F.binary_cross_entropy_with_logits(h, tgt, pos_weight=torch.tensor(1.0))
        bl = kind == 1
        if bl.any(): loss = loss + 0.02 * (softarg(h[bl]) - Q[bl]).abs().mean()
        opt.zero_grad(); loss.backward(); opt.step(); sch.step(); tot += loss.item() * len(b)
    net.eval(); print(ep, round(tot / len(tr), 4), evaluate(run), flush=True); net.train()
net.eval(); torch.save(net, OUT)
