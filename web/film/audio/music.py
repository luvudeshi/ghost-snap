"""Original score and sound effects for the film, synthesised with numpy (no samples, nothing to license).

python music.py <timeline.json> <out.wav>
timeline.json: {"dur": s, "drops": [[start, end, level]], "hits": [[t, kind]]}
"""
import json, sys
import numpy as np, soundfile as sf
from scipy.signal import butter, sosfilt, fftconvolve

SR = 48000
BPM = 92.0
B = 60 / BPM
rng = np.random.default_rng(4)
tl = json.load(open(sys.argv[1]))
N = int((tl['dur'] + 1) * SR)
L = {k: np.zeros((N, 2)) for k in ('pad', 'bass', 'drums', 'keys', 'fx')}

def hz(m): return 440 * 2 ** ((m - 69) / 12)
def filt(x, f, kind='low', order=2): return sosfilt(butter(order, np.clip(np.array(f) / (SR / 2), 1e-4, .99), kind, output='sos'), x, axis=0)
def put(bus, t, x, pan=0.0, g=1.0):
    i = int(t * SR)
    if i >= N or i < 0: return
    x = x[: N - i]
    if x.ndim == 1: x = np.stack([x * np.cos((pan + 1) * np.pi / 4), x * np.sin((pan + 1) * np.pi / 4)], 1) * 1.2
    L[bus][i:i + len(x)] += x * g
def env(n, a, d, curve=5.0):
    t = np.arange(n) / SR
    return np.minimum(1, t / a) * np.exp(-np.maximum(0, t - a) * curve / d)
def saw(f, n, det=0.0):
    p = np.cumsum(np.full(n, f * (1 + det)) / SR) + rng.random()
    x = np.zeros(n)
    for k in range(1, 14):
        if f * k > 9000: break
        x += np.sin(2 * np.pi * k * p) / k
    return x * .6

# ---- voices
def pad(notes, dur):
    n = int((dur + 1.6) * SR); out = np.zeros((n, 2))
    for m in notes:
        for d, p in ((-.004, -.8), (.0035, .8), (0, 0)):
            v = saw(hz(m), n, d)
            out[:, 0] += v * (1 - p) / 2; out[:, 1] += v * (1 + p) / 2
    t = np.arange(n) / SR
    e = np.minimum(1, t / .9) * np.clip((dur + 1.5 - t) / 1.5, 0, 1)
    return filt(out, 1050) * e[:, None] * .055
def pluck(m, dur=.9):
    n = int(dur * SR); t = np.arange(n) / SR
    x = np.sin(2 * np.pi * hz(m) * t + 2.2 * np.exp(-t * 9) * np.sin(2 * np.pi * 2 * hz(m) * t))
    return x * env(n, .004, .8, 4.5) * .16
def bass(m, dur):
    n = int(dur * SR); t = np.arange(n) / SR
    x = np.tanh(1.7 * np.sin(2 * np.pi * hz(m) * t)) + .25 * np.sin(4 * np.pi * hz(m) * t)
    return x * np.minimum(1, t / .01) * np.clip((dur - t) / .06, 0, 1) * np.exp(-t * .7) * .3
def kick(g=1.0):
    n = int(.42 * SR); t = np.arange(n) / SR
    return (np.sin(2 * np.pi * (46 * t + 9.5 * (1 - np.exp(-t * 28)))) * np.exp(-t * 8.5) + .25 * rng.standard_normal(n) * np.exp(-t * 400)) * .75 * g
def snare():
    n = int(.32 * SR); t = np.arange(n) / SR
    return (filt(rng.standard_normal(n), [900, 8500], 'band') * np.exp(-t * 17) * .55 + np.sin(2 * np.pi * 186 * t) * np.exp(-t * 26) * .35) * .6
def hat(o=False):
    n = int((.2 if o else .05) * SR); t = np.arange(n) / SR
    return filt(rng.standard_normal(n), 7500, 'high') * np.exp(-t * (16 if o else 85)) * .13

# ---- effects
def impact():
    n = int(3.2 * SR); t = np.arange(n) / SR
    low = np.sin(2 * np.pi * (34 * t + 13 * (1 - np.exp(-t * 9)))) * np.exp(-t * 1.7)
    nz = filt(rng.standard_normal((n, 2)), 2600) * np.exp(-t * 5)[:, None] * .5
    return (np.tanh(low * 2.0)[:, None] * .75 + nz) * .75
def whoosh(d=.75):
    n = int(d * SR); t = np.linspace(0, 1, n); x = rng.standard_normal((n, 2)); out = np.zeros_like(x)
    for i in range(10):  # band sweeps upward as it approaches
        w = np.exp(-((t * 10 - i - .5) ** 2) * .8); f = 260 * 1.42 ** i
        out += filt(x, [f, f * 2], 'band') * w[:, None]
    return out * (t ** 2.4 * (1 - t) ** .35)[:, None] * .75
def riser(d):
    n = int(d * SR); t = np.linspace(0, 1, n)
    x = filt(rng.standard_normal((n, 2)), [500, 7000], 'band') * (t ** 2.6)[:, None] * .22
    p = np.cumsum(110 * 2 ** (t * 2)) / SR
    return x + (np.sin(2 * np.pi * p) * t ** 2 * .08)[:, None]
def tick():
    n = int(.05 * SR); t = np.arange(n) / SR
    return np.sin(2 * np.pi * 1900 * t) * np.exp(-t * 130) * .28
def ping():
    n = int(1.6 * SR); t = np.arange(n) / SR
    return sum(np.sin(2 * np.pi * f * t) * np.exp(-t * d) * g for f, d, g in ((880, 3.2, .16), (1318.5, 4, .11), (1760, 5.5, .06)))
def freeze():
    n = int(1.5 * SR); t = np.arange(n) / SR  # tape stop
    return np.tanh(2 * np.sin(2 * np.pi * np.cumsum(240 * np.exp(-t * 4.2)) / SR)) * np.exp(-t * 2.6) * .22
def crowd(d, peak):
    n = int(d * SR); t = np.arange(n) / SR; x = rng.standard_normal((n, 2))
    y = filt(x, [260, 1500], 'band') + .4 * filt(x[:, ::-1], [1500, 3400], 'band')
    swell = .32 + .9 * np.exp(-((t - peak) / 1.3) ** 2) + .4 * np.exp(-np.maximum(0, t - peak) / 2.2) * (t > peak)
    wob = 1 + .16 * np.interp(t, np.arange(0, d + 1, .23), rng.standard_normal(len(np.arange(0, d + 1, .23))))
    return y * (swell * wob * np.minimum(1, t / .8) * np.clip((d - t) / 2.2, 0, 1))[:, None] * .16
FX = {'impact': impact, 'whoosh': whoosh, 'tick': tick, 'ping': ping, 'freeze': freeze, 'thud': lambda: kick(1.0)}

# ---- the score: Am F C G, thinner or fuller by section
CH = [([57, 60, 64, 71], 33), ([53, 57, 60, 67], 29), ([55, 60, 64, 67], 36), ([55, 59, 62, 69], 31)]
ARP = [0, 2, 1, 3, 2, 1, 3, 2]
kicks = []
for a, b, lvl in tl['drops']:
    bar = 0; t = a
    while t < b - .05:
        d = min(4 * B, b - t); notes, root = CH[bar % 4]
        put('pad', t, pad(notes, d))
        if lvl >= 1:
            for k in range(8):
                if k * B / 2 < d: put('keys', t + k * B / 2, pluck(notes[ARP[k]] + 12), pan=.5 * (-1) ** k, g=.55 if lvl == 1 else .8)
        if lvl >= 2:
            for q, ln in ((0, 1.4), (1.5, .45), (2.5, 1.4)):
                if q * B < d: put('bass', t + q * B, bass(root, min(ln * B, d - q * B)))
            for q in (0, 1.5, 2.5) if bar % 2 == 0 else (0, 1.75, 2.5):
                if q * B < d: put('drums', t + q * B, kick()); kicks.append(t + q * B)
            for q in (1, 3):
                if q * B < d: put('drums', t + q * B, snare())
            for k in range(16 if lvl > 2 else 8):
                q = k / (4 if lvl > 2 else 2)
                if q * B < d: put('drums', t + (q + (.04 if k % 2 else 0)) * B, hat(o=(k % 8 == 7)), pan=.25, g=.55 + .45 * (k % 2 == 0))
        elif lvl == 1 or lvl == .5:
            put('bass', t, bass(root, d), g=.6)
        t += 4 * B; bar += 1
for t, kind, *arg in tl['hits']:
    if kind == 'riser': put('fx', t - arg[0], riser(arg[0]))
    elif kind == 'crowd': put('fx', t, crowd(*arg))
    elif kind == 'whoosh': put('fx', t - .62, whoosh())
    else: put('fx', t, FX[kind]())

# duck the pad and bass under each kick, add a room, master
duck = np.ones(N)
for k in kicks:
    i = int(k * SR); n = int(.3 * SR); s = 1 - .55 * np.exp(-np.linspace(0, 4, n)); j = min(N, i + n); duck[i:j] = np.minimum(duck[i:j], s[: j - i])
ir_n = int(2.0 * SR); ir = filt(rng.standard_normal((ir_n, 2)), [250, 6000], 'band') * np.exp(-np.arange(ir_n) / SR * 3.2)[:, None]; ir /= np.sqrt((ir ** 2).sum(0))
def verb(x, g): return x + g * np.stack([fftconvolve(x[:, c], ir[:, c])[:N] for c in (0, 1)], 1)
music = verb(L['pad'], .35) * duck[:, None] + L['bass'] * duck[:, None] + verb(L['drums'], .05) + verb(L['keys'], .4)
fx = verb(L['fx'], .16)
fade = np.clip((tl['dur'] - np.arange(N) / SR) / 2.2, 0, 1)[:, None]
for name, x in (('music', np.tanh(music * .8)), ('fx', np.tanh(fx * .95))):
    x = filt(x, 28, 'high') * fade
    sf.write(sys.argv[2].replace('.wav', f'.{name}.wav'), x[: int(tl['dur'] * SR)].astype('float32'), SR)
    print(name, 'peak %.2f' % np.abs(x).max(), 'rms %.3f' % np.sqrt((x ** 2).mean()))
