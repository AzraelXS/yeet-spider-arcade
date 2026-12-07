#!/usr/bin/env python3
"""Replay-harness copies of built fly hunt pages (see tools/replay-harness.js). Output goes to .harness/ (not committed).

    python3 tools/harness.py [page.html] [name]     -> .harness/<name>.html: one page with the harness in it
    python3 tools/harness.py compare A.html B.html  -> .harness/compare.html (+ A.html, B.html): both side by side

Open a harness page (file:// is fine), then in its console: await H.run({frames: 6000, seed: 7}).
Serve .harness/ (python3 -m http.server 8765 --directory .harness; the frames need one origin), open compare.html, then: await compare({frames: 6000, seed: 7}) -> the first frame where A and B differ, or null.
A harness page runs once (reload it for another run); compare() starts its two pages afresh each time.
"""
import os, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, '.harness')
JS = open(os.path.join(ROOT, 'tools', 'replay-harness.js'), encoding='utf-8').read()


def harnessed(src):
    page = open(src, encoding='utf-8').read()
    return page.replace('<head>\n', '<head>\n<script>\n' + JS + '</script>\n', 1)


def write(name, text):
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(text)
    print(path)


COMPARE = '''<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>harness compare</title>
<style>body{margin:0;display:flex;height:100vh}iframe{flex:1;border:0}</style></head><body>
<iframe id="A" src="A.html"></iframe><iframe id="B" src="B.html"></iframe>
<script>
// both pages run the same session; returns {same: true} when every frame matches, else the frame where they part.
// Each run starts both pages afresh
const fresh = id => new Promise(ok => { const old = document.getElementById(id), f = document.createElement('iframe'); f.id = id; f.onload = () => setTimeout(ok, 300); f.src = id + '.html?' + Date.now(); old.replaceWith(f); });
let runs = 0;
async function compare(opt = {}) {
  if (runs++) await Promise.all([fresh('A'), fresh('B')]);
  const [a, b] = ['A', 'B'].map(id => document.getElementById(id).contentWindow);
  const ra = await a.H.run({ ...opt, keep: true }), rb = await b.H.run({ ...opt, keep: true });
  const ta = a.H.trace(0, Infinity), tb = b.H.trace(0, Infinity);
  let i = 0; while (i < ta.length && ta[i] === tb[i]) i++;
  if (i === ta.length && ta.length === tb.length) return { same: true, frames: ta.length, hash: ra.hash, caught: ra.caught, seen: ra.seen };
  const A = ta[i] || '', B = tb[i] || ''; let j = 0; while (j < A.length && A[j] === B[j]) j++;
  return { same: false, frame: i, A: A.slice(Math.max(0, j - 160), j + 80), B: B.slice(Math.max(0, j - 160), j + 80) };
}
// for tools that can't wait long: start() a comparison, then read window.result when it is there
function start(opt) { window.result = null; compare(opt).then(r => { window.result = r; }, e => { window.result = { error: String(e) }; }); return 'started'; }
</script></body></html>
'''

if __name__ == '__main__':
    a = sys.argv[1:]
    if a and a[0] == 'compare':
        write('A.html', harnessed(a[1])); write('B.html', harnessed(a[2])); write('compare.html', COMPARE)
    else:
        write((a[1] if len(a) > 1 else 'climb') + '.html', harnessed(a[0] if a else os.path.join(ROOT, 'play', 'climb.html')))
