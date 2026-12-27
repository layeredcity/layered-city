# Captures app screens from the live site for App Store screenshots.
# Run by .github/workflows/app-screens.yml; writes PNGs to data/screens/<set>/.
import json, os, sys
from playwright.sync_api import sync_playwright

cfg = json.load(open('data/screens/run.json'))
out = f"data/screens/{cfg['set']}"
os.makedirs(out, exist_ok=True)
W, H, DPR = cfg['width'], cfg['height'], cfg.get('dpr', 2)
FREEZE = """(() => { Element.prototype.scrollIntoView = function(){}; window.scrollTo = function(){};
  document.querySelectorAll('*').forEach(e => { e.scrollTo = function(){}; e.scrollBy = function(){}; }); })()"""

with sync_playwright() as p:
    b = p.chromium.launch(args=['--autoplay-policy=no-user-gesture-required', '--mute-audio'])
    ctx = b.new_context(viewport={'width': W, 'height': H}, device_scale_factor=DPR)
    pg = ctx.new_page()
    for s in cfg['shots']:
        pg.goto('https://layeredcity.com' + s['url'], wait_until='networkidle')
        pg.wait_for_timeout(s.get('wait', 4000))
        for step in s.get('steps', []):
            kind, arg = step[0], step[1]
            if kind == 'click_text': pg.get_by_text(arg, exact=False).first.click()
            elif kind == 'click_role': pg.get_by_role('button', name=arg).first.click()
            elif kind == 'click': pg.locator(arg).first.click()
            elif kind == 'wait': pg.wait_for_timeout(arg)
            elif kind == 'js': pg.evaluate(arg)
            elif kind == 'freeze': pg.evaluate(FREEZE)
            elif kind == 'scroll_to':  # [selector, index, y]: bring element to y within its scroller
                sel, i, y = arg
                pg.evaluate("""([sel,i,y]) => { const el=document.querySelectorAll(sel)[i]; let sc=el.parentElement;
                  while (sc && !(sc.scrollHeight > sc.clientHeight && /auto|scroll/.test(getComputedStyle(sc).overflowY))) sc=sc.parentElement;
                  if (sc) sc.scrollTop += el.getBoundingClientRect().top - y; }""", [sel, i, y])
        pg.wait_for_timeout(s.get('settle', 1500))
        pg.screenshot(path=f"{out}/{s['name']}.png")
        print('ok', s['name'])
    b.close()
