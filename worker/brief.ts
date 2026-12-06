/**
 * Order brief -> email, as pure functions (no Cloudflare imports), so Vitest can test them.
 * Used by worker/index.ts for the endpoint POST /api/brief; the site sends the brief from
 * src/sendBrief.ts as the customer is redirected to Stripe.
 */
import { TIER_LABEL, TIER_PRICE, type SongOrder, type Tier } from '../src/types';

/** Pages that may post a brief: the site itself, on both of its domains. */
export const ALLOWED_ORIGINS: readonly string[] = ['https://melodycraft.io', 'https://www.melodycraft.io'];

/** A browser `keepalive` request carries at most 64 KiB, so a longer body is not a brief from the site. */
export const MAX_BODY_BYTES = 64 * 1024;

/** The reference CheckoutModal makes: `MC-` + Date.now() in base 36, upper case. */
const REFERENCE = /^MC-[0-9A-Z]{4,16}$/;

/** Character limits per field. The order form sets none, so they are generous. */
const LIMITS: Record<keyof SongOrder, number> = { genre: 300, occasion: 300, forWhom: 300, story: 20_000 };
const TEXT_FIELDS = Object.keys(LIMITS) as (keyof SongOrder)[];

export interface Brief extends SongOrder {
  reference: string;
  tier: Tier;
}

export type ParseResult = { ok: true; brief: Brief } | { ok: false; error: string };

const isTier = (value: unknown): value is Tier =>
  typeof value === 'string' && Object.prototype.hasOwnProperty.call(TIER_LABEL, value);

/** One-line fields: control characters, newlines included, become a single space. */
const oneLine = (text: string): string => text.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();

/** The story keeps its line breaks and tabs; every other control character goes. */
const multiLine = (text: string): string =>
  text.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').trim();

/** Checks the JSON the site sends. Anything unexpected is rejected; nothing is guessed. */
export const parseBrief = (data: unknown): ParseResult => {
  if (typeof data !== 'object' || data === null || Array.isArray(data)) return { ok: false, error: 'shape' };
  const input = data as Record<string, unknown>;
  const reference = input.reference;
  if (typeof reference !== 'string' || !REFERENCE.test(reference)) return { ok: false, error: 'reference' };
  const tier = input.tier;
  if (!isTier(tier)) return { ok: false, error: 'tier' };
  const text = {} as SongOrder;
  for (const field of TEXT_FIELDS) {
    const value = input[field] ?? '';
    if (typeof value !== 'string') return { ok: false, error: field };
    const clean = field === 'story' ? multiLine(value) : oneLine(value);
    if (clean.length > LIMITS[field]) return { ok: false, error: field };
    text[field] = clean;
  }
  return { ok: true, brief: { reference, tier, ...text } };
};

/** The message for the `send_email` binding (structured form of Cloudflare's Workers API). */
export interface BriefEmail {
  from: string;
  to: string;
  subject: string;
  text: string;
}

/** The email to our inbox. Plan and price come from src/types.ts, never from the request. */
export const composeBriefEmail = (brief: Brief, from: string, to: string): BriefEmail => {
  const plan = `${TIER_LABEL[brief.tier]} ($${TIER_PRICE[brief.tier]})`;
  return {
    from,
    to,
    subject: `New song order ${brief.reference} — ${plan}`,
    text: [
      `Reference: ${brief.reference}`,
      `Plan: ${plan}`,
      `Style: ${brief.genre || '-'}`,
      `Occasion: ${brief.occasion || '-'}`,
      `For: ${brief.forWhom || '-'}`,
      '',
      'Story:',
      brief.story || '-',
      '',
      'Stripe gets the same reference as client_reference_id.',
    ].join('\n'),
  };
};
