#!/usr/bin/env python3
"""Build the arcade: stitch engine/ + games/<src>/ into one self-contained HTML file per game.

    python3 build.py            build every game in build.json into play/ (index.html, feeder.html, ...)
    python3 build.py lab        build only play/lab.html (names with or without .html)
    python3 build.py --check    build in memory and fail if any page in play/ is out of date

Each game's games/<src>/template.html holds its page markup and its own CSS, with two slots:
  /*BASE_CSS*/  -> engine/base.css (shared look)
  /*SCRIPTS*/   -> the engine modules listed in build.json, then the game's scripts.
A script named "@name" comes from engine/name.js (shared snippets only some games use); "../other/x.js" borrows
another game's script.
A game may also list "worker" scripts: they fill a /*WORKER*/ slot (inside <script type="text/plain">) as text the
page can start Web Workers from, so the page stays one self-contained file. "@name" and "../" work there too.
A game may also list "data": {name: path} of JSON files (paths from the repo's root, e.g. "brains/Noodle.json"),
baked in after the engine as YS.data[name], parsed, so the page carries them without a fetch.
"""
import json, os, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = 'play'  # the playable pages; open play/index.html


def read(*parts):
    with open(os.path.join(ROOT, *parts), encoding='utf-8') as f:
        return f.read()


def piece(text):
    return text.strip('\n') + '\n'


def baked(files):
    """the data files as one script: YS.data.<name> = the parsed JSON (minified, with "</" escaped so it can't end the <script>)"""
    lines = ['(globalThis.YS = globalThis.YS || {}).data = YS.data || {};']
    for name, path in files.items():
        text = json.dumps(json.loads(read(path)), separators=(',', ':'), ensure_ascii=True).replace('</', '<\\/')
        lines.append(f'YS.data[{json.dumps(name)}] = {text};')
    return '\n'.join(lines)


def build(out, spec, engine, base_css):
    get = lambda s: read('games', spec['src'], s) if not s.startswith('@') else read('engine', s[1:] + '.js')
    scripts = [get(s) for s in spec['scripts']]
    html = read('games', spec['src'], 'template.html')
    slots = ('/*BASE_CSS*/', '/*SCRIPTS*/') + (('/*WORKER*/',) if 'worker' in spec else ())
    for slot in slots:
        if html.count(slot) != 1:
            sys.exit(f'{out}: template must contain {slot} exactly once')
    html = html.replace('/*BASE_CSS*/\n', piece(base_css))
    if 'worker' in spec:
        text = '\n'.join(piece(get(s)) for s in spec['worker'])
        if '</script' in text.lower():
            sys.exit(f'{out}: a worker script contains "</script", which would end the page\'s text block')
        html = html.replace('/*WORKER*/', text)
    data = [baked(spec['data'])] if spec.get('data') else []
    html = html.replace('/*SCRIPTS*/', '\n'.join(piece(s) for s in engine + data + scripts))
    banner = f'<!-- Built by build.py from engine/ + games/{spec["src"]}/ - edit those, then run: python3 build.py -->\n'
    return html.replace('<head>\n', '<head>\n' + banner, 1)


def main(argv):
    cfg = json.loads(read('build.json'))
    check = '--check' in argv
    want = [a if a.endswith('.html') else a + '.html' for a in argv if not a.startswith('--')]
    unknown = [w for w in want if w not in cfg['games']]
    if unknown:
        sys.exit(f'unknown game(s): {", ".join(unknown)}; known: {", ".join(cfg["games"])}')
    engine = [read('engine', m + '.js') for m in cfg['engine']]
    base_css = read('engine', 'base.css')
    stale = []
    for out, spec in cfg['games'].items():
        if want and out not in want:
            continue
        html = build(out, spec, engine, base_css)
        path = os.path.join(ROOT, OUT_DIR, out)
        if check:
            if not os.path.exists(path) or read(OUT_DIR, out) != html:
                stale.append(out)
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, 'w', encoding='utf-8') as f:
            f.write(html)
        print(f'{OUT_DIR}/{out}: {len(html) // 1024} KB  <-  engine + games/{spec["src"]}/')
    if check:
        if stale:
            sys.exit(f'out of date (run python3 build.py): {", ".join(stale)}')
        print('all built games are up to date')


if __name__ == '__main__':
    main(sys.argv[1:])
