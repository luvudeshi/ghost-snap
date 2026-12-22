"""Word timings for every take, plus how closely each matches the script.
python words.py <takes dir> <out.json>   (faster-whisper, cached base.en model)"""
import json, sys, glob, re, os, difflib
from faster_whisper import WhisperModel
import numpy as np, soundfile as sf
lines = dict(json.load(open(os.path.join(os.path.dirname(__file__), 'lines.json'))))
NUM = {'2023': 'twenty twenty three', '10': 'ten', '64': 'sixty four', '64%': 'sixty four percent', '12': 'twelve', '12%': 'twelve percent', '11,000': 'eleven thousand', '2': 'two', '6': 'six', '100': 'hundred'}
def norm(s):
    s = s.lower().replace('’', "'").replace('%', ' percent')
    s = ' '.join(NUM.get(w.strip('.,?!'), w) for w in s.replace('-', ' ').split())
    return re.sub(r"[^a-z' ]", ' ', s).split()
m = WhisperModel('base.en', device='cpu', compute_type='int8', cpu_threads=8)
out = json.load(open(sys.argv[2])) if os.path.exists(sys.argv[2]) else {}
for f in sorted(glob.glob(sys.argv[1] + '/*.wav')):
    k = os.path.basename(f)[:-4]
    if k in out: continue
    x, sr = sf.read(f)
    t16 = np.arange(int(len(x) * 16000 / sr)) * sr / 16000
    seg, _ = m.transcribe(np.interp(t16, np.arange(len(x)), x).astype('float32'), word_timestamps=True, beam_size=3, initial_prompt='Ghost Snap, NFL, cornerback, linebacker.')
    ws = [(w.word.strip(), round(w.start, 3), round(w.end, 3)) for s in seg for w in s.words]
    a, b = norm(lines[k.split('.')[0]]), norm(' '.join(w[0] for w in ws))
    fr = np.array([np.sqrt((x[i:i + sr // 50] ** 2).mean()) for i in range(0, len(x) - sr // 50, sr // 50)])
    loud = np.where(fr > .012)[0]
    gaps = [round(q[1] - p[2], 2) for p, q in zip(ws, ws[1:])]
    out[k] = dict(match=round(difflib.SequenceMatcher(None, a, b).ratio(), 3), dur=round(len(x) / sr, 2), start=round(loud[0] / 50, 2), end=round(loud[-1] / 50 + .02, 2),
                  wps=round(len(a) / ((loud[-1] - loud[0]) / 50), 2), maxgap=max(gaps, default=0), heard=' '.join(w[0] for w in ws), words=ws)
json.dump(out, open(sys.argv[2], 'w'))
for k, v in out.items(): print(k, v['match'], f"{v['dur']}s", f"{v['wps']} w/s", 'gap', v['maxgap'], '' if v['match'] > .97 else '<< ' + v['heard'])
