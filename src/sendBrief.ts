import { SongOrder, Tier } from './types';

/** Our own endpoint: worker/index.ts emails the brief to us through Cloudflare Email Routing. */
export const BRIEF_ENDPOINT = '/api/brief';

/**
 * Fire-and-forget: send the order brief to our inbox as the customer is
 * redirected to Stripe. `keepalive` lets the request outlive the navigation.
 * Failures are swallowed — the email must never block the payment; the brief
 * is also stashed in localStorage under the same reference as a backup.
 * Plan and price are not sent: the Worker takes them from src/types.ts.
 */
export const sendBriefEmail = (order: SongOrder, tier: Tier, ref: string): void => {
  void fetch(BRIEF_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    keepalive: true,
    body: JSON.stringify({ reference: ref, tier, ...order }),
  }).catch(() => {
    /* ignore — payment flow continues regardless */
  });
};
