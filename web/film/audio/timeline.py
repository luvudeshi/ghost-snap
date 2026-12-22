"""Lays the chosen takes on a timeline, times every on-screen cue to the word being
spoken, and mixes the soundtrack.

python timeline.py <takes dir> <words.json> <choice.json> <work dir>
Writes ../cues.json (read by the shots) and <work>/{voice.wav,score.json,shots.json}."""
import json, sys, os, re
import numpy as np, soundfile as sf
from scipy.signal import resample_poly, butter, sosfilt
takes, wfile, cfile, work = sys.argv[1:5]
W, C = json.load(open(wfile)), json.load(open(cfile)); here = os.path.dirname(os.path.abspath(__file__)); SR = 48000
# shot: (lead-in, [lines], gap between lines, tail)
PLAN = [
    ('open', .8, ['open1', 'open2', 'open3'], [.5, .45], .45), ('title', .35, ['title'], [], 1.7), ('ghost', .25, ['ghost1', 'ghost2', 'ghost3'], [.4, .45], .7),
    ('theater', .3, ['theater'], [], .35), ('glow', .15, ['glow'], [], .8), ('whatif', .3, ['whatif1', 'whatif2', 'whatif3'], [.4, .7], .7), ('lab', .3, ['lab'], [], .8),
    ('how', .35, ['how1', 'how2'], [.5], .8), ('board', .35, ['board'], [], .6), ('proof', .3, ['proof1', 'proof2', 'proof3'], [.45, .6], .8), ('limits', .25, ['limits'], [], .5),
    ('close', .5, ['close1', 'close2'], [.5], 3.0)]
# cue: (line, spoken words that mark it, seconds to shift)
CUE = {
    'open': {'corner': ('open1', 'corner', -.35), 'pick': ('open2', 'picks', 0), 'great': ('open2', 'great', 0), 'know': ('open3', 'how', 0)},
    'title': {'slam': ('title', 'ghost', -.05)},
    'ghost': {'ten': ('ghost1', 'ten|10', 0), 'exact': ('ghost1', 'exactly', 0), 'ghost': ('ghost2', 'gives', .35), 'blue': ('ghost2', 'blue', .2), 'same': ('ghost2', 'exact', 0), 'two': ('ghost3', 'two', 0)},
    'theater': {'behind': ('theater', 'behind', -.2), 'helmet': ('theater', 'jump', 0)},
    'whatif': {'stop': ('whatif1', 'freeze', .1), 'lb': ('whatif2', 'linebacker', 0), 'move': ('whatif2', 'scoot|scoop|skoot', 0), 'again': ('whatif2', 'whole', 0), 'sixty': ('whatif3', '64|sixty', 0), 'twelve': ('whatif3', '12|twelve', .1)},
    'lab': {'try': ('lab', 'film', 0)},
    'how': {'eleven': ('how1', '11|eleven', 0), 'together': ('how1', 'everybody', 0), 'ways': ('how2', 'same', 0), 'odds': ('how2', 'odds', 0), 'browser': ('how2', 'runs', 0)},
    'board': {'beat': ('board', 'see', 0), 'board': ('board', 'beating', .3), 'few': ('board', 'few', 0)},
    'proof': {'never': ('proof1', 'games', 0), 'six': ('proof2', 'six|6|0', -.2), 'best': ('proof2', 'best', 0), 'whatifs': ('proof3', 'tested', .1), 'three': ('proof3', 'three|3', 0)},
    'limits': {'turn': ('limits', 'work', .2)},
    'close': {'move': ('close1', 'move', 0), 'name': ('close2', 'ghost', -.05), 'live': ('close2', 'live', 0)}}
def tidy(x):
    """Trim to the speech, soften the ends, a light broadcast chain."""
    x = sosfilt(butter(2, 75 / (SR / 2), 'high', output='sos'), x)
    p = sosfilt(butter(1, [2500 / (SR / 2), 6500 / (SR / 2)], 'band', output='sos'), x); return x + .16 * p
cues, shots, voice, t = {}, [], [], 0.0
for shot, lead, lines, gaps, tail in PLAN:
    at, start = lead, {}
    for i, ln in enumerate(lines):
        k = f"{ln}.{C[ln]}"; w = W[k]; a, b = max(0, w['start'] - .04), w['end'] + .12
        x, sr = sf.read(f'{takes}/{k}.wav'); x = resample_poly(x, SR, sr)[int(a * SR):int(b * SR)]
        n = int(.02 * SR); x[:n] *= np.linspace(0, 1, n); m = int(.09 * SR); x[-m:] *= np.linspace(1, 0, m)
        x = tidy(x); x *= .1 / np.sqrt((x[np.abs(x) > .01] ** 2).mean())
        start[ln] = (at, a); voice.append((t + at, x)); at += len(x) / SR + (gaps[i] if i < len(gaps) else 0)
    c = {'dur': round((at + tail) * 60) / 60}
    for name, (ln, pat, off) in CUE.get(shot, {}).items():
        ws = W[f"{ln}.{C[ln]}"]['words']; hit = next((q for q in ws if re.match(rf"\W*({pat})", q[0].lower())), None)
        if not hit: sys.exit(f'{shot}.{name}: "{pat}" not heard in {[q[0] for q in ws]}')
        c[name] = round(start[ln][0] + hit[1] - start[ln][1] + off, 3)
    if shot == 'whatif': c['again'] = max(c['again'], c['move'] + 1.75); c['two'] = c['twelve'] + 2
    cues[shot] = c; shots.append((shot, round(t, 4), c['dur'])); t += c['dur']
S = {s: a for s, a, _ in shots}; q = lambda s, k: S[s] + cues[s][k]
total = t; buf = np.zeros(int((total + 1) * SR))
for a, x in voice: i = int(a * SR); buf[i:i + len(x)] += x
sf.write(f'{work}/voice.wav', buf[:int(total * SR)].astype('float32'), SR)
slam, out = q('title', 'slam'), q('close', 'name')
drops = [[0, q('open', 'pick') - .1, .5], [q('open', 'know') - .2, slam - .25, .5], [slam, S['ghost'], 3], [S['ghost'], S['theater'], 1], [S['theater'], q('whatif', 'stop'), 2], [q('whatif', 'stop') + .9, q('whatif', 'again'), .5],
         [q('whatif', 'again'), S['how'], 2], [S['how'], S['board'], 1], [S['board'], S['proof'], 2], [S['proof'], S['limits'], 1], [S['limits'], out, .5], [out, total, 3]]
hits = [[0, 'crowd', q('open', 'know') + 1, q('open', 'pick')], [q('open', 'pick'), 'impact'], [q('open', 'know'), 'thud'], [slam, 'riser', min(2.0, slam - S['title'])], [slam, 'impact'], [slam, 'whoosh'],
        [q('ghost', 'ghost') + .05, 'whoosh'], [q('ghost', 'ghost') + .05, 'ping'], [q('ghost', 'two') + .9, 'thud'], [S['theater'], 'whoosh'], [q('theater', 'behind'), 'tick'], [q('theater', 'helmet'), 'tick'], [q('theater', 'helmet') + .6, 'whoosh'],
        [S['glow'], 'whoosh'], [q('whatif', 'stop'), 'freeze'], [q('whatif', 'lb') + .1, 'tick'], [q('whatif', 'again'), 'whoosh'], [q('whatif', 'twelve') + .1, 'impact'], [q('lab', 'try'), 'tick'], [q('lab', 'try') + 1, 'ping'],
        [S['how'], 'whoosh'], [q('how', 'together'), 'whoosh'], [q('how', 'ways'), 'whoosh'], [S['board'], 'whoosh'], [S['proof'], 'whoosh'], [q('proof', 'six'), 'thud'], [q('proof', 'best'), 'thud'], [q('proof', 'three') + .8, 'ping'],
        [S['close'], 'crowd', total - S['close'], out - S['close']], [out, 'riser', 2.2], [out, 'impact']]
json.dump({'dur': total, 'drops': drops, 'hits': hits}, open(f'{work}/score.json', 'w')); json.dump(shots, open(f'{work}/shots.json', 'w'))
json.dump(cues, open(f'{here}/../cues.json', 'w'), indent=1)
print(f'total {int(total // 60)}:{total % 60:04.1f}'); [print(f'{a:7.2f} {s:8} {d:5.2f}', {k: v for k, v in cues[s].items() if k != 'dur'}) for s, a, d in shots]
