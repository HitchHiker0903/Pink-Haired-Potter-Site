import { getMeta } from '../../../lib/db.js';
import { json } from '../../../lib/util.js';

export async function onRequestGet({ data, env }) {
  const key = String(env.STRIPE_SECRET_KEY || '');
  return json({
    email: data.admin,
    stripe: !!key,
    stripe_mode: key.startsWith('sk_live_') || key.startsWith('rk_live_') ? 'live' : key ? 'test' : '',
    webhook: !!env.STRIPE_WEBHOOK_SECRET,
    webhook_status: await getMeta(env.DB, 'webhook'),
    last_sync: await getMeta(env.DB, 'last_sync'),
    storage: !!env.BUCKET,
    email_notices: !!(env.RESEND_API_KEY && env.NOTIFY_EMAIL),
  });
}
