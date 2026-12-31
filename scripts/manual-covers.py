"""Add hand-picked covers to the repo copies (public/covers + src/data/covers*.json).

Usage: python3 scripts/manual-covers.py <kind> <story-or-entry id> <image path> [...]
  (kind: story for book and film covers, artwork for album art)
Covers added this way have keys starting "manual:", which the nightly sync
(scripts/sync-covers.mjs) keeps in place of anything in Contentful.
"""
import hashlib, json, os, sys
from PIL import Image
args = sys.argv[1:]
man = json.load(open('src/data/covers-manifest.json')); slim = json.load(open('src/data/covers.json'))
for kind, sid, path in zip(args[0::3], args[1::3], args[2::3]):
    key = 'manual:' + os.path.basename(path)
    h = hashlib.sha1((key + str(os.path.getsize(path))).encode()).hexdigest()[:8]
    old = man.get(kind, {}).get(sid)
    if old and os.path.exists('public/covers/' + old['file']) and old['file'] != f'{kind}/{sid}-{h}.webp':
        os.remove('public/covers/' + old['file'])
    im = Image.open(path).convert('RGB')
    im.thumbnail((640, 960) if kind == 'story' else (400, 400))
    name = f'{kind}/{sid}-{h}.webp'
    im.save('public/covers/' + name, 'WEBP', quality=80)
    man.setdefault(kind, {})[sid] = {'file': name, 'key': key, 'w': im.width, 'h': im.height}
    slim.setdefault(kind, {})[sid] = h
    print(kind, sid, im.size)
man = {k: dict(sorted(v.items())) for k, v in man.items()}
json.dump(man, open('src/data/covers-manifest.json', 'w'), indent=1); open('src/data/covers-manifest.json', 'a').write('\n')
json.dump({k: {i: slim[k][i] for i in sorted(slim[k])} for k in slim}, open('src/data/covers.json', 'w'), separators=(',', ':')); open('src/data/covers.json', 'a').write('\n')
