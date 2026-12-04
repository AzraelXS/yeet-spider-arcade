#!/usr/bin/env python3
"""Serve the arcade on the home network, with players.

    python3 server.py                     http://<this machine>:8000/ on every network it's on
    python3 server.py --port 8080 --db /path/to/arcade.db

Only the standard library. Serves the built pages in play/ and keeps each player's things (the outfit, the
My spiders shelf, best scores, settings: whatever the games put in YS.store) in a small SQLite file.

How it fits together:
  - The front page asks "Who's playing?" (games/wardrobe/players.js). Picking a player sets the ys_player cookie.
  - Every page this serves gets that player's saved data put into it (window.YS_SERVER), so the games
    start up with it without waiting; engine/store.js sends changes back to POST /api/data.

Made for a home network: there are no passwords, and anyone who can reach it can pick any player.
Don't forward it to the internet as it is.
"""
import argparse, json, os, re, sqlite3, sys, time
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, unquote

ROOT = os.path.dirname(os.path.abspath(__file__))
PLAY = os.path.join(ROOT, 'play')
COOKIE = 'ys_player'
KEY_RE = re.compile(r'^ys[.\-][A-Za-z0-9._\-]{1,40}$')  # the names YS.store uses: ys.look.v1, ys-crossing-best...
MAX_BODY = 512 * 1024
MAX_VALUE = 128 * 1024
MAX_KEYS = 64
MAX_PLAYERS = 24
NAME_MAX = 20
BESTS = ('ys-crossing-best', 'ys-golf-best', 'ys-climb-best', 'ys-lab-best')  # shown in the picker (see engine/store.js)


class DB:
    def __init__(self, path):
        self.path = path
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with self.open() as c:
            c.execute('PRAGMA journal_mode=WAL')
            c.executescript('''
                CREATE TABLE IF NOT EXISTS players(
                    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS data(
                    player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
                    key TEXT NOT NULL, value TEXT NOT NULL, updated REAL NOT NULL,
                    PRIMARY KEY(player, key));''')

    def open(self):
        c = sqlite3.connect(self.path, timeout=10)
        c.execute('PRAGMA foreign_keys=ON')
        return Conn(c)

    def player(self, pid):
        if pid is None:
            return None
        with self.open() as c:
            r = c.execute('SELECT id, name FROM players WHERE id=?', (pid,)).fetchone()
        return {'id': r[0], 'name': r[1]} if r else None

    def data(self, pid):
        with self.open() as c:
            return dict(c.execute('SELECT key, value FROM data WHERE player=?', (pid,)).fetchall())

    def players(self):
        with self.open() as c:
            rows = c.execute('SELECT id, name FROM players ORDER BY created').fetchall()
            out = []
            for pid, name in rows:
                kv = dict(c.execute('SELECT key, value FROM data WHERE player=? AND key IN (%s)' % ','.join('?' * (len(BESTS) + 1)),
                                    (pid, 'ys.look.v1') + BESTS).fetchall())
                try:
                    look = json.loads(kv.pop('ys.look.v1', 'null'))
                except ValueError:
                    look = None
                out.append({'id': pid, 'name': name, 'bests': kv, 'look': look})
        return out

    def add(self, name, data):
        with self.open() as c:
            if c.execute('SELECT COUNT(*) FROM players').fetchone()[0] >= MAX_PLAYERS:
                raise ValueError('There are too many players already.')
            try:
                pid = c.execute('INSERT INTO players(name, created) VALUES(?, ?)', (name, time.time())).lastrowid
            except sqlite3.IntegrityError:
                raise ValueError(f'There is already a player called {name}.')
            self._put(c, pid, data)
        return pid

    def put(self, pid, data):
        with self.open() as c:
            if not c.execute('SELECT 1 FROM players WHERE id=?', (pid,)).fetchone():
                return False
            self._put(c, pid, data)
        return True

    @staticmethod
    def _put(c, pid, data):
        now = time.time()
        c.executemany('INSERT INTO data(player, key, value, updated) VALUES(?, ?, ?, ?) '
                      'ON CONFLICT(player, key) DO UPDATE SET value=excluded.value, updated=excluded.updated',
                      [(pid, k, v, now) for k, v in data.items()])


class Conn:
    """sqlite3 connection as a context manager that commits (or rolls back) and always closes."""
    def __init__(self, c):
        self.c = c

    def __enter__(self):
        return self.c

    def __exit__(self, kind, *_):
        try:
            (self.c.rollback if kind else self.c.commit)()
        finally:
            self.c.close()


def clean_name(v):
    if not isinstance(v, str):
        return None
    v = ' '.join(''.join(ch for ch in v if ch.isprintable()).split())
    return v if 1 <= len(v) <= NAME_MAX else None


def clean_data(v):
    """{key: string value} with known-looking keys and sane sizes, or None."""
    if not isinstance(v, dict) or len(v) > MAX_KEYS:
        return None
    for k, val in v.items():
        if not KEY_RE.match(k) or not isinstance(val, str) or len(val) > MAX_VALUE:
            return None
    return v


class Handler(SimpleHTTPRequestHandler):
    server_version = 'YeetSpider/1'
    db = None  # set in main

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=PLAY, **kw)

    # ---- helpers ----
    def player_id(self):
        jar = cookies.SimpleCookie()
        try:
            jar.load(self.headers.get('Cookie', ''))
        except cookies.CookieError:
            return None
        m = jar.get(COOKIE)
        return int(m.value) if m and m.value.isdigit() else None

    def send(self, code, body=b'', kind='application/json', extra=()):
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode()
        self.send_response(code)
        self.send_header('Content-Type', kind)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        for k, v in extra:
            self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(body)

    def fail(self, code, msg):
        self.send(code, {'error': msg})

    def set_player(self, pid):
        if pid is None:
            return [('Set-Cookie', f'{COOKIE}=; Path=/; Max-Age=0; SameSite=Lax')]
        return [('Set-Cookie', f'{COOKIE}={pid}; Path=/; Max-Age={10 * 365 * 86400}; SameSite=Lax; HttpOnly')]

    def body(self):
        # JSON only: a page on another site can't send that here without the browser asking first (CORS)
        if self.headers.get('Content-Type', '').split(';')[0].strip() != 'application/json':
            return None
        try:
            n = int(self.headers.get('Content-Length', '0'))
        except ValueError:
            return None
        if not 0 < n <= MAX_BODY:
            return None
        try:
            return json.loads(self.rfile.read(n))
        except ValueError:
            return None

    # ---- pages ----
    def do_GET(self):
        path = unquote(urlsplit(self.path).path)
        if path == '/api/players':
            return self.send(200, {'players': self.db.players(), 'current': self.player_id()})
        if path.startswith('/api/'):
            return self.fail(404, 'no such thing')
        if path == '/':
            path = '/index.html'
        name = path.lstrip('/')
        if '/' in name or name.startswith('.') or not os.path.isfile(os.path.join(PLAY, name)):
            return self.send(404, b'Not found', 'text/plain; charset=utf-8')
        if name.endswith('.html'):
            return self.page(name)
        return super().do_GET()

    def page(self, name):
        with open(os.path.join(PLAY, name), encoding='utf-8') as f:
            html = f.read()
        player = self.db.player(self.player_id())
        boot = {'player': player, 'data': self.db.data(player['id']) if player else {}}
        # `<` escaped so nothing in a name or a saved value can close the script tag
        tag = '<script>window.YS_SERVER=' + json.dumps(boot).replace('<', '\\u003c') + ';</script>\n'
        html = html.replace('<head>\n', '<head>\n' + tag, 1)
        self.send(200, html.encode('utf-8'), 'text/html; charset=utf-8')

    def list_directory(self, path):
        self.send(404, b'Not found', 'text/plain; charset=utf-8')

    # ---- api ----
    def do_POST(self):
        path = urlsplit(self.path).path
        b = self.body()
        if not isinstance(b, dict):
            return self.fail(400, 'expected a JSON object')
        if path == '/api/data':
            pid, data = b.get('player'), clean_data(b.get('data'))
            if not isinstance(pid, int) or data is None:
                return self.fail(400, 'bad data')
            return self.send(200, {'ok': True}) if self.db.put(pid, data) else self.fail(404, 'no such player')
        if path == '/api/players':  # add a player (bringing along whatever this browser had saved) and pick them
            name, given = clean_name(b.get('name')), b.get('data')
            if not name:
                return self.fail(400, f'A name needs 1 to {NAME_MAX} letters.')
            # what the browser had saved: keep what looks like ours, drop the rest
            data = {k: v for k, v in (given.items() if isinstance(given, dict) else ())
                    if clean_data({k: v}) is not None}
            data = dict(list(data.items())[:MAX_KEYS])
            try:
                pid = self.db.add(name, data)
            except ValueError as e:
                return self.fail(409, str(e))
            return self.send(200, {'id': pid, 'name': name}, extra=self.set_player(pid))
        if path == '/api/play':  # pick a player (or nobody)
            pid = b.get('player')
            if pid is not None and not self.db.player(pid if isinstance(pid, int) else -1):
                return self.fail(404, 'no such player')
            return self.send(200, {'ok': True}, extra=self.set_player(pid))
        self.fail(404, 'no such thing')

    def log_message(self, fmt, *args):
        sys.stderr.write('%s %s\n' % (self.address_string(), fmt % args))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--host', default='0.0.0.0', help='address to listen on (default: all)')
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--db', default=os.path.join(ROOT, 'data', 'arcade.db'), help='SQLite file (default: data/arcade.db)')
    a = ap.parse_args()
    Handler.db = DB(a.db)
    httpd = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f'Yeet Spider Arcade on http://{a.host}:{a.port}/  (players in {a.db})', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
