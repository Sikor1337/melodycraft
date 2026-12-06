// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { composeBriefEmail, parseBrief } from './brief';
import { sendBriefEmail } from '../src/sendBrief';

const valid = {
  reference: 'MC-MIQ3K8Z2',
  tier: 'premium',
  genre: 'Acoustic',
  occasion: 'Wedding',
  forWhom: 'Emma',
  story: 'Our first dance under the stars',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseBrief', () => {
  it('accepts the brief the site sends', () => {
    expect(parseBrief(valid)).toEqual({ ok: true, brief: valid });
  });

  it('accepts exactly what src/sendBrief.ts posts, with a reference made like CheckoutModal', () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetchMock);
    const ref = `MC-${Date.now().toString(36).toUpperCase()}`;
    const order = { genre: 'Pop', occasion: 'Birthday', forWhom: 'Dad', story: 'Fifty years young' };

    sendBriefEmail(order, 'signature', ref);

    const posted = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(parseBrief(posted)).toEqual({ ok: true, brief: { reference: ref, tier: 'signature', ...order } });
  });

  it('rejects a reference CheckoutModal would never make', () => {
    expect(parseBrief({ ...valid, reference: 'X-1' })).toEqual({ ok: false, error: 'reference' });
    expect(parseBrief({ ...valid, reference: 'MC-abc12' })).toEqual({ ok: false, error: 'reference' });
    expect(parseBrief({ ...valid, reference: undefined })).toEqual({ ok: false, error: 'reference' });
  });

  it('rejects an unknown plan', () => {
    expect(parseBrief({ ...valid, tier: 'gold' })).toEqual({ ok: false, error: 'tier' });
    expect(parseBrief({ ...valid, tier: 'toString' })).toEqual({ ok: false, error: 'tier' });
  });

  it('rejects other shapes, non-text fields and fields over the limit', () => {
    expect(parseBrief(null)).toEqual({ ok: false, error: 'shape' });
    expect(parseBrief([valid])).toEqual({ ok: false, error: 'shape' });
    expect(parseBrief({ ...valid, forWhom: 42 })).toEqual({ ok: false, error: 'forWhom' });
    expect(parseBrief({ ...valid, genre: 'x'.repeat(301) })).toEqual({ ok: false, error: 'genre' });
    expect(parseBrief({ ...valid, story: 'x'.repeat(20_001) })).toEqual({ ok: false, error: 'story' });
  });

  it('treats a missing text field as empty', () => {
    const withoutOccasion = { reference: valid.reference, tier: valid.tier, genre: 'Pop', forWhom: 'Dad', story: 'Hi' };
    expect(parseBrief(withoutOccasion)).toEqual({ ok: true, brief: { ...withoutOccasion, occasion: '' } });
  });

  it('keeps line breaks in the story and removes control characters from one-line fields', () => {
    const result = parseBrief({ ...valid, forWhom: 'Emma\r\nBcc: x', story: 'Line 1\r\nLine 2\u0007' });
    expect(result).toEqual({ ok: true, brief: { ...valid, forWhom: 'Emma Bcc: x', story: 'Line 1\nLine 2' } });
  });
});

describe('composeBriefEmail', () => {
  it('names the reference and plan in the subject and puts every field in the body', () => {
    const result = parseBrief(valid);
    if (!result.ok) throw new Error('fixture must parse');

    const mail = composeBriefEmail(result.brief, 'orders@melodycraft.io', 'inbox@example.com');

    expect(mail.from).toBe('orders@melodycraft.io');
    expect(mail.to).toBe('inbox@example.com');
    expect(mail.subject).toBe('New song order MC-MIQ3K8Z2 — Streaming for a Year ($39.99)');
    for (const line of [
      'Reference: MC-MIQ3K8Z2',
      'Plan: Streaming for a Year ($39.99)',
      'Style: Acoustic',
      'Occasion: Wedding',
      'For: Emma',
      'Our first dance under the stars',
    ]) {
      expect(mail.text).toContain(line);
    }
  });
});
