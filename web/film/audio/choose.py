"""Picks one take per line: every word right, a relaxed pace, lively pitch, no odd
pauses or noises, and a voice that matches the other lines.
python choose.py <takes dir> <words.json> <choice.json> [line=speaker.take ...]"""
import json, sys, collections
import numpy as np, soundfile as sf
takes, wf, cf, *force = sys.argv[1:]
W = json.load(open(wf)); by = collections.defaultdict(list)
def pitch(x, sr):
    f0 = []
    for i in range(0, len(x) - 2048, 480):
        w = x[i:i + 2048] * np.hanning(2048)
        if np.sqrt((w ** 2).mean()) < .015: continue
        c = np.fft.irfft(np.abs(np.fft.rfft(w, 4096)) ** 2); lo, hi = sr // 330, sr // 65; k = lo + np.argmax(c[lo:hi])
        if c[k] > .5 * c[0]: f0.append(sr / k)
    return np.array(f0)
for k, v in W.items():
    x, sr = sf.read(f'{takes}/{k}.wav'); p = pitch(x, sr); st = 12 * np.log2(p / np.median(p))
    sp = np.abs(np.fft.rfft(x)) ** 2; fr = np.fft.rfftfreq(len(x), 1 / sr)
    by[k.split('.')[0]].append(dict(k=k, match=v['match'], wps=v['wps'], gap=v['maxgap'], f0=np.median(p), lively=np.percentile(st, 90) - np.percentile(st, 10),
        bright=(sp * fr).sum() / sp.sum(), clip=float(np.abs(x).max()), tail=v['dur'] - v['end']))
allv = [t for ts in by.values() for t in ts]; F, B = np.median([t['f0'] for t in allv]), np.median([t['bright'] for t in allv])
choice = {}
for line, ts in by.items():
    for t in ts:
        t['cost'] = (1 - t['match']) * 40 + abs(t['wps'] - 3.15) * 1.6 + max(0, t['gap'] - .85) * 3 + abs(12 * np.log2(t['f0'] / F)) * .55 + abs(np.log2(t['bright'] / B)) * 1.2 - min(t['lively'], 10) * .18 + (t['clip'] > .99) * 2
    ts.sort(key=lambda t: t['cost']); b = ts[0]; choice[line] = b['k'].split('.', 1)[1]
    print(f"{line:8} {choice[line]:9} match {b['match']:.2f}  {b['wps']:.2f} w/s  gap {b['gap']:.2f}  {b['f0']:.0f} Hz  range {b['lively']:.1f} st   others:", ' '.join(f"{t['k'].split('.')[-1]}({t['match']:.2f},{t['cost']:.1f})" for t in ts[1:]))
for f in force: a, b = f.split('='); choice[a] = b
json.dump(choice, open(cf, 'w'), indent=1)
