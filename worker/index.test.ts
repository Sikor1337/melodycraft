// @vitest-environment node
import { describe, it, expect, vi } from 'vitest';
import worker, { type Env } from './index';

const brief = {
  reference: 'MC-MIQ3K8Z2',
  tier: 'standard',
  genre: 'Pop',
  occasion: 'Birthday',
  forWhom: 'Dad',
  story: 'Fifty years young',
};

const setup = (overrides: Partial<Env> = {}) => {
  const send = vi.fn().mockResolvedValue({ messageId: 'test-1' });
  const assets = vi.fn().mockResolvedValue(new Response('static file'));
  const env: Env = {
    ASSETS: { fetch: assets },
    EMAIL: { send },
    BRIEF_FROM: 'orders@melodycraft.io',
    BRIEF_TO: 'inbox@example.com',
    ...overrides,
  };
  return { env, send, assets };
};

const post = (body: string, origin: string | null = 'https://melodycraft.io') =>
  new Request('https://melodycraft.io/api/brief', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(origin ? { Origin: origin } : {}) },
    body,
  });

describe('POST /api/brief', () => {
  it('emails a valid brief and answers 204', async () => {
    const { env, send } = setup();

    const res = await worker.fetch(post(JSON.stringify(brief)), env);

    expect(res.status).toBe(204);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0][0]).toMatchObject({
      from: 'orders@melodycraft.io',
      to: 'inbox@example.com',
      subject: 'New song order MC-MIQ3K8Z2 — Just the Song ($9.99)',
    });
  });

  it('accepts the www domain too', async () => {
    const { env, send } = setup();
    const res = await worker.fetch(post(JSON.stringify(brief), 'https://www.melodycraft.io'), env);
    expect(res.status).toBe(204);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('refuses a post from another site or without Origin', async () => {
    const { env, send } = setup();
    expect((await worker.fetch(post(JSON.stringify(brief), 'https://evil.example'), env)).status).toBe(403);
    expect((await worker.fetch(post(JSON.stringify(brief), null), env)).status).toBe(403);
    expect(send).not.toHaveBeenCalled();
  });

  it('allows only POST', async () => {
    const { env, send } = setup();
    const res = await worker.fetch(new Request('https://melodycraft.io/api/brief'), env);
    expect(res.status).toBe(405);
    expect(res.headers.get('Allow')).toBe('POST');
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects broken JSON and an invalid brief with 400', async () => {
    const { env, send } = setup();
    expect((await worker.fetch(post('{not json'), env)).status).toBe(400);
    const res = await worker.fetch(post(JSON.stringify({ ...brief, tier: 'gold' })), env);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: 'tier' });
    expect(send).not.toHaveBeenCalled();
  });

  it('rejects a body over 64 KiB with 413', async () => {
    const { env, send } = setup();
    const res = await worker.fetch(post(JSON.stringify({ ...brief, story: 'x'.repeat(70_000) })), env);
    expect(res.status).toBe(413);
    expect(send).not.toHaveBeenCalled();
  });

  it('answers 500 and sends nothing when the BRIEF_TO secret is missing', async () => {
    const { env, send } = setup({ BRIEF_TO: undefined });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await worker.fetch(post(JSON.stringify(brief)), env)).status).toBe(500);
    expect(send).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('answers 502 when Cloudflare refuses to send', async () => {
    const { env } = setup({ EMAIL: { send: vi.fn().mockRejectedValue(new Error('E_RECIPIENT_NOT_ALLOWED')) } });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect((await worker.fetch(post(JSON.stringify(brief)), env)).status).toBe(502);
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });
});

describe('other requests', () => {
  it('answers 404 for any other /api path', async () => {
    const { env, assets } = setup();
    expect((await worker.fetch(new Request('https://melodycraft.io/api/other'), env)).status).toBe(404);
    expect(assets).not.toHaveBeenCalled();
  });

  it('passes everything else to the static files', async () => {
    const { env, assets } = setup();
    const res = await worker.fetch(new Request('https://melodycraft.io/no-such-file.js'), env);
    expect(await res.text()).toBe('static file');
    expect(assets).toHaveBeenCalledTimes(1);
  });
});
