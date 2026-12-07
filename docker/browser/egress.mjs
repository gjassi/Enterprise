// Egress gate for the COSMOS Navigator browser container.
//
// The browser sits on a Docker network with no route out. This process is the
// only way through, and it has two jobs:
//   1. An HTTP proxy (:3128) the browser must use for every request. It resolves
//      each host itself, refuses loopback/private/link-local/etc. addresses, and
//      connects to the exact address it checked (so DNS rebinding can't sneak
//      a private address past the check).
//   2. A plain TCP relay (:9223 -> browser:9222) so the game server on the host
//      can reach Chromium's DevTools endpoint. Docker publishes it on 127.0.0.1.
import { BlockList, connect, createServer as createTcpServer, isIP } from 'node:net';
import { createServer, request } from 'node:http';
import { Resolver } from 'node:dns/promises';

// Docker's built-in DNS won't forward outside names for a container that is also
// on an internal network, so resolve through public DNS directly.
const resolver = new Resolver({ timeout: 4000, tries: 2 });
resolver.setServers((process.env.EGRESS_DNS ?? '1.1.1.1,9.9.9.9').split(',').map((x) => x.trim()));

/** IPv4 first (the Docker network may have no IPv6 route), then IPv6. */
async function lookupAll(host) {
  const v4 = await resolver.resolve4(host).catch(() => []);
  const v6 = await resolver.resolve6(host).catch(() => []);
  return [...v4, ...v6].map((address) => ({ address }));
}

const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) blocked.addSubnet(net, bits, 'ipv4');
for (const [net, bits] of [
  ['::', 128], ['::1', 128], ['fc00::', 7], ['fe80::', 10], ['fec0::', 10], ['ff00::', 8], ['2001:db8::', 32], ['64:ff9b::', 96],
]) blocked.addSubnet(net, bits, 'ipv6');

/** True for any address the browser must not reach (private, loopback, link-local, multicast, reserved). */
export function isBlockedAddress(addr) {
  const v = isIP(addr);
  if (v === 4) return blocked.check(addr, 'ipv4');
  if (v === 6) {
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(addr);
    if (mapped) return blocked.check(mapped[1], 'ipv4');
    return blocked.check(addr, 'ipv6');
  }
  return true;
}

/** Resolve a host and return the first allowed address, or null if every address is blocked. */
export async function resolveAllowed(host, resolve = lookupAll) {
  const h = host.replace(/^\[|\]$/g, '');
  const addrs = isIP(h) ? [{ address: h }] : await resolve(h);
  if (!addrs.length) throw new Error('not found');
  if (addrs.some((a) => isBlockedAddress(a.address))) return null;
  return addrs[0].address;
}

const page = (title, body) => `<!doctype html><meta charset="utf-8"><title>${title}</title>
<body style="background:#000;color:#33ff66;font:15px/1.5 monospace;padding:2em"><p>COSMOS NAVIGATOR // EGRESS GATE</p><p>${body}</p>`;
const clean = (h) => h.replace(/[<>&"]/g, '');
const NOT_FOUND_PAGE = (host) => page('Not found', `No route to <b>${clean(host)}</b>: that name could not be found on the outer net.`);
const BLOCK_PAGE = (host) => `<!doctype html><meta charset="utf-8"><title>Blocked</title>
<body style="background:#000;color:#33ff66;font:15px/1.5 monospace;padding:2em">
<p>COSMOS NAVIGATOR // EGRESS GATE</p><p>Route to <b>${host.replace(/[<>&"]/g, '')}</b> refused: local and private networks are sealed off from the remote node.</p>`;

function startProxy(port) {
  const server = createServer(async (req, res) => {
    // Plain-HTTP requests arrive with an absolute URL.
    let url;
    try { url = new URL(req.url); } catch { res.writeHead(400).end(); return; }
    if (url.protocol !== 'http:') { res.writeHead(400).end(); return; }
    let addr;
    try { addr = await resolveAllowed(url.hostname); } catch { res.writeHead(502, { 'content-type': 'text/html; charset=utf-8' }).end(NOT_FOUND_PAGE(url.hostname)); return; }
    if (!addr) { res.writeHead(403, { 'content-type': 'text/html; charset=utf-8' }).end(BLOCK_PAGE(url.hostname)); return; }
    const headers = { ...req.headers };
    delete headers['proxy-connection'];
    delete headers['proxy-authorization'];
    const up = request({ host: addr, port: url.port || 80, method: req.method, path: url.pathname + url.search, headers, servername: url.hostname }, (r) => {
      res.writeHead(r.statusCode ?? 502, r.headers);
      r.pipe(res);
    });
    up.on('error', () => { if (!res.headersSent) res.writeHead(502); res.end(); });
    req.on('error', () => up.destroy());
    req.pipe(up);
  });

  // HTTPS and WebSockets tunnel through CONNECT.
  server.on('connect', async (req, client, head) => {
    client.on('error', () => client.destroy());
    const m = /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(req.url ?? '');
    if (!m) { client.end('HTTP/1.1 400 Bad Request\r\n\r\n'); return; }
    let addr;
    try { addr = await resolveAllowed(m[1]); } catch { client.end('HTTP/1.1 502 Bad Gateway\r\n\r\n'); return; }
    if (!addr) { client.end('HTTP/1.1 403 Forbidden\r\n\r\n'); return; }
    const up = connect(Number(m[2]), addr, () => {
      client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
      if (head?.length) up.write(head);
      up.pipe(client);
      client.pipe(up);
    });
    up.on('error', () => client.destroy());
    client.on('close', () => up.destroy());
  });
  server.on('clientError', (_e, sock) => sock.destroy());
  server.listen(port, '0.0.0.0');
}

function startRelay(port, host, target) {
  createTcpServer((c) => {
    const up = connect(target, host);
    c.pipe(up).pipe(c);
    up.on('error', () => c.destroy());
    c.on('error', () => up.destroy());
  }).listen(port, '0.0.0.0');
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  startProxy(3128);
  startRelay(9223, process.env.BROWSER_HOST ?? 'browser', 9222);
  console.log('egress: proxy :3128, devtools relay :9223');
  for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(0));
}
