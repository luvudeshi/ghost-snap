"""Narration takes: python voice.py <model dir> <out dir> <speaker> [take ids] [line ids]"""
import json, sys, time, pathlib
import numpy as np, soundfile as sf, mlx.core as mx
from mlx_audio.tts.utils import load_model
model_dir, out, speaker = sys.argv[1:4]
takes = [int(x) for x in (sys.argv[4] if len(sys.argv) > 4 else '1').split(',')]
want = set(sys.argv[5].split(',')) if len(sys.argv) > 5 else None
STYLE = ("A guy in his twenties casually explaining a project he's excited about to a friend. Relaxed and conversational, "
         "natural rhythm with small pauses, a little warmth and amusement, never like an announcer or an advertisement.")
mx.set_cache_limit(256 * 2**20)  # keep memory flat on a 16 GB laptop
m = load_model(model_dir)
print('speakers', m.get_supported_speakers(), flush=True)
out = pathlib.Path(out); out.mkdir(parents=True, exist_ok=True)
for name, text in json.load(open(pathlib.Path(__file__).with_name('lines.json'))):
    if want and name not in want: continue
    for k in takes:
        if (out / f'{name}.{speaker}.{k}.wav').exists(): continue
        mx.random.seed(1000 * k + 7)
        t = time.time()
        a = np.concatenate([np.array(r.audio) for r in m.generate_custom_voice(text=text, speaker=speaker, language='English', instruct=STYLE, temperature=0.85)])
        sf.write(out / f'{name}.{speaker}.{k}.wav', a, m.sample_rate)
        print(name, k, f'{len(a)/m.sample_rate:.1f}s in {time.time()-t:.1f}s', flush=True)
        mx.clear_cache()
