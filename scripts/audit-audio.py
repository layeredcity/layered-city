# Transcribes the last few seconds of every narration segment with Whisper,
# so a recording whose last word was cut off can be found.
# Writes data/audio-audit/tails.json: {"slug/index": "transcript"}.
import glob, json, os, subprocess, tempfile
from faster_whisper import WhisperModel

model = WhisperModel('base.en', device='cpu', compute_type='int8')
out = {}
for idx in sorted(glob.glob('public/audio/*/index.json')):
    base = os.path.dirname(idx)
    slug = os.path.basename(base)
    for i, s in enumerate(json.load(open(idx)).get('segments', [])):
        if not s:
            continue
        with tempfile.NamedTemporaryFile(suffix='.wav') as t:
            subprocess.run(['ffmpeg', '-v', 'quiet', '-y', '-sseof', '-4', '-i', f"{base}/{s['file']}", '-ac', '1', '-ar', '16000', t.name], check=True)
            segs, _ = model.transcribe(t.name, beam_size=5, language='en', condition_on_previous_text=False)
            out[f'{slug}/{i}'] = ' '.join(x.text.strip() for x in segs)
os.makedirs('data/audio-audit', exist_ok=True)
json.dump(out, open('data/audio-audit/tails.json', 'w'), ensure_ascii=False, indent=1)
print(len(out), 'segments')
