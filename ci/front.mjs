// In front of the test copy, as Cloudflare stands in front of the shop: https with HTTP/2. On the second port it also
// puts Google's container at the top of every page, as Cloudflare's tag gateway does on the live shop.
import http2 from 'node:http2'; import http from 'node:http'; import { readFileSync } from 'node:fs'; import zlib from 'node:zlib';
const tls = { key: readFileSync('/tmp/k.pem'), cert: readFileSync('/tmp/c.pem'), allowHTTP1: true };
const GATEWAY = `<script>(function(w,d,s,l){w[l]=w[l]||[];(function(){w[l].push(arguments);})('set','developer_id.dY2E1Nz',true);var f=d.getElementsByTagName(s)[0],j=d.createElement(s);j.async=true;j.src='https://www.googletagmanager.com/gtm.js?id=GTM-T6WG27D3';f.parentNode.insertBefore(j,f);})(window,document,'script','dataLayer');</script>`;
for (const [port, add] of [[8443, false], [8444, true]]) http2.createSecureServer(tls, (q, r) => {
  const headers = Object.fromEntries(Object.entries(q.headers).filter(([k]) => !k.startsWith(':') && k !== 'connection')); headers.host = '127.0.0.1'; const page = /text\/html/.test(headers.accept || '') ; if (add && page) headers['accept-encoding'] = 'identity';
  const up = http.request({ host: '127.0.0.1', port: 80, path: q.url, method: q.method, headers }, (a) => {
    const h = Object.fromEntries(Object.entries(a.headers).filter(([k]) => !['connection', 'transfer-encoding', 'keep-alive', 'upgrade', 'strict-transport-security'].includes(k)));
    if (add && /text\/html/.test(h['content-type'] || '')) { const b = []; a.on('data', (x) => b.push(x)); a.on('end', () => { const t = zlib.gzipSync(Buffer.concat(b).toString().replace(/<head[^>]*>/, (m) => m + GATEWAY)); delete h['content-length']; h['content-encoding'] = 'gzip'; h['content-length'] = t.length; r.writeHead(a.statusCode, h); r.end(t); }); return; }
    r.writeHead(a.statusCode, h); a.pipe(r); });
  up.on('error', () => { r.writeHead(502); r.end(); }); q.pipe(up);
}).listen(port, '127.0.0.1', () => console.log('listening', port, add ? 'with the container' : ''));
