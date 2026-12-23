import { getSupabase, inputError } from '$lib/supabase/client.js';

/**
 * Push notifications to the app.
 *
 * The console never sends one itself: it hands the message to the `send-push`
 * edge function, which holds the Apple and Firebase keys and checks for itself
 * that the caller is an admin. What is read here is the record of past sends
 * and a count of phones per audience — never the phones themselves.
 *
 * @see innerdial/supabase/migrations/20261223120000_push_notifications.sql
 *
 * @typedef {'everyone' | 'members' | 'non_members'} Audience
 * @typedef {{ everyone: number, members: number, non_members: number, mine: number }} AudienceCounts
 * @typedef {{ title: string, body: string, path: string, audience: Audience | 'test' }} PushDraft
 * @typedef {{ targeted: number, delivered: number, failed: number, unconfigured: string[] }} PushResult
 * @typedef {{
 *   id: string,
 *   title: string,
 *   body: string,
 *   link_path: string,
 *   audience: Audience | 'test',
 *   status: 'sending' | 'sent' | 'failed',
 *   targeted: number,
 *   delivered: number,
 *   failed: number,
 *   created_at: string,
 * }} PushMessage
 */

/** The same limits the table and the function hold. */
export const MAX_TITLE_LENGTH = 60;
export const MAX_BODY_LENGTH = 180;

/** @type {{ value: Audience, label: string }[]} */
export const AUDIENCES = [
  { value: 'everyone', label: 'Everyone' },
  { value: 'members', label: 'Members (Elite and Founder)' },
  { value: 'non_members', label: 'Non-members (free and trial)' },
];

/** The app's screens worth landing on from a notification. */
export const DESTINATIONS = [
  { value: '/dashboard', label: 'Home' },
  { value: '/news', label: 'News' },
  { value: '/vault', label: 'Vault' },
  { value: '/wotd', label: 'Wear log' },
  { value: '/tools', label: 'Tools' },
  { value: '/membership', label: 'Membership' },
];

const HISTORY_LIMIT = 30;

/** @returns {Promise<AudienceCounts>} */
export async function fetchAudienceCounts() {
  const { data, error } = await getSupabase().rpc('admin_push_audiences');
  if (error) throw error;
  return data;
}

/** @returns {Promise<PushMessage[]>} newest first */
export async function fetchPushMessages() {
  const { data, error } = await getSupabase()
    .from('push_messages')
    .select('id, title, body, link_path, audience, status, targeted, delivered, failed, created_at')
    .order('created_at', { ascending: false })
    .limit(HISTORY_LIMIT);

  if (error) throw error;
  return data ?? [];
}

/**
 * @param {string} id  chosen by the caller and kept across retries, so a
 *   message whose answer was lost is refused rather than sent twice
 * @param {PushDraft} draft
 * @returns {Promise<PushResult>}
 */
export async function sendPush(id, draft) {
  const { data, error } = await getSupabase().functions.invoke('send-push', {
    body: { id, ...draft },
  });

  if (error) {
    throw inputError(await reasonFrom(error));
  }
  return data;
}

/**
 * The function's own sentence. `functions.invoke` reports every refusal as
 * "non-2xx status code" and leaves the reason in the body.
 *
 * @param {unknown} error
 */
async function reasonFrom(error) {
  const response = /** @type {any} */ (error)?.context;

  if (typeof response?.json === 'function') {
    try {
      const body = await response.json();
      if (typeof body?.error === 'string') return body.error;
    } catch (cause) {
      console.warn('[push] send-push answered without a readable body:', cause);
    }
  }

  return 'No answer from the server. Check “Sent” below before trying again: it may have gone out.';
}
