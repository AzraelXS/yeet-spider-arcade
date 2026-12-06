#!/usr/bin/env python3
"""Serve the arcade on the home network, with players.

    python3 server.py                     http://<this machine>:8000/ on every network it's on
    python3 server.py --port 8080 --db /path/to/arcade.db

Only the standard library. Serves the built pages in play/ and keeps each player's things (the outfit, the
My spiders shelf, best scores, settings: whatever the games put in YS.store) in a small SQLite file.

How it fits together:
  - Players have passwords. The front page asks "Who's playing?" (games/wardrobe/players.js): logging in (or making
    a new player) gives the browser a session cookie, ys_session. The cookie holds a random token; the database keeps
    only its SHA-256, and passwords only as scrypt hashes. Too many wrong passwords and logging in waits a few minutes.
  - Every page this serves gets that player's saved data put into it (window.YS_SERVER), so the games
    start up with it without waiting; engine/store.js sends changes back to POST /api/data.
  - Playing together (engine/net.js): a game that plays together opens a WebSocket to /api/live?game=<name>.
    Everyone in that game on this server shares one room. The server passes each spider's moves to the others
    and keeps the room's web strands for whoever joins later; one player's page, the host, runs the flies.

Home network (the default): the front page lists everyone's spiders, and a player made before passwords existed
can be given one by whoever picks them first. For the internet, run it behind HTTPS (Caddy, a Cloudflare tunnel...)
with --public: no list of players (log in by name), no unclaimed players, and the cookie only goes over HTTPS.

Forgotten password:   python3 server.py --reset-password NAME     (asks for the new one)
"""
import argparse, base64, getpass, hashlib, hmac, json, math, os, queue, re, secrets, socket, sqlite3, struct, sys, threading, time
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, unquote, parse_qs

ROOT = os.path.dirname(os.path.abspath(__file__))
PLAY = os.path.join(ROOT, 'play')
COOKIE = 'ys_session'
SESSION_DAYS = 365        # a device stays logged in this long (or until it logs out)
PW_MIN, PW_MAX = 6, 128
TRIES, TRIES_IP, TRIES_WINDOW = 6, 30, 300  # wrong passwords allowed per name, and per address, in that many seconds
KEY_RE = re.compile(r'^ys[.\-][A-Za-z0-9._\-]{1,40}$')  # the names YS.store uses: ys.look.v1, ys-crossing-best...
MAX_BODY = 512 * 1024
MAX_VALUE = 128 * 1024
MAX_KEYS = 64
NAME_MAX = 20
BESTS = ('ys-crossing-best', 'ys-golf-best', 'ys-climb-best', 'ys-lab-best')  # shown in the picker (see engine/store.js)
LIVE_GAMES = ('climb',)     # games that play together
LIVE_MAX = 8                # spiders in one room
LIVE_MSG = 64 * 1024        # biggest message a page may send
LIVE_STRANDS = 240          # web strands a room keeps
LIVE_IDLE = 75              # seconds of silence before a page counts as gone (pages ping every 10)
LIVE_RELAY = ('s', 'flies', 'eat')  # passed on as they are, marked with who sent them


class DB:
    def __init__(self, path):
        self.path = path
        os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
        with self.open() as c:
            c.execute('PRAGMA journal_mode=WAL')
            c.executescript('''
                CREATE TABLE IF NOT EXISTS players(
                    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE COLLATE NOCASE, created REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS sessions(
                    token TEXT PRIMARY KEY, player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
                    created REAL NOT NULL, expires REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS data(
                    player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
                    key TEXT NOT NULL, value TEXT NOT NULL, updated REAL NOT NULL,
                    PRIMARY KEY(player, key));''')
            if 'pw' not in [r[1] for r in c.execute('PRAGMA table_info(players)')]:
                c.execute('ALTER TABLE players ADD COLUMN pw TEXT')  # players from before passwords: NULL until they pick one
            c.execute('DELETE FROM sessions WHERE expires < ?', (time.time(),))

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
            rows = c.execute('SELECT id, name, pw IS NOT NULL FROM players ORDER BY created').fetchall()
            out = []
            for pid, name, locked in rows:
                kv = dict(c.execute('SELECT key, value FROM data WHERE player=? AND key IN (%s)' % ','.join('?' * (len(BESTS) + 1)),
                                    (pid, 'ys.look.v1') + BESTS).fetchall())
                try:
                    look = json.loads(kv.pop('ys.look.v1', 'null'))
                except ValueError:
                    look = None
                out.append({'id': pid, 'name': name, 'locked': bool(locked), 'bests': kv, 'look': look})
        return out

    def add(self, name, pw, data, most):
        with self.open() as c:
            if c.execute('SELECT COUNT(*) FROM players').fetchone()[0] >= most:
                raise ValueError('There are too many players already.')
            try:
                pid = c.execute('INSERT INTO players(name, created, pw) VALUES(?, ?, ?)', (name, time.time(), hash_pw(pw))).lastrowid
            except sqlite3.IntegrityError:
                raise ValueError(f'There is already a player called {name}.')
            self._put(c, pid, data)
        return pid

    def find(self, name):
        """(id, name, password hash or None) for a name, any capitals, or None."""
        with self.open() as c:
            return c.execute('SELECT id, name, pw FROM players WHERE name=?', (name,)).fetchone()

    def set_pw(self, pid, pw):
        """A new password; every device logged in as them is logged out."""
        with self.open() as c:
            c.execute('UPDATE players SET pw=? WHERE id=?', (hash_pw(pw), pid))
            c.execute('DELETE FROM sessions WHERE player=?', (pid,))

    def login(self, pid):
        """A new session for the player: the token for the cookie (only its hash is kept)."""
        token = secrets.token_urlsafe(32)
        now = time.time()
        with self.open() as c:
            c.execute('INSERT INTO sessions(token, player, created, expires) VALUES(?, ?, ?, ?)',
                      (token_hash(token), pid, now, now + SESSION_DAYS * 86400))
        return token

    def session(self, token):
        """The player a session token belongs to, or None."""
        if not token:
            return None
        with self.open() as c:
            r = c.execute('SELECT player FROM sessions WHERE token=? AND expires>?', (token_hash(token), time.time())).fetchone()
        return r[0] if r else None

    def logout(self, token):
        with self.open() as c:
            c.execute('DELETE FROM sessions WHERE token=?', (token_hash(token),))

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


def hash_pw(pw):
    salt = secrets.token_bytes(16)
    h = hashlib.scrypt(pw.encode(), salt=salt, n=2 ** 14, r=8, p=1, dklen=32)
    return 'scrypt$16384$8$1$' + base64.b64encode(salt).decode() + '$' + base64.b64encode(h).decode()


DUMMY = None  # checked against when there's no such player, so a wrong name takes as long as a wrong password


def check_pw(pw, stored):
    global DUMMY
    if not stored:
        DUMMY = DUMMY or hash_pw('not a password')
        stored, ok = DUMMY, False
    else:
        ok = True
    try:
        kind, n, r, p, salt, h = stored.split('$')
        got = hashlib.scrypt(pw.encode(), salt=base64.b64decode(salt), n=int(n), r=int(r), p=int(p), dklen=len(base64.b64decode(h)))
    except (ValueError, TypeError):
        return False
    return hmac.compare_digest(got, base64.b64decode(h)) and ok


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


class Tries:
    """Wrong passwords, per name (TRIES) and per address (TRIES_IP): past that in TRIES_WINDOW seconds, logging in waits."""
    def __init__(self):
        self.lock, self.seen = threading.Lock(), {}

    def _recent(self, key, now):
        t = [x for x in self.seen.get(key, ()) if now - x < TRIES_WINDOW]
        if t:
            self.seen[key] = t
        else:
            self.seen.pop(key, None)
        return t

    def wait(self, *keys):
        """Seconds until another try is allowed (0: go ahead)."""
        now = time.time()
        with self.lock:
            return max([int(TRIES_WINDOW - (now - t[0])) + 1 for k in keys for t in [self._recent(k, now)]
                        if len(t) >= (TRIES_IP if k.startswith('ip:') else TRIES)] or [0])

    def wrong(self, *keys):
        now = time.time()
        with self.lock:
            for k in keys:
                self.seen.setdefault(k, []).append(now)
            if len(self.seen) > 10000:  # someone is trying lots of names: forget the oldest
                for k in list(self.seen)[:5000]:
                    del self.seen[k]

    def right(self, name_key):
        with self.lock:
            self.seen.pop(name_key, None)


TRIES_LOG = Tries()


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


# ---- playing together: a tiny WebSocket (RFC 6455, text frames only) and one room per game ----
WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'


class Closed(Exception):
    pass


class Ws:
    """One page's connection. Reading happens on the handler's thread; writing on a thread of its own, through a
    queue, so a slow tablet never holds up the others."""
    def __init__(self, sock, rfile):
        self.sock, self.rfile, self.q, self.open = sock, rfile, queue.Queue(), True
        threading.Thread(target=self._writer, daemon=True).start()

    def send(self, obj):
        if not self.open:
            return
        if self.q.qsize() > 400:  # it isn't keeping up: let it go (it reconnects)
            return self.close()
        data = json.dumps(obj, separators=(',', ':')).encode()
        n = len(data)
        head = bytes([0x81, n]) if n < 126 else bytes([0x81, 126]) + struct.pack('>H', n) if n < 65536 else bytes([0x81, 127]) + struct.pack('>Q', n)
        self.q.put(head + data)

    def close(self):
        if self.open:
            self.open = False
            self.q.put(None)
            try:
                self.sock.shutdown(socket.SHUT_RDWR)
            except OSError:
                pass

    def _writer(self):
        while True:
            b = self.q.get()
            if b is None:
                return
            try:
                self.sock.sendall(b)
            except OSError:
                return self.close()

    def _read(self, n):
        b = self.rfile.read(n)
        if len(b) < n:
            raise Closed
        return b

    def recv(self):
        """The next text message, or None when the page has gone."""
        buf = b''
        try:
            while True:
                h = self._read(2)
                fin, op, n = h[0] & 0x80, h[0] & 0x0f, h[1] & 0x7f
                if not h[1] & 0x80:  # pages always mask what they send
                    return None
                if n == 126:
                    n = struct.unpack('>H', self._read(2))[0]
                elif n == 127:
                    n = struct.unpack('>Q', self._read(8))[0]
                if len(buf) + n > LIVE_MSG:
                    return None
                mask = self._read(4)
                data = self._read(n)
                if n:
                    data = (int.from_bytes(data, 'big') ^ int.from_bytes((mask * (n // 4 + 1))[:n], 'big')).to_bytes(n, 'big')
                if op == 8:     # close
                    return None
                if op == 9:     # ping
                    self.q.put(bytes([0x8a, len(data)]) + data if len(data) < 126 else b'')
                    continue
                if op == 10:    # pong
                    continue
                buf += data
                if fin:
                    return buf.decode('utf-8', 'replace')
        except (Closed, OSError, ValueError):
            return None


def finite(v, n):
    return isinstance(v, list) and len(v) == n and all(isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and abs(x) < 1e4 for x in v)


def clean_strand(s):
    """A web strand as the fly hunt makes them: {id, a, b, r, web}, or None."""
    if not isinstance(s, dict) or not isinstance(s.get('id'), str) or not 0 < len(s['id']) <= 40:
        return None
    if not finite(s.get('a'), 3) or not finite(s.get('b'), 3) or not finite([s.get('r', 0)], 1) or not 0 < s['r'] <= 1:
        return None
    web = s.get('web')
    if web is not None and not (isinstance(web, str) and len(web) <= 40):
        return None
    return {'id': s['id'], 'a': s['a'], 'b': s['b'], 'r': s['r'], 'web': web}


class Live:
    """The rooms. Everyone who opens the same game is in the same room; the host is the earliest one still looking
    at their page (a page in the background stops running, and the host's page runs the flies)."""
    def __init__(self):
        self.lock = threading.Lock()
        self.rooms = {}
        self.next = 1

    def _host(self, room):
        ps = sorted(room['peers'].values(), key=lambda p: p['id'])
        here = [p for p in ps if not p['away']]
        return (here or ps)[0]['id'] if ps else None

    def _tell(self, room, msg, but=None):
        for p in room['peers'].values():
            if p['id'] != but:
                p['ws'].send(msg)

    def _rehost(self, room):
        h = self._host(room)
        if h != room['host']:
            room['host'] = h
            return True
        return False

    def run(self, game, player, ws):
        first = ws.recv()
        try:
            hi = json.loads(first) if first else None
        except ValueError:
            hi = None
        if not isinstance(hi, dict) or hi.get('t') != 'hi':
            return
        with self.lock:
            room = self.rooms.setdefault(game, {'peers': {}, 'strands': {}, 'host': None})
            if len(room['peers']) >= LIVE_MAX:
                ws.send({'t': 'full'})
                return
            me = {'id': self.next, 'name': player['name'] if player else 'Guest', 'player': player['id'] if player else None,
                  'look': hi.get('look') if isinstance(hi.get('look'), dict) else None, 'away': bool(hi.get('away')), 'ws': ws}
            self.next += 1
            room['peers'][me['id']] = me
            self._rehost(room)
            pub = lambda p: {'id': p['id'], 'name': p['name'], 'player': p['player'], 'look': p['look']}
            ws.send({'t': 'welcome', 'you': me['id'], 'host': room['host'], 'peers': [pub(p) for p in room['peers'].values() if p is not me],
                     'strands': list(room['strands'].values())})
            self._tell(room, {'t': 'join', **pub(me), 'host': room['host']}, but=me['id'])
        try:
            while True:
                raw = ws.recv()
                if raw is None:
                    return
                try:
                    m = json.loads(raw)
                except ValueError:
                    continue
                if not isinstance(m, dict):
                    continue
                t = m.get('t')
                with self.lock:
                    if t in LIVE_RELAY:
                        m['from'] = me['id']
                        to = m.get('to')
                        if to is not None:
                            p = room['peers'].get(to)
                            if p:
                                p['ws'].send(m)
                        else:
                            self._tell(room, m, but=me['id'])
                    elif t == 'web+':
                        s = clean_strand(m.get('s'))
                        if s:
                            st = room['strands']
                            st.pop(s['id'], None)
                            st[s['id']] = s
                            while len(st) > LIVE_STRANDS:
                                st.pop(next(iter(st)))
                            self._tell(room, {'t': 'web+', 's': s, 'from': me['id']}, but=me['id'])
                    elif t == 'web-':
                        ids = [i for i in m.get('ids', ()) if isinstance(i, str)][:64] if isinstance(m.get('ids'), list) else []
                        for i in ids:
                            room['strands'].pop(i, None)
                        if ids:
                            self._tell(room, {'t': 'web-', 'ids': ids, 'from': me['id']}, but=me['id'])
                    elif t == 'away':
                        me['away'] = bool(m.get('v'))
                        if self._rehost(room):
                            self._tell(room, {'t': 'host', 'host': room['host']})
                    # 'ping' and anything else: nothing to do (it just kept the connection alive)
        finally:
            with self.lock:
                room['peers'].pop(me['id'], None)
                if not room['peers']:
                    self.rooms.pop(game, None)  # everyone left: the next game starts with a clean kitchen
                else:
                    self._rehost(room)
                    self._tell(room, {'t': 'leave', 'id': me['id'], 'host': room['host']})


LIVE = Live()


def clean_name(v):
    if not isinstance(v, str):
        return None
    v = ' '.join(''.join(ch for ch in v if ch.isprintable()).split())
    return v if 1 <= len(v) <= NAME_MAX else None


def clean_pw(v):
    return v if isinstance(v, str) and PW_MIN <= len(v) <= PW_MAX else None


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
    public = False  # --public: on the internet, behind HTTPS
    most = 24  # --max-players

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=PLAY, **kw)

    # ---- helpers ----
    def token(self):
        jar = cookies.SimpleCookie()
        try:
            jar.load(self.headers.get('Cookie', ''))
        except cookies.CookieError:
            return None
        m = jar.get(COOKIE)
        return m.value if m else None

    def player_id(self):
        """Who this browser is logged in as (None: nobody)."""
        return self.db.session(self.token())

    def client(self):
        """The address asking. --public trusts X-Forwarded-For only from a proxy on this machine."""
        ip = self.client_address[0]
        fwd = self.headers.get('X-Forwarded-For')
        if self.public and fwd and ip in ('127.0.0.1', '::1'):
            ip = fwd.split(',')[-1].strip()
        return ip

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

    def set_session(self, token):
        secure = '; Secure' if self.public else ''
        if token is None:
            return [('Set-Cookie', f'{COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly{secure}')]
        return [('Set-Cookie', f'{COOKIE}={token}; Path=/; Max-Age={SESSION_DAYS * 86400}; SameSite=Lax; HttpOnly{secure}')]

    def same_origin(self):
        origin = self.headers.get('Origin')
        return not origin or urlsplit(origin).netloc == self.headers.get('Host')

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
        if path == '/api/players':  # on the internet, nobody gets a list of who plays here
            return self.send(200, {'players': [] if self.public else self.db.players(), 'current': self.player_id(), 'public': self.public})
        if path == '/api/live':
            return self.live()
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
        boot = {'player': player, 'data': self.db.data(player['id']) if player else {}, 'public': self.public}
        # `<` escaped so nothing in a name or a saved value can close the script tag
        tag = '<script>window.YS_SERVER=' + json.dumps(boot).replace('<', '\\u003c') + ';</script>\n'
        html = html.replace('<head>\n', '<head>\n' + tag, 1)
        self.send(200, html.encode('utf-8'), 'text/html; charset=utf-8')

    def live(self):
        game = (parse_qs(urlsplit(self.path).query).get('game') or [''])[0]
        key = self.headers.get('Sec-WebSocket-Key', '')
        if game not in LIVE_GAMES or self.headers.get('Upgrade', '').lower() != 'websocket' or not key:
            return self.fail(400, 'expected a WebSocket for a game that plays together')
        # only pages from this server (another site open in the same browser can't join in)
        if not self.same_origin():
            return self.fail(403, 'not from here')
        accept = base64.b64encode(hashlib.sha1((key + WS_GUID).encode()).digest()).decode()
        self.wfile.write(('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                          f'Sec-WebSocket-Accept: {accept}\r\n\r\n').encode())
        self.close_connection = True
        self.request.settimeout(LIVE_IDLE)
        ws = Ws(self.request, self.rfile)
        player = self.db.player(self.player_id())
        self.log_message('live %s: %s joined', game, player['name'] if player else 'a guest')
        try:
            LIVE.run(game, player, ws)
        finally:
            ws.close()
            self.log_message('live %s: %s left', game, player['name'] if player else 'a guest')

    def list_directory(self, path):
        self.send(404, b'Not found', 'text/plain; charset=utf-8')

    # ---- api ----
    def do_POST(self):
        path = urlsplit(self.path).path
        if not self.same_origin():  # only the arcade's own pages
            return self.fail(403, 'not from here')
        b = self.body()
        if not isinstance(b, dict):
            return self.fail(400, 'expected a JSON object')
        if path == '/api/data':
            pid, data = self.player_id(), clean_data(b.get('data'))
            if pid is None:
                return self.fail(401, 'Nobody is logged in.')
            if b.get('player') != pid:  # an old tab from before someone else logged in on this device: don't mix them up
                return self.fail(409, 'Someone else is logged in now.')
            if data is None:
                return self.fail(400, 'bad data')
            return self.send(200, {'ok': True}) if self.db.put(pid, data) else self.fail(404, 'no such player')
        if path == '/api/signup':  # a new player (bringing along whatever this browser had saved), logged in
            name, pw, given = clean_name(b.get('name')), clean_pw(b.get('password')), b.get('data')
            if not name:
                return self.fail(400, f'A name needs 1 to {NAME_MAX} letters.')
            if not pw:
                return self.fail(400, f'A password needs at least {PW_MIN} letters.')
            # what the browser had saved: keep what looks like ours, drop the rest
            data = {k: v for k, v in (given.items() if isinstance(given, dict) else ())
                    if clean_data({k: v}) is not None}
            data = dict(list(data.items())[:MAX_KEYS])
            try:
                pid = self.db.add(name, pw, data, self.most)
            except ValueError as e:
                return self.fail(409, str(e))
            return self.send(200, {'id': pid, 'name': name}, extra=self.set_session(self.db.login(pid)))
        if path == '/api/login':
            name, pw = clean_name(b.get('name')), b.get('password')
            if not name or not isinstance(pw, str) or len(pw) > PW_MAX:
                return self.fail(400, 'Type a name and a password.')
            keys = ('name:' + name.lower(), 'ip:' + self.client())
            wait = TRIES_LOG.wait(*keys)
            if wait:
                return self.fail(429, f'Too many wrong passwords. Try again in {max(1, round(wait / 60))} minute{"s" if wait > 90 else ""}.')
            row = self.db.find(name)
            if row and row[2] is None:  # from before passwords: whoever picks them first chooses one (not on the internet)
                if self.public:
                    return self.fail(403, f'{row[1]} needs a password first: ask a grown-up to run server.py --reset-password.')
                if not clean_pw(pw):
                    return self.fail(400, f'Choose a password for {row[1]}: at least {PW_MIN} letters.')
                self.db.set_pw(row[0], pw)
            elif not row or not check_pw(pw, row[2]):
                TRIES_LOG.wrong(*keys)
                return self.fail(401, 'That name and password don’t match.')
            TRIES_LOG.right(keys[0])
            old = self.token()
            if old:
                self.db.logout(old)
            return self.send(200, {'id': row[0], 'name': row[1]}, extra=self.set_session(self.db.login(row[0])))
        if path == '/api/logout':
            if self.token():
                self.db.logout(self.token())
            return self.send(200, {'ok': True}, extra=self.set_session(None))
        if path == '/api/password':  # change your own (every other device gets logged out)
            pid, old, new = self.player_id(), b.get('old'), clean_pw(b.get('new'))
            if pid is None:
                return self.fail(401, 'Nobody is logged in.')
            if not new:
                return self.fail(400, f'A password needs at least {PW_MIN} letters.')
            keys = ('pid:%d' % pid, 'ip:' + self.client())
            if TRIES_LOG.wait(*keys):
                return self.fail(429, 'Too many wrong passwords. Try again in a few minutes.')
            with self.db.open() as c:
                stored = c.execute('SELECT pw FROM players WHERE id=?', (pid,)).fetchone()[0]
            if stored and not (isinstance(old, str) and check_pw(old, stored)):
                TRIES_LOG.wrong(*keys)
                return self.fail(401, 'The old password isn’t right.')
            self.db.set_pw(pid, new)
            return self.send(200, {'ok': True}, extra=self.set_session(self.db.login(pid)))
        self.fail(404, 'no such thing')

    def log_message(self, fmt, *args):
        sys.stderr.write('%s %s\n' % (self.address_string(), fmt % args))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--host', default='0.0.0.0', help='address to listen on (default: all)')
    ap.add_argument('--port', type=int, default=8000)
    ap.add_argument('--db', default=os.path.join(ROOT, 'data', 'arcade.db'), help='SQLite file (default: data/arcade.db)')
    ap.add_argument('--public', action='store_true', help='on the internet, behind an HTTPS proxy: no player list, secure cookies')
    ap.add_argument('--max-players', type=int, default=24, help='most players that can be made (default: 24)')
    ap.add_argument('--reset-password', metavar='NAME', help="set a player's password (asks for it), then quit")
    a = ap.parse_args()
    Handler.db = DB(a.db)
    if a.reset_password:
        row = Handler.db.find(a.reset_password)
        if not row:
            sys.exit(f'No player called {a.reset_password}.')
        pw = getpass.getpass(f'New password for {row[1]}: ')
        if not clean_pw(pw):
            sys.exit(f'A password needs {PW_MIN} to {PW_MAX} letters.')
        if getpass.getpass('Again: ') != pw:
            sys.exit('Those two were different.')
        Handler.db.set_pw(row[0], pw)
        return print(f'{row[1]} has a new password (and is logged out everywhere).')
    Handler.public, Handler.most = a.public, a.max_players
    httpd = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f'Yeet Spider Arcade on http://{a.host}:{a.port}/  (players in {a.db})', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
