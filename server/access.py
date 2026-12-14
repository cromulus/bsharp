"""Device approvals and profile grants. QR requests never contain login/profile keys."""
from contextlib import closing
import hashlib
import json
import secrets
import time
from http.cookies import SimpleCookie

COOKIE = 'bsharp_device'

def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()

def initialize(db):
    db.executescript('''
    CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY, can_invite INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, account_id TEXT REFERENCES accounts(id), token_hash TEXT UNIQUE NOT NULL, label TEXT NOT NULL, public_key TEXT NOT NULL DEFAULT '', revoked INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS grants(profile_id TEXT NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, device_id TEXT NOT NULL REFERENCES devices(id), role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, PRIMARY KEY(profile_id,device_id));
    CREATE TABLE IF NOT EXISTS invitations(code_hash TEXT PRIMARY KEY, inviter TEXT NOT NULL REFERENCES devices(id), profile_id TEXT REFERENCES profiles(id) ON DELETE CASCADE, expires INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY, invite_hash TEXT NOT NULL REFERENCES invitations(code_hash), device_id TEXT NOT NULL REFERENCES devices(id), kind TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', envelope TEXT, created INTEGER NOT NULL, phrase TEXT NOT NULL, public_key TEXT NOT NULL DEFAULT '', profile_id TEXT);
    CREATE TABLE IF NOT EXISTS recovery(code_hash TEXT PRIMARY KEY, expires INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
    ''')
    if 'profile_id' not in [r[1] for r in db.execute('PRAGMA table_info(requests)')]:
        db.execute('ALTER TABLE requests ADD COLUMN profile_id TEXT')
    if 'public_key' not in [r[1] for r in db.execute('PRAGMA table_info(requests)')]:
        db.execute("ALTER TABLE requests ADD COLUMN public_key TEXT NOT NULL DEFAULT ''")

def recovery_code(database):
    import sqlite3
    # Only trusted CLI/deployment access can issue these; no public bootstrap route.
    with closing(sqlite3.connect(database)) as db:
        initialize(db)
        code=secrets.token_urlsafe(32)
        db.execute('INSERT INTO recovery VALUES (?, ?, 0)', (digest(code), int(time.time())+1800))
        db.commit()
    return code

def device(db, headers):
    try:
        cookie=SimpleCookie(); cookie.load(headers.get('Cookie',''))
        token=cookie[COOKIE].value if COOKIE in cookie else ''
    except Exception:
        return None
    return db.execute('SELECT d.*, COALESCE(a.can_invite,0) can_invite FROM devices d LEFT JOIN accounts a ON a.id=d.account_id WHERE token_hash=? AND revoked=0 AND expires>?', (digest(token),int(time.time()))).fetchone()

def admitted(db,d):
    return d and (d['account_id'] is not None or db.execute('SELECT 1 FROM grants WHERE device_id=? AND active=1',(d['id'],)).fetchone())

def grant(db,d,profile,owner=False):
    if not d: return False
    row=db.execute('SELECT role FROM grants WHERE device_id=? AND profile_id=? AND active=1',(d['id'],profile)).fetchone()
    return bool(row and (not owner or row['role']=='owner'))

def create_device(db,label,public_key='',account=None):
    token=secrets.token_urlsafe(32); identity=secrets.token_hex(16)
    db.execute('INSERT INTO devices(id,account_id,token_hash,label,public_key,expires) VALUES (?,?,?,?,?,?)',(identity,account,digest(token),label,public_key,int(time.time())+90*86400))
    return identity,token

def cookie(token,secure):
    return f'{COOKIE}={token}; HttpOnly; Path=/; SameSite=Strict; Max-Age=7776000'+('; Secure' if secure else '')

def require(condition,code=403,message='Access is not approved.'):
    if not condition: raise AccessError(code,message)

class AccessError(Exception):
    def __init__(self,status,message): self.status,self.message=status,message

def label(body):
    value=body.get('label','This device')
    require(isinstance(value,str) and 1<=len(value.strip())<=80,400,'Choose a device name of 1–80 characters.')
    return value.strip()

def handle(h,db,method,secure):
    """Return True when the access endpoint was handled. Writes are serialized."""
    path=h.path
    if not path.startswith('/api/access/'): return False
    if method!='GET': db.execute('BEGIN IMMEDIATE')
    d=device(db,h.headers)
    def reply(status,body,token=None):
        db.commit()
        h.reply(status,body,{'Set-Cookie':cookie(token,secure)} if token else None)
    try:
        if method=='POST' and path=='/api/access/recover':
            body=h.json_body(8192)
            code=body.get('code','')
            require(isinstance(code,str) and 20<=len(code)<=100)
            row=db.execute('SELECT * FROM recovery WHERE code_hash=? AND used=0 AND expires>?',(digest(code),int(time.time()))).fetchone()
            require(row is not None)
            db.execute("INSERT OR IGNORE INTO accounts VALUES ('owner',1)")
            identity,token=create_device(db,label(body),account='owner')
            # Restore owner grants, not grants to profiles owned by another family.
            db.execute("INSERT OR IGNORE INTO grants SELECT g.profile_id, ?, 'owner', 1 FROM grants g JOIN devices d ON d.id=g.device_id WHERE d.account_id='owner' AND g.role='owner'",(identity,))
            db.execute('UPDATE recovery SET used=1 WHERE code_hash=?',(digest(code),))
            reply(200,{'approved':True},token); return True
        if method=='POST' and path=='/api/access/request':
            body=h.json_body(8192); code=body.get('invite',''); kind=body.get('kind')
            require(isinstance(code,str) and len(code)<=100,400,'Invalid invitation.')
            inv=db.execute('SELECT i.*,d.revoked,a.can_invite FROM invitations i JOIN devices d ON d.id=i.inviter LEFT JOIN accounts a ON a.id=d.account_id WHERE code_hash=? AND active=1 AND i.expires>?',(digest(code),int(time.time()))).fetchone()
            require(inv and not inv['revoked'],404,'Invitation expired or unavailable.')
            require(kind in ('account','sync'),400,'Choose an account or profile sharing.')
            require((kind=='account' and inv['can_invite']) or (kind=='sync' and (inv['profile_id'] or inv['can_invite'])),403,'This QR does not offer that access.')
            require(db.execute("SELECT count(*) FROM requests WHERE invite_hash=? AND status='pending'",(digest(code),)).fetchone()[0]<20,429,'Please wait for pending invitations to be reviewed.')
            public=body.get('public_key','')
            require(isinstance(public,str) and 300<=len(public)<=1200,400,'Invalid device key.')
            identity,token=(d['id'],None) if admitted(db,d) else create_device(db,label(body),public)
            # An admitted device may also request another child; bind the supplied exchange key to this request's device.
            db.execute('UPDATE devices SET public_key=? WHERE id=?',(public,identity))
            request_id=secrets.token_hex(16); phrase=secrets.token_hex(3).upper()
            db.execute('INSERT INTO requests(id,invite_hash,device_id,kind,created,phrase,public_key,profile_id) VALUES(?,?,?,?,?,?,?,?)',(request_id,digest(code),identity,kind,int(time.time()),phrase,public,inv['profile_id'] if kind=='sync' else None))
            reply(201,{'id':request_id,'device_id':identity,'phrase':phrase,'status':'pending'},token); return True
        if method=='GET' and path.startswith('/api/access/request/'):
            identity=path.rsplit('/',1)[-1]
            r=db.execute('SELECT r.*,i.expires FROM requests r JOIN invitations i ON i.code_hash=r.invite_hash WHERE r.id=? AND r.device_id=?',(identity,d['id'] if d else '')).fetchone()
            require(r,404,'Request not found.')
            state='expired' if r['status']=='pending' and r['expires']<time.time() else r['status']
            reply(200,{'id':r['id'],'status':state,'kind':r['kind'],'profile_id':r['profile_id'],'envelope':r['envelope'] if state=='approved' else None,'phrase':r['phrase']}); return True
        require(admitted(db,d),401)
        if method=='GET' and path in ('/api/access/session','/api/access/check'):
            profiles=[dict(r) for r in db.execute('SELECT profile_id,role FROM grants WHERE device_id=? AND active=1',(d['id'],))]
            reply(200,{'device_id':d['id'],'account':d['account_id'] is not None,'can_invite':bool(d['can_invite']),'profiles':profiles}); return True
        if method=='POST' and path=='/api/access/invite':
            body=h.json_body(8192); profile=body.get('profile_id')
            require((profile is None and d['can_invite']) or (isinstance(profile,str) and grant(db,d,profile,owner=True)))
            code=secrets.token_urlsafe(32)
            db.execute('INSERT INTO invitations(code_hash,inviter,profile_id,expires) VALUES(?,?,?,?)',(digest(code),d['id'],profile,int(time.time())+86400))
            reply(201,{'code':code,'expires_in':86400,'account':bool(d['can_invite']),'sync':profile is not None}); return True
        if method=='GET' and path=='/api/access/requests':
            rows=[dict(r) for r in db.execute("SELECT r.id,r.kind,r.phrase,r.device_id,r.created,r.profile_id,d.label,r.public_key FROM requests r JOIN invitations i ON r.invite_hash=i.code_hash JOIN devices d ON d.id=r.device_id WHERE i.inviter=? AND r.status='pending' AND i.expires>? ORDER BY r.created",(d['id'],int(time.time())))]
            reply(200,{'requests':rows}); return True
        if method=='POST' and path.startswith('/api/access/request/'):
            body=h.json_body(8192); identity=path.rsplit('/',1)[-1]
            r=db.execute('SELECT r.*,i.expires,i.active FROM requests r JOIN invitations i ON i.code_hash=r.invite_hash WHERE r.id=? AND i.inviter=?',(identity,d['id'])).fetchone()
            require(r,404,'Request not found.')
            if r['status']!='pending': reply(200,{'status':r['status']}); return True
            require(r['expires']>time.time() and r['active'],410,'Invitation expired.')
            if body.get('approve') is not True:
                db.execute("UPDATE requests SET status='rejected' WHERE id=?",(identity,)); reply(200,{'status':'rejected'}); return True
            if r['kind']=='account':
                require(d['can_invite'])
                target=db.execute('SELECT account_id FROM devices WHERE id=?',(r['device_id'],)).fetchone()
                if not target['account_id']:
                    account=secrets.token_hex(16); db.execute('INSERT INTO accounts VALUES (?,0)',(account,)); db.execute('UPDATE devices SET account_id=? WHERE id=?',(account,r['device_id']))
                envelope=None
            else:
                profile=r['profile_id'] or body.get('profile_id')
                require(isinstance(profile,str) and grant(db,d,profile,owner=True))
                envelope=body.get('envelope'); require(isinstance(envelope,str) and 1<=len(envelope)<=4096,400,'Encrypted profile key required.')
                db.execute("INSERT INTO grants VALUES (?,?,'member',1) ON CONFLICT(profile_id,device_id) DO UPDATE SET active=1",(profile,r['device_id']))
                db.execute('UPDATE requests SET profile_id=? WHERE id=?',(profile,identity))
            db.execute("UPDATE requests SET status='approved',envelope=? WHERE id=?",(envelope,identity))
            reply(200,{'status':'approved'}); return True
        if method=='GET' and path=='/api/access/grants':
            rows=[dict(r) for r in db.execute("SELECT g.profile_id,g.device_id,g.role,d.label FROM grants g JOIN devices d ON d.id=g.device_id WHERE g.active=1 AND g.profile_id IN (SELECT profile_id FROM grants WHERE device_id=? AND role='owner' AND active=1)",(d['id'],))]
            reply(200,{'grants':rows}); return True
        if method=='POST' and path=='/api/access/revoke':
            body=h.json_body(8192); profile=body.get('profile_id'); target=body.get('device_id')
            require(grant(db,d,profile,owner=True) and target!=d['id'])
            db.execute('UPDATE grants SET active=0 WHERE profile_id=? AND device_id=?',(profile,target))
            reply(200,{'revoked':True}); return True
        if method=='POST' and path=='/api/access/claim':
            body=h.json_body(8192); profile=body.get('profile_id'); token=body.get('token','')
            require(d['account_id'] is not None and isinstance(token,str))
            row=db.execute('SELECT token_hash FROM profiles WHERE id=?',(profile,)).fetchone()
            require(row and secrets.compare_digest(row['token_hash'],digest(token)),404,'Profile unavailable.')
            owners=db.execute("SELECT 1 FROM grants WHERE profile_id=? AND role='owner'",(profile,)).fetchone()
            require(not owners or grant(db,d,profile,owner=True),403,'Ask the profile owner for a new QR.')
            db.execute("INSERT OR IGNORE INTO grants VALUES (?,?,'owner',1)",(profile,d['id']))
            reply(200,{'claimed':True}); return True
        reply(404,{'error':'Not found.'})
    except AccessError as error:
        db.rollback(); h.reply(error.status,{'error':error.message})
    return True
