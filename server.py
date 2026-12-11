#!/usr/bin/env python3
"""Serve the arcade on the home network, with players.

    python3 server.py                     http://<this machine>:8000/ on every network it's on
    python3 server.py --port 8080 --db /path/to/arcade.db

Only the standard library. Serves the built pages in play/ and keeps each player's things (the outfit, the
My spiders shelf, best scores, settings: whatever the games put in YS.store) in a small SQLite file.

How it fits together:
  - Players have passwords. The front page asks you to log in (games/wardrobe/players.js): logging in (or making
    a new player) gives the browser a session cookie, ys_session. The cookie holds a random token; the database keeps
    only its SHA-256, and passwords only as scrypt hashes. Too many wrong passwords and logging in waits a few minutes.
  - Every page this serves gets that player's saved data put into it (window.YS_SERVER), so the games
    start up with it without waiting; engine/store.js sends changes back to POST /api/data.
  - Playing together (engine/net.js): a game that plays together opens a WebSocket to /api/live?game=<name>.
    Everyone in that game on this server shares one room. The server passes each spider's moves to the others
    and keeps the room's web strands for whoever joins later; one player's page, the host, runs the flies.

Nobody gets a list of who plays here: you log in by typing your name and password. On the home network (the
default) a player made before passwords existed can be given one by whoever logs in as them first. For the
internet, run it behind HTTPS (Caddy, a Cloudflare tunnel...) with --public: no claiming players without a
password, and the cookie only goes over HTTPS. One address can make 5 new players an hour.

Fly hunt recordings (opt-in, to teach the robot spiders; docs/ai-player-plan.md): a grown-up can switch them on
for a player on the account page. The fly hunt then sends what that player's spider senses and which controls they
use, nothing else, to POST /api/recordings, kept under data/recordings/<player id>/ (at most RECORD_CAP each).
A robot friend with a learned brain keeps lessons the same way (a take marked bot: its own senses and actions, who
steered, and treats), and so do the brains page's picks (two clips of a brain hunting, and which one the player
liked better: pick). GET /api/recordings (how much), /api/recordings/takes and /api/recordings/take?id= (your own, for training), and
POST /api/recordings/forget (delete them all). They never leave this machine. On by default at home; with --public
only if started with --recordings on.

Robot brains (the robot gym, play/trainer.html; shown on play/brains.html): GET /api/brains (yours), /api/brains/get?name=, POST /api/brains
{name, brain} (keep one, at most BRAINS_MAX) and /api/brains/forget {name}. Kept in data/brains/<player id>/.
Each brain may have snapshots from as it learned (the brain view's time-lapse): POST /api/brains/ckpt {name, i, ckpt}
after keeping it (keeping a brain again clears its old ones), GET /api/brains/ckpt?name=&i=; at most CKPT_MAX each,
the numbers squeezed to one byte each.

Forgotten password: a player can give a grown-up's email (optional; one email can be on several players).
"Forgot your password?" then emails a link that works once, for an hour. How it sends mail is in data/mail.json
(see deploy/mail.example.json); with no mail set up, or no email on the player, the link goes in the server log.
    python3 server.py --test-mail you@example.com     check the mail settings
    python3 server.py --reset-password NAME           set one by hand (asks for it)
"""
import argparse, base64, getpass, hashlib, hmac, json, math, os, queue, re, secrets, smtplib, socket, sqlite3, ssl, struct, sys, threading, time
from email.message import EmailMessage
from http import cookies
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit, unquote, parse_qs

ROOT = os.path.dirname(os.path.abspath(__file__))
PLAY = os.path.join(ROOT, 'play')
COOKIE = 'ys_session'
SESSION_DAYS = 365        # a device stays logged in this long (or until it logs out)
PW_MIN, PW_MAX = 6, 128
TRIES, TRIES_IP, TRIES_WINDOW = 6, 30, 300  # wrong passwords allowed per name, and per address, in that many seconds
SIGNUPS_PER_IP = (5, 3600)  # new players one address can make, in that many seconds
RESET_MINUTES = 60          # a forgot-password link works this long, once
EMAIL_RE = re.compile(r'^[^@\s<>"]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+$')
KEY_RE = re.compile(r'^ys[.\-][A-Za-z0-9._\-]{1,40}$')  # the names YS.store uses: ys.look.v1, ys-crossing-best...
MAX_BODY = 512 * 1024
MAX_VALUE = 128 * 1024
MAX_KEYS = 64
NAME_MAX = 20
LIVE_GAMES = ('climb',)     # games that play together
LIVE_MAX = 8                # spiders in one room
LIVE_MSG = 64 * 1024        # biggest message a page may send
LIVE_STRANDS = 240          # web strands a room keeps
LIVE_IDLE = 75              # seconds of silence before a page counts as gone (pages ping every 10)
LIVE_RELAY = ('s', 'flies', 'eat', 'fan')  # passed on as they are, marked with who sent them
LIVE_BOTS = 2               # robot spiders one page can bring (they count toward LIVE_MAX)
RECORD_CAP = 50 * 1024 * 1024  # fly hunt recordings one player can keep (bytes)
RECORD_TAKE = re.compile(r'^[a-z0-9]{8,32}$')
RECORD_WORD = re.compile(r'^[A-Za-z]{1,8}$')     # the only words a recording may hold: control names ('light', 'fan'...)
RECORD_B64 = re.compile(r'^[A-Za-z0-9+/=]*$')
BRAINS_MAX = 20             # learned robot brains one player can keep (each at most MAX_BODY)
CKPT_MAX = 24               # snapshots of each brain as it learned (each about a quarter of the brain's size)
BRAIN_NAME = re.compile(r'^[A-Za-z0-9][A-Za-z0-9 _-]{0,19}$')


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
                CREATE TABLE IF NOT EXISTS resets(
                    token TEXT PRIMARY KEY, player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
                    expires REAL NOT NULL);
                CREATE TABLE IF NOT EXISTS data(
                    player INTEGER NOT NULL REFERENCES players(id) ON DELETE CASCADE,
                    key TEXT NOT NULL, value TEXT NOT NULL, updated REAL NOT NULL,
                    PRIMARY KEY(player, key));''')
            if 'pw' not in [r[1] for r in c.execute('PRAGMA table_info(players)')]:
                c.execute('ALTER TABLE players ADD COLUMN pw TEXT')  # players from before passwords: NULL until they pick one
            if 'email' not in [r[1] for r in c.execute('PRAGMA table_info(players)')]:
                c.execute('ALTER TABLE players ADD COLUMN email TEXT')  # a grown-up's, for a forgotten password (optional)
            c.execute('DELETE FROM sessions WHERE expires < ?', (time.time(),))
            c.execute('DELETE FROM resets WHERE expires < ?', (time.time(),))

    def open(self):
        c = sqlite3.connect(self.path, timeout=10)
        c.execute('PRAGMA foreign_keys=ON')
        return Conn(c)

    def player(self, pid):
        if pid is None:
            return None
        with self.open() as c:
            r = c.execute('SELECT id, name, email FROM players WHERE id=?', (pid,)).fetchone()
        return {'id': r[0], 'name': r[1], 'email': r[2]} if r else None

    def data(self, pid):
        with self.open() as c:
            return dict(c.execute('SELECT key, value FROM data WHERE player=?', (pid,)).fetchall())

    def add(self, name, pw, email, data, most):
        with self.open() as c:
            if c.execute('SELECT COUNT(*) FROM players').fetchone()[0] >= most:
                raise ValueError('There are too many players already.')
            try:
                pid = c.execute('INSERT INTO players(name, created, pw, email) VALUES(?, ?, ?, ?)', (name, time.time(), hash_pw(pw), email)).lastrowid
            except sqlite3.IntegrityError:
                raise ValueError(f'There is already a player called {name}.')
            self._put(c, pid, data)
        return pid

    def find(self, name):
        """(id, name, password hash or None, email or None) for a name, any capitals, or None."""
        with self.open() as c:
            return c.execute('SELECT id, name, pw, email FROM players WHERE name=?', (name,)).fetchone()

    def set_email(self, pid, email):
        with self.open() as c:
            c.execute('UPDATE players SET email=? WHERE id=?', (email, pid))

    def new_reset(self, pid):
        """A forgot-password token for the player (only its hash is kept); any older one stops working."""
        token = secrets.token_urlsafe(32)
        with self.open() as c:
            c.execute('DELETE FROM resets WHERE player=?', (pid,))
            c.execute('INSERT INTO resets(token, player, expires) VALUES(?, ?, ?)', (token_hash(token), pid, time.time() + RESET_MINUTES * 60))
        return token

    def use_reset(self, token, pw):
        """Set the password with a forgot-password token: the player's (id, name), or None if it's wrong or old."""
        with self.open() as c:
            r = c.execute('SELECT r.player, p.name FROM resets r JOIN players p ON p.id=r.player WHERE r.token=? AND r.expires>?',
                          (token_hash(token), time.time())).fetchone()
            if not r:
                return None
            c.execute('DELETE FROM resets WHERE player=?', (r[0],))
        self.set_pw(r[0], pw)
        return r

    def set_pw(self, pid, pw):
        """A new password; every device logged in as them is logged out."""
        with self.open() as c:
            c.execute('UPDATE players SET pw=? WHERE id=?', (hash_pw(pw), pid))
            c.execute('DELETE FROM sessions WHERE player=?', (pid,))
            c.execute('DELETE FROM resets WHERE player=?', (pid,))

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
    """Counts things per key ('name:sam', 'ip:10.0.0.5'...): past a kind's limit within its window, wait.
    rules: {kind: (how many, seconds)}, kind being the key's part before the colon."""
    def __init__(self, rules):
        self.lock, self.seen, self.rules = threading.Lock(), {}, rules

    def _recent(self, key, now):
        t = [x for x in self.seen.get(key, ()) if now - x < self.rules[key.split(':')[0]][1]]
        if t:
            self.seen[key] = t
        else:
            self.seen.pop(key, None)
        return t

    def wait(self, *keys):
        """Seconds until another try is allowed (0: go ahead)."""
        now = time.time()
        with self.lock:
            out = 0
            for k in keys:
                n, window = self.rules[k.split(':')[0]]
                t = self._recent(k, now)
                if len(t) >= n:
                    out = max(out, int(window - (now - t[-n])) + 1)
            return out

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


FORGOTS = Tries({'name': (3, 3600), 'ip': (10, 3600)})  # forgot-password emails asked for
TRIES_LOG = Tries({'name': (TRIES, TRIES_WINDOW), 'pid': (TRIES, TRIES_WINDOW), 'ip': (TRIES_IP, TRIES_WINDOW)})  # wrong passwords
SIGNUPS = Tries({'ip': SIGNUPS_PER_IP})  # new players made from one address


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
class Recordings:
    """Fly hunt recordings: one folder a player, one file a take (a JSON line for each part the page sends), and
    index.json with each take's seconds. Only numbers, the control words and the senses (base64) get in."""

    KEYS = {'v', 'seed', 'layout', 'secs', 'frames', 'samples', 'end', 'part', 'take', 'bot', 'pick'}

    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()

    def _dir(self, pid):
        return os.path.join(self.path, str(int(pid)))

    @staticmethod
    def clean(v, depth=0):
        """v if it is only numbers, booleans, control words and lists of those (nested a little); else None"""
        if isinstance(v, bool) or v is None:
            return v
        if isinstance(v, (int, float)):
            return v if math.isfinite(v) else None
        if isinstance(v, str):
            return v if RECORD_WORD.match(v) else None
        if isinstance(v, list) and depth < 4:
            out = [Recordings.clean(x, depth + 1) for x in v]
            return out if all(x is not None or y is None for x, y in zip(out, v)) else None
        return None

    def take(self, b):
        """a part of a take, checked, as a JSON line; or None"""
        if not isinstance(b, dict) or set(b) - self.KEYS:
            return None
        take, part = b.get('take'), b.get('part')
        if not (isinstance(take, str) and RECORD_TAKE.match(take) and isinstance(part, int) and not isinstance(part, bool) and 0 <= part <= 100000):
            return None
        out = {'take': take, 'part': part}
        for k in ('v', 'seed', 'layout', 'secs'):
            if k in b:
                if not isinstance(b[k], (int, float)) or isinstance(b[k], bool) or not math.isfinite(b[k]):
                    return None
                out[k] = b[k]
        if 'bot' in b:  # a robot friend's lessons (recorder.js ClimbLessons), not the player's own spider
            if b['bot'] != 1 or isinstance(b['bot'], bool):
                return None
            out['bot'] = 1
        if 'pick' in b:  # two clips of a brain hunting and which one the player picked (the brains page): [which, first's n]
            pk = b['pick']
            if not (isinstance(pk, list) and len(pk) == 2 and all(isinstance(x, int) and not isinstance(x, bool) for x in pk)
                    and pk[0] in (0, 1, 2) and 0 <= pk[1] <= 100000 and b.get('bot') == 1):
                return None
            out['pick'] = pk
        if 'end' in b:
            if not (isinstance(b['end'], str) and RECORD_WORD.match(b['end'])):
                return None
            out['end'] = b['end']
        frames = self.clean(b.get('frames', []))
        if not isinstance(frames, list):
            return None
        out['frames'] = frames
        sm = b.get('samples')
        if sm is not None:
            if not (isinstance(sm, dict) and set(sm) <= {'n', 'senses', 'acts'} and isinstance(sm.get('n'), int)
                    and isinstance(sm.get('senses'), str) and RECORD_B64.match(sm['senses'])):
                return None
            acts = self.clean(sm.get('acts', []))
            if not isinstance(acts, list):
                return None
            out['samples'] = {'n': sm['n'], 'senses': sm['senses'], 'acts': acts}
        return out

    def _index(self, d):
        try:
            with open(os.path.join(d, 'index.json'), encoding='utf-8') as f:
                v = json.load(f)
            return v if isinstance(v, dict) else {}
        except (OSError, ValueError):
            return {}

    def size(self, pid):
        d = self._dir(pid)
        try:
            return sum(e.stat().st_size for e in os.scandir(d) if e.is_file())
        except OSError:
            return 0

    def add(self, pid, rec):
        """append a checked part; False when the player's recordings are full"""
        line = (json.dumps(rec, separators=(',', ':')) + '\n').encode()
        with self.lock:
            if self.size(pid) + len(line) > RECORD_CAP:
                return False
            d = self._dir(pid)
            os.makedirs(d, exist_ok=True)
            with open(os.path.join(d, rec['take'] + '.jsonl'), 'ab') as f:
                f.write(line)
            idx = self._index(d)
            idx[rec['take']] = round(idx.get(rec['take'], 0) + float(rec.get('secs', 0)), 2)
            tmp = os.path.join(d, 'index.json.tmp')
            with open(tmp, 'w', encoding='utf-8') as f:
                json.dump(idx, f)
            os.replace(tmp, os.path.join(d, 'index.json'))
        return True

    def summary(self, pid):
        with self.lock:
            idx = self._index(self._dir(pid))
            return {'takes': len(idx), 'minutes': round(sum(v for v in idx.values() if isinstance(v, (int, float))) / 60, 1),
                    'bytes': self.size(pid), 'cap': RECORD_CAP}

    def takes(self, pid):
        with self.lock:
            return [{'take': k, 'secs': v} for k, v in sorted(self._index(self._dir(pid)).items())]

    def read(self, pid, take):
        """a take's parts, as the JSON lines they were kept as; None if there's no such take"""
        if not (isinstance(take, str) and RECORD_TAKE.match(take)):
            return None
        try:
            with open(os.path.join(self._dir(pid), take + '.jsonl'), 'rb') as f:
                return f.read()
        except OSError:
            return None

    def forget(self, pid):
        d = self._dir(pid)
        with self.lock:
            if os.path.isdir(d):
                for e in os.scandir(d):
                    if e.is_file():
                        os.remove(e.path)
                os.rmdir(d)


class Brains:
    """Robot brains taught in the robot gym (engine/brain.js): one JSON file each, per player, named by the hex of
    its name. Only the brain's shape, its numbers (base64) and a few plain facts about it get in."""

    META = {'kind': str, 'act': str, 'senses': int, 'examples': int, 'epochs': int, 'from': str, 'saved': int,
            'memory': str, 'level': int, 'steps': int, 'std': list, 'lessons': int, 'rounds': int, 'picks': int,
            'curve': 'curve', 'grew': int}
    CURVE_MAX = 240  # numbers in a brain's curve: how its level went as it learned (the brains page's chart)

    def __init__(self, path):
        self.path = path
        self.lock = threading.Lock()

    def _dir(self, pid):
        return os.path.join(self.path, str(int(pid)))

    @staticmethod
    def _file(d, name):
        return os.path.join(d, name.encode().hex() + '.json')

    def clean(self, b):
        """the brain if it is one, else None"""
        if not isinstance(b, dict) or set(b) - {'v', 'sizes', 'params', 'meta'} or b.get('v') != 1:
            return None
        sizes, params, meta = b.get('sizes'), b.get('params'), b.get('meta', {})
        if not (isinstance(sizes, list) and 2 <= len(sizes) <= 6 and all(isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= 1024 for n in sizes)):
            return None
        count = sum(sizes[i] * sizes[i + 1] + sizes[i + 1] for i in range(len(sizes) - 1))
        if not (isinstance(params, str) and RECORD_B64.match(params) and len(params) == 4 * math.ceil(4 * count / 3)):
            return None
        if not isinstance(meta, dict) or set(meta) - set(self.META):
            return None
        for k, v in meta.items():
            want = self.META[k]
            if want is int and not (isinstance(v, int) and not isinstance(v, bool) and 0 <= v < 2 ** 53):
                return None
            if want is str and not (isinstance(v, str) and re.match(r'^[a-z ]{0,120}$', v)):
                return None
            if want is list and not (isinstance(v, list) and len(v) <= 16 and all(
                    isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and -20 <= x <= 20 for x in v)):
                return None
            if want == 'curve' and not (isinstance(v, list) and len(v) <= self.CURVE_MAX and all(
                    isinstance(x, int) and not isinstance(x, bool) and 0 <= x < 10 ** 9 for x in v)):
                return None
        return {'v': 1, 'sizes': sizes, 'params': params, 'meta': meta}

    def put(self, pid, name, brain):
        """False when the player already keeps BRAINS_MAX (a brain of the same name is replaced)"""
        d = self._dir(pid)
        with self.lock:
            os.makedirs(d, exist_ok=True)
            f = self._file(d, name)
            if not os.path.exists(f) and len([e for e in os.scandir(d) if e.name.endswith('.json')]) >= BRAINS_MAX:
                return False
            brain = dict(brain, name=name)
            brain['meta'] = dict(brain['meta'], saved=int(time.time()))
            self._drop_ckpts(d, name)  # a new version: its snapshots come after
            with open(f + '.tmp', 'w', encoding='utf-8') as out:
                json.dump(brain, out, separators=(',', ':'))
            os.replace(f + '.tmp', f)
        return True

    @staticmethod
    def clean_ckpt(c):
        """a snapshot if it is one, else None: {v, sizes, q (int8 numbers, base64), scales (each layer's W and b), steps,
        skill, how}"""
        if not isinstance(c, dict) or set(c) != {'v', 'sizes', 'q', 'scales', 'steps', 'skill', 'how'} or c['v'] != 1:
            return None
        sizes = c['sizes']
        if not (isinstance(sizes, list) and 2 <= len(sizes) <= 6 and all(isinstance(n, int) and not isinstance(n, bool) and 1 <= n <= 1024 for n in sizes)):
            return None
        count = sum(sizes[i] * sizes[i + 1] + sizes[i + 1] for i in range(len(sizes) - 1))
        if not (isinstance(c['q'], str) and RECORD_B64.match(c['q']) and len(c['q']) == 4 * math.ceil(count / 3)):
            return None
        sc = c['scales']
        if not (isinstance(sc, list) and len(sc) == 2 * (len(sizes) - 1) and all(
                isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x) and 0 <= x <= 1e3 for x in sc)):
            return None
        if not all(isinstance(c[k], int) and not isinstance(c[k], bool) and 0 <= c[k] < 2 ** 53 for k in ('steps', 'skill', 'how')):
            return None
        return c

    def put_ckpt(self, pid, name, i, c):
        """False when there's no such brain"""
        d = self._dir(pid)
        with self.lock:
            f = self._file(d, name)
            if not os.path.exists(f):
                return False
            g = f[:-len('.json')] + f'.c{i}.ckpt'
            with open(g + '.tmp', 'w', encoding='utf-8') as out:
                json.dump(c, out, separators=(',', ':'))
            os.replace(g + '.tmp', g)
        return True

    def get_ckpt(self, pid, name, i):
        if not (isinstance(name, str) and BRAIN_NAME.match(name)) or not (isinstance(i, int) and 0 <= i < CKPT_MAX):
            return None
        try:
            with open(self._file(self._dir(pid), name)[:-len('.json')] + f'.c{i}.ckpt', 'rb') as f:
                return f.read()
        except OSError:
            return None

    def _drop_ckpts(self, d, name):
        for i in range(CKPT_MAX):
            try:
                os.remove(self._file(d, name)[:-len('.json')] + f'.c{i}.ckpt')
            except OSError:
                pass

    def get(self, pid, name):
        if not (isinstance(name, str) and BRAIN_NAME.match(name)):
            return None
        try:
            with open(self._file(self._dir(pid), name), 'rb') as f:
                return f.read()
        except OSError:
            return None

    def list(self, pid):
        out = []
        with self.lock:
            try:
                files = [e.path for e in os.scandir(self._dir(pid)) if e.name.endswith('.json')]
            except OSError:
                return out
            for path in files:
                try:
                    with open(path, encoding='utf-8') as f:
                        b = json.load(f)
                    stem = path[:-len('.json')]
                    name = bytes.fromhex(os.path.basename(stem)).decode()  # the file's name is the one /get finds it by
                    if not BRAIN_NAME.match(name):
                        continue
                    ckpts = sum(1 for i in range(CKPT_MAX) if os.path.exists(stem + f'.c{i}.ckpt'))
                    out.append({'name': name, 'sizes': b['sizes'], 'meta': b.get('meta', {}), 'ckpts': ckpts})
                except (OSError, ValueError, KeyError, UnicodeDecodeError):
                    pass
        return sorted(out, key=lambda b: -b['meta'].get('saved', 0))

    def forget(self, pid, name):
        if isinstance(name, str) and BRAIN_NAME.match(name):
            with self.lock:
                try:
                    os.remove(self._file(self._dir(pid), name))
                except OSError:
                    pass
                self._drop_ckpts(self._dir(pid), name)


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
    """A web strand as the fly hunt makes them: {id, a, b, r, web}, plus fa/fb for an end glued to the fan, or None."""
    if not isinstance(s, dict) or not isinstance(s.get('id'), str) or not 0 < len(s['id']) <= 40:
        return None
    if not finite(s.get('a'), 3) or not finite(s.get('b'), 3) or not finite([s.get('r', 0)], 1) or not 0 < s['r'] <= 1:
        return None
    web = s.get('web')
    if web is not None and not (isinstance(web, str) and len(web) <= 40):
        return None
    out = {'id': s['id'], 'a': s['a'], 'b': s['b'], 'r': s['r'], 'web': web}
    for k in ('fa', 'fb'):
        if k in s and finite(s[k], 3):
            out[k] = s[k]
    return out


class Live:
    """The rooms. Everyone who opens the same game is in the same room; the host is the earliest one still looking
    at their page (a page in the background stops running, and the host's page runs the flies)."""
    def __init__(self):
        self.lock = threading.Lock()
        self.rooms = {}
        self.next = 1

    def _host(self, room):
        ps = sorted((p for p in room['peers'].values() if not p['bot']), key=lambda p: p['id'])  # robots never host
        here = [p for p in ps if not p['away']]
        return (here or ps)[0]['id'] if ps else None

    def _tell(self, room, msg, but=None):
        for p in room['peers'].values():
            if p['id'] != but and p['ws']:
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
                  'look': hi.get('look') if isinstance(hi.get('look'), dict) else None, 'away': bool(hi.get('away')), 'ws': ws, 'bot': None}
            self.next += 1
            room['peers'][me['id']] = me
            self._rehost(room)
            pub = lambda p: {'id': p['id'], 'name': p['name'], 'player': p['player'], 'look': p['look'], **({'bot': True, 'owner': p['owner']} if p['bot'] else {})}
            mine = {}  # this page's robot spiders: id -> peer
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
                        # a page speaks for its own robots ('as'), never for anyone else
                        a = m.get('as')
                        m['from'] = a if type(a) is int and a in mine else me['id']
                        m.pop('as', None)
                        to = m.get('to')
                        if to is not None:
                            p = room['peers'].get(to)
                            if p and p['ws']:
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
                    elif t == 'bot+':
                        # a robot spider joins, played by this page; the server names it, so it always shows as one
                        ref = m.get('ref') if isinstance(m.get('ref'), str) and len(m['ref']) <= 20 else None
                        if len(mine) >= LIVE_BOTS or len(room['peers']) >= LIVE_MAX:
                            ws.send({'t': 'bot', 'ref': ref, 'id': None})
                            continue
                        bot = {'id': self.next, 'name': '\U0001F916 ' + (clean_name(m.get('name')) or 'Robot'), 'player': None,
                               'look': m.get('look') if isinstance(m.get('look'), dict) else None, 'away': False, 'ws': None,
                               'bot': me['id'], 'owner': me['name']}
                        self.next += 1
                        room['peers'][bot['id']] = mine[bot['id']] = bot
                        ws.send({'t': 'bot', 'ref': ref, 'id': bot['id']})
                        self._tell(room, {'t': 'join', **pub(bot), 'host': room['host']}, but=me['id'])
                    elif t == 'bot-':
                        bot = mine.pop(m.get('id'), None) if type(m.get('id')) is int else None
                        if bot:
                            room['peers'].pop(bot['id'], None)
                            self._tell(room, {'t': 'leave', 'id': bot['id'], 'host': room['host']}, but=me['id'])
                    elif t == 'away':
                        me['away'] = bool(m.get('v'))
                        if self._rehost(room):
                            self._tell(room, {'t': 'host', 'host': room['host']})
                    # 'ping' and anything else: nothing to do (it just kept the connection alive)
        finally:
            with self.lock:
                room['peers'].pop(me['id'], None)
                for b in mine:  # a page's robots go home with it
                    room['peers'].pop(b, None)
                if not any(not p['bot'] for p in room['peers'].values()):
                    self.rooms.pop(game, None)  # everyone left: the next game starts with a clean kitchen
                else:
                    self._rehost(room)
                    for b in mine:
                        self._tell(room, {'t': 'leave', 'id': b, 'host': room['host']})
                    self._tell(room, {'t': 'leave', 'id': me['id'], 'host': room['host']})


LIVE = Live()


def clean_name(v):
    if not isinstance(v, str):
        return None
    v = ' '.join(''.join(ch for ch in v if ch.isprintable()).split())
    return v if 1 <= len(v) <= NAME_MAX else None


def clean_email(v):
    """A tidy email, '' for none, or None if it doesn't look like one."""
    if not isinstance(v, str):
        return None
    v = v.strip()
    return '' if not v else v if len(v) <= 254 and EMAIL_RE.match(v) else None


class Mail:
    """Sends the forgot-password emails, as data/mail.json says. Without it (or without an email on the player)
    the link is written to the server log, for a grown-up to pass on."""
    def __init__(self, path):
        self.cfg = {}
        if os.path.isfile(path):
            with open(path, encoding='utf-8') as f:
                self.cfg = json.load(f)
        self.smtp = self.cfg.get('smtp') or None
        self.url = (self.cfg.get('url') or '').rstrip('/')

    def send(self, to, subject, text):
        """Raises if it can't."""
        s = self.smtp
        msg = EmailMessage()
        msg['From'], msg['To'], msg['Subject'] = s.get('from') or s['user'], to, subject
        msg.set_content(text)
        port, security = int(s.get('port', 587)), s.get('security', 'starttls')  # starttls (587), ssl (465), none
        ctx = ssl.create_default_context()
        if security == 'ssl':
            box = smtplib.SMTP_SSL(s['host'], port, context=ctx, timeout=20)
        else:
            box = smtplib.SMTP(s['host'], port, timeout=20)
        with box:
            if security == 'starttls':
                box.starttls(context=ctx)
            if s.get('user'):
                box.login(s['user'], s['password'])
            box.send_message(msg)

    def reset_link(self, name, email, link):
        """Off the request's thread, so how long the answer takes says nothing about who has an email."""
        def go():
            if self.smtp and email:
                try:
                    self.send(email, 'Yeet Spider Arcade: a new password for ' + name,
                              f'Someone asked for a new password for {name} on the Yeet Spider Arcade.\n\n'
                              f'To choose one, open this link within {RESET_MINUTES} minutes (it works once):\n\n{link}\n\n'
                              'If that wasn\'t you, you can ignore this email: the old password still works.\n')
                    sys.stderr.write(f'forgot password: emailed a link for {name}\n')
                    return
                except Exception as e:  # noqa: BLE001 - any mail trouble: fall back to the log
                    sys.stderr.write(f'forgot password: could not email {name}\'s grown-up ({e})\n')
            sys.stderr.write(f'forgot password: {name}' + ('' if email else ' (no email)') + f': {link}\n')
        threading.Thread(target=go, daemon=True).start()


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
    most = 1000  # --max-players
    mail = None  # Mail, set in main
    recordings = None  # Recordings, or None when they are off
    brains = None  # Brains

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
        if path == '/api/live':
            return self.live()
        if path in ('/api/brains', '/api/brains/get', '/api/brains/ckpt'):  # your own robot brains: the list, one, a snapshot
            pid = self.player_id()
            if pid is None:
                return self.fail(401, 'Nobody is logged in.')
            if path.endswith('/ckpt'):
                q = parse_qs(urlsplit(self.path).query)
                i = (q.get('i') or [''])[0]
                body = self.brains.get_ckpt(pid, (q.get('name') or [''])[0], int(i) if i.isdigit() and len(i) < 4 else -1)
                return self.send(200, body) if body is not None else self.fail(404, 'no such snapshot')
            if path.endswith('/get'):
                body = self.brains.get(pid, (parse_qs(urlsplit(self.path).query).get('name') or [''])[0])
                return self.send(200, body) if body is not None else self.fail(404, 'no such brain')
            return self.send(200, {'brains': self.brains.list(pid), 'max': BRAINS_MAX})
        if path in ('/api/recordings', '/api/recordings/takes', '/api/recordings/take'):  # your own, only
            pid = self.player_id()
            if pid is None:
                return self.fail(401, 'Nobody is logged in.')
            if not self.recordings:
                return self.fail(403, 'Recordings are off on this arcade.')
            if path.endswith('/takes'):
                return self.send(200, {'takes': self.recordings.takes(pid)})
            if path.endswith('/take'):
                body = self.recordings.read(pid, (parse_qs(urlsplit(self.path).query).get('id') or [''])[0])
                return self.send(200, body, 'application/x-ndjson') if body is not None else self.fail(404, 'no such take')
            return self.send(200, self.recordings.summary(pid))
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
        boot = {'player': player, 'data': self.db.data(player['id']) if player else {}, 'public': self.public, 'recordings': bool(self.recordings)}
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
            email = clean_email(b.get('email', ''))
            if not name:
                return self.fail(400, f'A name needs 1 to {NAME_MAX} letters.')
            if not pw:
                return self.fail(400, f'A password needs at least {PW_MIN} letters.')
            if email is None:
                return self.fail(400, 'That email doesn’t look right.')
            # what the browser had saved: keep what looks like ours, drop the rest
            data = {k: v for k, v in (given.items() if isinstance(given, dict) else ())
                    if clean_data({k: v}) is not None}
            data = dict(list(data.items())[:MAX_KEYS])
            wait = SIGNUPS.wait('ip:' + self.client())
            if wait:
                return self.fail(429, f'Lots of new players from here lately. Try again in {max(1, round(wait / 60))} minutes.')
            try:
                pid = self.db.add(name, pw, email or None, data, self.most)
            except ValueError as e:
                return self.fail(409, str(e))
            SIGNUPS.wrong('ip:' + self.client())  # (counts it)
            old = self.token()
            if old:
                self.db.logout(old)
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
        if path == '/api/forgot':  # email a link to choose a new password (the same answer whoever it is)
            name = clean_name(b.get('name'))
            if not name:
                return self.fail(400, 'Type your name.')
            keys = ('name:' + name.lower(), 'ip:' + self.client())
            if FORGOTS.wait(*keys):
                return self.fail(429, 'A link was sent not long ago. Look for that email, or try again later.')
            FORGOTS.wrong(*keys)
            row = self.db.find(name)
            if row and row[2] is not None:  # (a player with no password yet just logs in and chooses one)
                base = self.mail.url or ('' if self.public else 'http://' + self.headers.get('Host', ''))
                if base:  # on the internet the link's address comes from mail.json, never from the request
                    self.mail.reset_link(row[1], row[3], f'{base}/#reset={self.db.new_reset(row[0])}')
                else:
                    self.log_message('forgot password: set "url" in the mail settings so links can be made')
            return self.send(200, {'ok': True})
        if path == '/api/reset':  # choose a new password with the emailed link; logs in
            token, pw = b.get('token'), clean_pw(b.get('password'))
            if not pw:
                return self.fail(400, f'A password needs at least {PW_MIN} letters.')
            if not isinstance(token, str) or len(token) > 100 or TRIES_LOG.wait('ip:' + self.client()):
                return self.fail(400, 'That link doesn’t work any more. Ask for a new one.')
            r = self.db.use_reset(token, pw)
            if not r:
                TRIES_LOG.wrong('ip:' + self.client())
                return self.fail(400, 'That link doesn’t work any more. Ask for a new one.')
            return self.send(200, {'id': r[0], 'name': r[1]}, extra=self.set_session(self.db.login(r[0])))
        if path == '/api/email':  # set (or clear) your grown-up's email: needs your password
            pid, pw, email = self.player_id(), b.get('password'), clean_email(b.get('email', ''))
            if pid is None:
                return self.fail(401, 'Nobody is logged in.')
            if email is None:
                return self.fail(400, 'That email doesn’t look right.')
            keys = ('pid:%d' % pid, 'ip:' + self.client())
            if TRIES_LOG.wait(*keys):
                return self.fail(429, 'Too many wrong passwords. Try again in a few minutes.')
            with self.db.open() as c:
                stored = c.execute('SELECT pw FROM players WHERE id=?', (pid,)).fetchone()[0]
            if not (isinstance(pw, str) and check_pw(pw, stored)):
                TRIES_LOG.wrong(*keys)
                return self.fail(401, 'The password isn’t right.')
            self.db.set_email(pid, email or None)
            return self.send(200, {'ok': True, 'email': email or None})
        if path in ('/api/brains', '/api/brains/forget', '/api/brains/ckpt'):  # keep a robot brain (replacing one of the same name), delete one, or add a snapshot
            pid = self.player_id()
            if pid is None:
                return self.fail(401, 'Nobody is logged in.')
            name = b.get('name')
            if not (isinstance(name, str) and BRAIN_NAME.match(name)):
                return self.fail(400, 'A brain needs a name: up to 20 letters, numbers, spaces, - or _.')
            if path.endswith('/forget'):
                self.brains.forget(pid, name)
                return self.send(200, {'ok': True})
            if b.get('player') != pid:
                return self.fail(409, 'Someone else is logged in now.')
            if path.endswith('/ckpt'):
                i, c = b.get('i'), self.brains.clean_ckpt(b.get('ckpt'))
                if not (isinstance(i, int) and not isinstance(i, bool) and 0 <= i < CKPT_MAX) or c is None:
                    return self.fail(400, 'That isn’t a snapshot.')
                return self.send(200, {'ok': True}) if self.brains.put_ckpt(pid, name, i, c) else self.fail(404, 'no such brain')
            brain = self.brains.clean(b.get('brain'))
            if brain is None:
                return self.fail(400, 'That isn’t a brain.')
            if not self.brains.put(pid, name, brain):
                return self.fail(507, f'You keep {BRAINS_MAX} brains already: delete one first.')
            return self.send(200, {'ok': True})
        if path in ('/api/recordings', '/api/recordings/forget'):  # fly hunt recordings: add a part, or delete them all
            pid = self.player_id()
            if pid is None:
                return self.fail(401, 'Nobody is logged in.')
            if not self.recordings:
                return self.fail(403, 'Recordings are off on this arcade.')
            if path.endswith('/forget'):
                self.recordings.forget(pid)
                return self.send(200, {'ok': True})
            if b.get('player') != pid:
                return self.fail(409, 'Someone else is logged in now.')
            rec = self.recordings.take({k: v for k, v in b.items() if k != 'player'})
            if rec is None:
                return self.fail(400, 'bad recording')
            if not self.recordings.add(pid, rec):
                return self.fail(507, 'Your recordings are full.')
            return self.send(200, {'ok': True})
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
    ap.add_argument('--public', action='store_true', help='on the internet, behind an HTTPS proxy: secure cookies, no claiming players without a password')
    ap.add_argument('--max-players', type=int, default=1000, help='most players that can be made (default: 1000)')
    ap.add_argument('--reset-password', metavar='NAME', help="set a player's password (asks for it), then quit")
    ap.add_argument('--mail', default=os.path.join(ROOT, 'data', 'mail.json'), help='mail settings (default: data/mail.json)')
    ap.add_argument('--test-mail', metavar='EMAIL', help='send a test email with the mail settings, then quit')
    ap.add_argument('--recordings', choices=('auto', 'on', 'off'), default='auto',
                    help='fly hunt recordings players can switch on (auto: on at home, off with --public)')
    a = ap.parse_args()
    Handler.db = DB(a.db)
    Handler.mail = Mail(a.mail)
    if a.test_mail:
        if not Handler.mail.smtp:
            sys.exit(f'No "smtp" settings in {a.mail} (see deploy/mail.example.json).')
        Handler.mail.send(a.test_mail, 'Yeet Spider Arcade: test email', 'The arcade can send email. Forgot-password links will arrive like this.\n')
        return print(f'Sent a test email to {a.test_mail}.')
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
    Handler.brains = Brains(os.path.join(os.path.dirname(os.path.abspath(a.db)), 'brains'))
    if a.recordings == 'on' or (a.recordings == 'auto' and not a.public):
        Handler.recordings = Recordings(os.path.join(os.path.dirname(os.path.abspath(a.db)), 'recordings'))
    httpd = ThreadingHTTPServer((a.host, a.port), Handler)
    print(f'Yeet Spider Arcade on http://{a.host}:{a.port}/  (players in {a.db}; forgot-password links '
          + ('by email' if Handler.mail.smtp else 'in this log') + ')', flush=True)
    if a.public and not Handler.mail.url:
        print(f'  Set "url" in {a.mail} (the arcade\'s https:// address) so forgot-password links can be made.', flush=True)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == '__main__':
    main()
