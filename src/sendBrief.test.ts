import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { SongOrder } from './types';
import { sendBriefEmail } from './sendBrief';

const order: SongOrder = {
  genre: 'Acoustic',
  occasion: 'Wedding',
  forWhom: 'Emma',
  story: 'Our first dance under the stars',
};

beforeEach(() => {
  vi.unstubAllGlobals();
});

describe('sendBriefEmail', () => {
  it('posts the brief to our own endpoint with the order reference', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);

    sendBriefEmail(order, 'premium', 'MC-TEST1');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/brief');
    expect(init.method).toBe('POST');
    expect(init.keepalive).toBe(true);
    expect(JSON.parse(init.body)).toEqual({ reference: 'MC-TEST1', tier: 'premium', ...order });
  });

  it('swallows network failures without throwing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    expect(() => sendBriefEmail(order, 'standard', 'MC-TEST3')).not.toThrow();
    // Let the rejected promise settle to prove the catch handles it.
    await Promise.resolve();
  });
});
