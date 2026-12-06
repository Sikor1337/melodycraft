/**
 * The melodycraft Worker. Cloudflare serves the static site from dist/ without this code; it runs
 * first only for /api/* (wrangler.jsonc, assets.run_worker_first), and for requests that match no
 * file, which go straight back to the static files.
 *
 * One endpoint: POST /api/brief emails the customer's song brief to our inbox through Cloudflare
 * Email Routing (`send_email` binding EMAIL), the same way the plumber site sends its contact form.
 * The recipient is the secret BRIEF_TO, kept out of this public repo:
 *   npx wrangler secret put BRIEF_TO
 * It must be a verified destination address in Email Routing; sending to one is free
 * (Cloudflare Email Service docs, "Limits" and "Pricing", read 06.12.2026).
 */
import { ALLOWED_ORIGINS, MAX_BODY_BYTES, composeBriefEmail, parseBrief, type BriefEmail } from './brief';

export interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  EMAIL: { send(message: BriefEmail): Promise<unknown> };
  /** Sender address on our domain (wrangler.jsonc, vars). */
  BRIEF_FROM: string;
  /** Our inbox (secret). */
  BRIEF_TO?: string;
}

const reply = (status: number, error?: string): Response =>
  error
    ? new Response(JSON.stringify({ error }), {
        status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
      })
    : new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

export const handleBrief = async (request: Request, env: Env): Promise<Response> => {
  if (request.method !== 'POST') {
    return new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } });
  }
  // Browsers send Origin with every POST, so a page on another site cannot post a brief here.
  if (!ALLOWED_ORIGINS.includes(request.headers.get('Origin') ?? '')) return reply(403, 'origin');
  if (Number(request.headers.get('Content-Length') ?? 0) > MAX_BODY_BYTES) return reply(413, 'too_large');
  const body = await request.text();
  if (new TextEncoder().encode(body).length > MAX_BODY_BYTES) return reply(413, 'too_large');

  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    return reply(400, 'json');
  }
  const parsed = parseBrief(data);
  if (!parsed.ok) return reply(400, parsed.error);

  if (!env.BRIEF_TO) {
    console.error('brief not sent: the BRIEF_TO secret is not set');
    return reply(500, 'not_configured');
  }
  try {
    await env.EMAIL.send(composeBriefEmail(parsed.brief, env.BRIEF_FROM, env.BRIEF_TO));
  } catch (err) {
    const e = err as { code?: string; message?: string } | null;
    console.error('brief email failed', parsed.brief.reference, e?.code, e?.message);
    return reply(502, 'send_failed');
  }
  console.log('brief sent', parsed.brief.reference);
  return reply(204);
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/brief') return handleBrief(request, env);
    if (pathname.startsWith('/api/')) return reply(404, 'not_found');
    // No static file matched: answer as before, with the single-page app fallback.
    return env.ASSETS.fetch(request);
  },
};
