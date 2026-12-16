import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
const root = new URL('.', import.meta.url).pathname;
const types = { '.js':'text/javascript','.mjs':'text/javascript','.html':'text/html','.json':'application/json','.wav':'audio/wav','.wasm':'application/wasm','.gz':'application/gzip' };
export function serve(port = 8766) {
  const map = (u) => u.startsWith('/models/') ? path.join(root, u) : path.join(root, 'dist', u);
  const s = http.createServer((req, res) => {
    const p = map(decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(root) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': types[path.extname(p)] ?? 'application/octet-stream',
      'cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp','cross-origin-resource-policy':'same-origin' });
    fs.createReadStream(p).pipe(res);
  });
  return new Promise(r => s.listen(port, () => r(s)));
}
if (process.argv[1] === new URL(import.meta.url).pathname) { await serve(); console.log('serving'); }
