# Checks every Words phrase and dish name clip for an ending that was cut off.
# Each clip is transcribed with Whisper in its city's language and compared
# with the text it should say; the loudness of the clip's last moment of
# speech is measured too (a word the voice model cut short is still loud there).
# Writes data/audio-audit/words-<shard>.json, one entry per clip, scored so the
# likely cut-offs sort first. Run by .github/workflows/words-audit.yml.
import difflib, glob, json, os, re, subprocess, unicodedata
import numpy as np
from unidecode import unidecode
from faster_whisper import WhisperModel

SHARD, SHARDS = int(os.environ.get('SHARD', '0')), int(os.environ.get('SHARDS', '1'))
ONLY = set(filter(None, os.environ.get('ONLY', '').split(',')))

def fold(s):
    # Latin letters only, so Greek or Cyrillic transcripts compare with Latin names.
    s = unidecode(unicodedata.normalize('NFC', s)).lower()
    return re.sub(r'[^\w ]+', ' ', s).split()

def slug(s):
    return '-'.join(fold(s))

# The language of each city, from the generator's own table.
src = open('scripts/generate-word-audio.mjs', encoding='utf8').read()
table = src[src.index('const LANG = {'):src.index('}', src.index('const LANG = {'))]
LANG = {slug(m[0] or m[1]): m[2] for m in re.findall(r"(?:'([^']+)'|([A-Za-zÀ-ž]+)):\s*'([a-z]{2})'", table)}
LANG['valletta'] = 'mt'
WHISPER = {'no': 'no', 'bs': 'bs'}

clips = []
for f in sorted(glob.glob('src/data/words/*.json')):
    d = json.load(open(f, encoding='utf8'))
    for w in d['words']:
        if (w.get('local') or '').strip():
            clips.append(('words', w['id'], w['local'].strip()))
for f in sorted(glob.glob('public/content/foods/*.json')):
    for e in json.load(open(f, encoding='utf8'))['items']:
        name = (e['fields'].get('foodName') or '').strip()
        if name:
            clips.append(('food', e['sys']['id'], name))
maps = {k: json.load(open(f'src/data/{k if k == "food" else "word"}-audio.json', encoding='utf8')) for k in ('words', 'food')}
dirs = {'words': 'public/words-audio', 'food': 'public/food-audio'}

work = []
for kind, id_, text in clips:
    where = maps[kind].get(id_)
    if not where or (ONLY and id_ not in ONLY):
        continue
    city, h = where.split('/')
    work.append((kind, id_, text, city, f'{dirs[kind]}/{city}/{id_}-{h}.mp3'))
work = [w for i, w in enumerate(sorted(work)) if i % SHARDS == SHARD]

model = WhisperModel(os.environ.get('MODEL', 'small'), device='cpu', compute_type='int8')

def pcm(path):
    raw = subprocess.run(['ffmpeg', '-v', 'quiet', '-i', path, '-ac', '1', '-ar', '16000', '-f', 's16le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768

def ending(a):
    """Level (dB) of the last 60 ms of speech against the loudest 60 ms before it."""
    win = 960  # 60 ms
    if len(a) < win * 3:
        return None, None
    rms = np.sqrt(np.convolve(a * a, np.ones(win) / win, mode='valid'))
    db = 20 * np.log10(np.maximum(rms, 1e-6))
    speech = np.where(db > db.max() - 30)[0]
    last = speech[-1]
    return round(float(db[last - win // 2] - db.max()), 1), round((len(a) - last) / 16000, 2)

out = []
for kind, id_, text, city, path in work:
    if not os.path.exists(path):
        out.append({'kind': kind, 'id': id_, 'city': city, 'text': text, 'problem': 'file missing'})
        continue
    a = pcm(path)
    lang = WHISPER.get(LANG.get(city), LANG.get(city))
    segs, _ = model.transcribe(a, beam_size=5, language=lang, condition_on_previous_text=False, vad_filter=False)
    heard = ' '.join(s.text.strip() for s in segs)
    want, got = ' '.join(fold(text)), ' '.join(fold(heard))
    sim = difflib.SequenceMatcher(None, want, got).ratio()
    n = min(5, len(want))
    tail = difflib.SequenceMatcher(None, want[-n:], got[-n - 2:]).ratio() if got else 0
    endDb, after = ending(a)
    # Higher is more suspicious: a missing or mangled ending, a transcript that
    # stops short, and speech still loud at its last moment.
    short = max(0.0, 1 - len(got) / max(1, len(want)))
    score = round((1 - tail) * 0.5 + short * 0.3 + (0.2 if endDb is not None and endDb > -12 else 0), 3)
    out.append({'kind': kind, 'id': id_, 'city': city, 'text': text, 'heard': heard, 'sim': round(sim, 2), 'tail': round(tail, 2), 'endDb': endDb, 'score': score})

os.makedirs('data/audio-audit', exist_ok=True)
name = 'words-recheck' if ONLY else f'words-{SHARD}'
json.dump(sorted(out, key=lambda x: -x.get('score', 9)), open(f'data/audio-audit/{name}.json', 'w', encoding='utf8'), ensure_ascii=False, indent=1)
print(len(out), 'clips')
