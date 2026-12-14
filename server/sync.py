"""Private, revisioned storage for browser-encrypted BSharp profiles.

Run behind the same-origin reverse proxy. SQLite and its WAL belong on a
persistent local volume. No profile listing, cookies, or cross-origin API.
"""
import hashlib
from contextlib import contextmanager
import hmac
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import threading
import time
import access
import generation

MAX_BODY = 4 * 1024 * 1024
ID_PATTERN = re.compile(r'^/api/sync/([0-9a-f]{32})$')
OP_PATTERN = re.compile(r'^[A-Za-z0-9_-]{1,100}$')


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


@contextmanager
def connect(path):
    connection = sqlite3.connect(path, timeout=15)
    connection.row_factory = sqlite3.Row
    connection.execute('PRAGMA foreign_keys=ON')
    try:
        with connection:
            yield connection
    finally:
        connection.close()


def create_server(address, database, allowed_origin='https://bsharp.cromie.org', require_access=True):
    Path(database).parent.mkdir(parents=True, exist_ok=True)
    with connect(database) as db:
        db.execute('PRAGMA journal_mode=WAL')
        db.execute('CREATE TABLE IF NOT EXISTS profiles '
                   '(id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, revision INTEGER NOT NULL, '
                   'data TEXT NOT NULL, updated_at INTEGER NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS operations '
                   '(profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, '
                   'id TEXT NOT NULL, payload_hash TEXT NOT NULL, PRIMARY KEY(profile_id, id))')
    with connect(database) as db:
        access.initialize(db)
        generation.initialize(db)
    os.chmod(database, 0o600)
    creation_times = []
    creation_lock = threading.Lock()

    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'

        def log_message(self, *_args):
            # Never log pairing capabilities, profile identifiers, or payloads.
            pass

        def setup(self):
            super().setup()
            self.connection.settimeout(20)

        def reply(self, status, body, headers=None):
            data = json.dumps(body, separators=(',', ':')).encode()
            self.send_response(status)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('Connection', 'close')
            for name, value in (headers or {}).items(): self.send_header(name, value)
            self.end_headers()
            self.wfile.write(data)
            self.close_connection = True

        def json_body(self, limit=MAX_BODY):
            if self.headers.get('Transfer-Encoding'):
                raise ValueError('Unsupported transfer encoding')
            if self.headers.get_content_type() != 'application/json':
                raise ValueError('Expected JSON')
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= limit:
                raise ValueError('Invalid request size')
            raw = self.rfile.read(length)
            if len(raw) != length:
                raise ValueError('Incomplete request')
            body = json.loads(raw)
            if not isinstance(body, dict):
                raise ValueError('Expected object')
            return body

        def body(self):
            body = self.json_body()
            data = body.get('data')
            if not isinstance(data, str) or not 0 < len(data) <= MAX_BODY - 1024:
                raise ValueError('Invalid encrypted profile')
            return body

        def profile(self, db):
            match = ID_PATTERN.fullmatch(self.path)
            if not match:
                return None
            auth = self.headers.get('Authorization', '')
            token = auth[7:] if auth.startswith('Bearer ') else ''
            if not 20 <= len(token) <= 100:
                return None
            row = db.execute('SELECT * FROM profiles WHERE id=?', (match[1],)).fetchone()
            if require_access and not access.grant(db, access.device(db,self.headers), match[1]): return None
            if row and hmac.compare_digest(row['token_hash'], digest(token)):
                return row
            return None

        def state(self, row, **extra):
            return {'revision': row['revision'], 'data': row['data'], **extra}

        def dispatch(self, method):
            if self.headers.get('Origin') not in (None, allowed_origin):
                self.reply(403, {'error': 'Origin not allowed'})
                return
            try:
                with connect(database) as db:
                    if not require_access and self.path in ('/api/access/session','/api/access/check'):
                        self.reply(200, {'legacy':True,'account':True,'can_invite':False,'profiles':[]}); return
                    if access.handle(self,db,method,allowed_origin.startswith('https:')): return
                    if generation.handle(self,db,method,connect,database): return
                if method == 'GET' and self.path == '/api/health':
                    with connect(database) as db:
                        db.execute('SELECT 1 FROM profiles LIMIT 1').fetchone()
                    self.reply(200, {'ok': True, 'protocol': 1})
                    return
                with connect(database) as db:
                    current = access.device(db,self.headers)
                    if require_access and not access.admitted(db,current):
                        self.reply(401, {'error':'Scan an invitation QR and wait for approval.'}); return
                if method == 'POST' and self.path == '/api/sync':
                    if require_access and not current['account_id']:
                        self.reply(403, {'error':'An independent account is required to create a profile.'}); return
                    body = self.body()
                    with creation_lock:
                        now = time.time()
                        creation_times[:] = [t for t in creation_times if now - t < 3600]
                        if len(creation_times) >= 100:
                            self.reply(429, {'error': 'Please try pairing later'})
                            return
                        with connect(database) as db:
                            db.execute('BEGIN IMMEDIATE')
                            if db.execute('SELECT count(*) FROM profiles').fetchone()[0] >= 10000:
                                self.reply(503, {'error': 'Pairing capacity reached'})
                                return
                            identity, token = secrets.token_hex(16), secrets.token_urlsafe(32)
                            db.execute('INSERT INTO profiles VALUES (?, ?, 1, ?, ?)',
                                       (identity, digest(token), body['data'], int(now)))
                            if require_access: db.execute("INSERT INTO grants VALUES (?,?,'owner',1)",(identity,current['id']))
                        creation_times.append(now)
                    self.reply(201, {'id': identity, 'token': token, 'revision': 1})
                    return
                with connect(database) as db:
                    # Serialize read/check/write so two writers cannot accept the same revision.
                    if method in ('PUT', 'DELETE'):
                        db.execute('BEGIN IMMEDIATE')
                    row = self.profile(db)
                    if not row:
                        self.reply(404, {'error': 'Pairing not found'})
                        return
                    if method == 'GET':
                        self.reply(200, self.state(row))
                    elif method == 'DELETE':
                        if require_access and not access.grant(db,current,row['id'],owner=True):
                            self.reply(403, {'error':'Only the profile owner can delete shared progress.'}); return
                        db.execute('DELETE FROM requests WHERE profile_id=? OR invite_hash IN (SELECT code_hash FROM invitations WHERE profile_id=?)',(row['id'],row['id']))
                        for job in db.execute("SELECT id FROM ai_jobs WHERE profile_id=? AND kind IN ('image','speech')",(row['id'],)):
                            (Path(database).parent/'media'/f"{job['id']}.png").unlink(missing_ok=True)
                            (Path(database).parent/'media'/f"{job['id']}.wav").unlink(missing_ok=True)
                        db.execute('DELETE FROM profiles WHERE id=?', (row['id'],))
                        db.commit()
                        self.reply(200, {'removed': True})
                    elif method == 'PUT':
                        body = self.body()
                        revision, operation = body.get('revision'), body.get('operation')
                        if type(revision) is not int or revision < 1 or not isinstance(operation, str) or not OP_PATTERN.fullmatch(operation):
                            raise ValueError('Invalid revision or operation')
                        # Idempotency survives restart and later writes by another browser.
                        payload_hash = digest(json.dumps([revision, body['data']], separators=(',', ':')))
                        previous = db.execute('SELECT payload_hash FROM operations WHERE profile_id=? AND id=?',
                                              (row['id'], operation)).fetchone()
                        if previous:
                            if previous['payload_hash'] != payload_hash:
                                raise ValueError('Operation already used with different data')
                            self.reply(200, self.state(row, accepted=True))
                        elif revision != row['revision']:
                            self.reply(409, self.state(row, accepted=False))
                        else:
                            db.execute('UPDATE profiles SET revision=revision+1, data=?, updated_at=? WHERE id=?',
                                       (body['data'], int(time.time()), row['id']))
                            db.execute('INSERT INTO operations VALUES (?, ?, ?)',
                                       (row['id'], operation, payload_hash))
                            db.commit()
                            self.reply(200, {'revision': revision + 1, 'data': body['data'], 'accepted': True})
                    else:
                        self.reply(405, {'error': 'Method not allowed'})
            except (ValueError, UnicodeError, json.JSONDecodeError):
                self.reply(400, {'error': 'Invalid request'})
            except (sqlite3.Error, OSError):
                self.reply(503, {'error': 'Sync temporarily unavailable'})

        def do_GET(self):
            self.dispatch('GET')

        def do_POST(self):
            self.dispatch('POST')

        def do_PUT(self):
            self.dispatch('PUT')

        def do_DELETE(self):
            self.dispatch('DELETE')

    return ThreadingHTTPServer(address, Handler)


if __name__ == '__main__':
    os.umask(0o077)
    create_server(('0.0.0.0', int(os.environ.get('PORT', '8081'))),
                  os.environ.get('SYNC_DATABASE', '/data/sync.sqlite3'),
                  os.environ.get('APP_ORIGIN', 'https://bsharp.cromie.org'),
                  require_access=os.environ.get('BSHARP_REQUIRE_ACCESS','1') != '0').serve_forever()
