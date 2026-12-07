import { Hono } from 'hono';
import type { Db } from '../db';
import { HC_HEADER, ingestHc, memberForKey } from '../lib/hc';

/**
 * POST /api/hc — Health Connect data from a phone (the "HC Webhook" app), with the person's key in X-Family-Key.
 * No session: the key says whose data it is. Answers quickly (the app retries on anything but 2xx).
 */
export function hcRoutes(db: Db) {
  const r = new Hono();
  r.post('/', async (c) => {
    const memberId = await memberForKey(db, c.req.header(HC_HEADER));
    if (!memberId) return c.json({ error: 'Unknown key' }, 401);
    const body = await c.req.json().catch(() => null);
    if (!body || typeof body !== 'object') return c.json({ error: 'Expected JSON' }, 400);
    return c.json({ ok: true, ...(await ingestHc(db, memberId, body as Record<string, unknown>)) });
  });
  return r;
}
