import { createServer, type IncomingMessage } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { ApiError, createCommand, registerCommand, tallyCommand, voteCommand, digest, key } from './protocol';
import { Store, publicOperation } from './store';

export function server(store: Store, token: string, origins: string[]) {
  if (token.length < 32) throw new Error('TX_SERVICE_TOKEN must have at least 32 characters');
  const buckets = new Map<string, { count: number; until: number }>();
  return createServer(async (req, res) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const isPublic = path.startsWith('/api/relay/');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Type', 'application/json');
    try {
      if (isPublic) {
        const origin = req.headers.origin;
        if (origin) {
          if (!origins.includes(origin)) throw new ApiError(403, 'ORIGIN_DENIED', 'Origin is not allowed');
          res.setHeader('Access-Control-Allow-Origin', origin);
          res.setHeader('Vary', 'Origin');
          res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
          res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        }
        if (req.headers.authorization || req.headers.cookie) throw new ApiError(400, 'ANONYMOUS_ONLY', 'Vote relay must be called without credentials');
        if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
        if (req.method === 'POST') {
          const now = Date.now();
          for (const [ip, bucket] of buckets) if (bucket.until < now) buckets.delete(ip);
          const ip = req.socket.remoteAddress ?? '';
          const bucket = buckets.get(ip) ?? { count: 0, until: now + 60000 };
          if (++bucket.count > 30 || buckets.size > 10000) throw new ApiError(429, 'RATE_LIMITED', 'Too many requests');
          buckets.set(ip, bucket);
        }
      } else if (path.startsWith('/internal/')) {
        const supplied = Buffer.from(req.headers.authorization ?? '');
        const expected = Buffer.from(`Bearer ${token}`);
        if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) throw new ApiError(401, 'UNAUTHORIZED', 'Service authentication required');
      }
      let body: unknown;
      if (req.method === 'POST') body = await readBody(req);
      let op;
      if (req.method === 'GET' && path === '/healthz') {
        res.end(JSON.stringify({ status: 'ok' })); return;
      } else if (req.method === 'POST' && path === '/internal/elections') {
        op = store.accept(digest(['internal', key(req.headers['idempotency-key'])]), createCommand(body));
      } else if (req.method === 'POST' && /^\/internal\/elections\/0x[0-9a-fA-F]{40}\/registrations$/.test(path)) {
        op = store.accept(digest(['internal', key(req.headers['idempotency-key'])]), registerCommand(path.split('/')[3]!, body));
      } else if (req.method === 'POST' && path === '/api/relay/votes') {
        const command = voteCommand(body);
        const proof = command.args[6];
        op = store.accept(digest(['vote', command.address, proof.nullifier]), command);
      } else if (req.method === 'POST' && path === '/api/relay/tallies') {
        const command = tallyCommand(body);
        op = store.accept(digest(['tally', command.address]), command);
      } else if (req.method === 'GET' && /^\/(internal\/operations|api\/relay\/(votes|tallies))\/[0-9a-f]{64}$/.test(path)) {
        op = store.get(path.split('/').at(-1)!);
        const kind = path.split('/')[3] === 'votes' ? 'vote' : 'tally';
        if (!op || (isPublic && op.command.kind !== kind)) throw new ApiError(404, 'NOT_FOUND', 'Operation not found');
      } else throw new ApiError(404, 'NOT_FOUND', 'Endpoint not found');
      res.statusCode = req.method === 'POST' && op.state !== 'confirmed' && op.state !== 'failed' ? 202 : 200;
      res.end(JSON.stringify(publicOperation(op)));
    } catch (error) {
      const e = error instanceof ApiError ? error : new ApiError(500, 'INTERNAL_ERROR', 'Request could not be processed');
      res.statusCode = e.status;
      res.end(JSON.stringify({ code: e.code, message: e.message }));
    }
  });
}
async function readBody(req: IncomingMessage): Promise<unknown> {
  if (!req.headers['content-type']?.startsWith('application/json')) throw new ApiError(415, 'MALFORMED', 'Content-Type must be application/json');
  const chunks: Buffer[] = []; let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > 131072) throw new ApiError(413, 'MALFORMED', 'Request body too large');
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new ApiError(400, 'MALFORMED', 'Invalid JSON'); }
}
