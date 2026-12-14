// Local verification server: static assets plus the real sync HTTP service.
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname } from 'node:path';
import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const root = resolve(import.meta.dirname, '..');
const gated=process.env.BSHARP_REQUIRE_ACCESS==='1';
const temporary = await mkdtemp(resolve(tmpdir(), 'bsharp-sync-test-'));
const backend = spawn('python3', [resolve(root, 'server/sync.py')], { env: {
    ...process.env, PORT: '8081', APP_ORIGIN: 'http://localhost:8080', SYNC_DATABASE: process.env.BSHARP_TEST_DB ?? resolve(temporary, 'sync.sqlite3'), BSHARP_REQUIRE_ACCESS: gated?'1':'0',
}, stdio: 'inherit' });
const mime = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };
const server = http.createServer(async (req, res) => {
    if (req.url.startsWith('/api/')) {
        const proxy = http.request({ hostname: '127.0.0.1', port: 8081, path: req.url, method: req.method, headers: req.headers }, upstream => {
            res.writeHead(upstream.statusCode, upstream.headers); upstream.pipe(res);
        });
        proxy.on('error', () => { res.writeHead(503); res.end(); });
        req.pipe(proxy);
        return;
    }
    try {
        const pathname=new URL(req.url,'http://localhost').pathname;
        if(gated && !['/access.html','/access.js','/sw.js'].includes(pathname)) {
            const check=await fetch('http://127.0.0.1:8081/api/access/check',{headers:{cookie:req.headers.cookie??''}});
            if(!check.ok){res.writeHead(302,{Location:'/access.html'});res.end();return;}
        }
        let path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
        if (path === '/') path = '/index.html';
        const file = resolve(root, 'dist', '.' + path);
        if (!file.startsWith(resolve(root, 'dist') + '/')) throw new Error('Invalid path');
        const data = await readFile(file);
        res.writeHead(200, { 'Content-Type': mime[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', 'Content-Length': data.length });
        res.end(data);
    } catch { res.writeHead(404); res.end(); }
});
server.listen(8080, '0.0.0.0');
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => { backend.kill(); server.close(() => process.exit()); });
backend.on('exit', () => server.close(() => process.exit()));
