<script>
  /**
   * Push notifications: write one, try it on your own phone, send it.
   *
   * There is no unsending, so the send is two steps and the second one names
   * how many phones it reaches.
   */
  import AdminShell from '$lib/components/AdminShell.svelte';
  import Button from '$lib/components/Button.svelte';
  import Callout from '$lib/components/Callout.svelte';
  import Field from '$lib/components/Field.svelte';
  import Loader from '$lib/components/Loader.svelte';
  import Panel from '$lib/components/Panel.svelte';
  import { errorMessage } from '$lib/supabase/client.js';
  import { formatCount, formatRelative } from '$lib/utils/format.js';
  import {
    AUDIENCES,
    DESTINATIONS,
    MAX_BODY_LENGTH,
    MAX_TITLE_LENGTH,
    fetchAudienceCounts,
    fetchPushMessages,
    sendPush,
  } from '$lib/admin/push.js';

  const PLATFORM_NAMES = { ios: 'iPhone', android: 'Android' };

  let status = $state(/** @type {'loading' | 'ready' | 'error'} */ ('loading'));
  let loadError = $state('');
  let error = $state('');
  let notice = $state('');

  /** @type {import('$lib/admin/push.js').AudienceCounts | null} */
  let counts = $state(null);
  /** @type {import('$lib/admin/push.js').PushMessage[]} */
  let messages = $state([]);

  let title = $state('');
  let body = $state('');
  let path = $state(DESTINATIONS[0].value);
  let audience = $state(AUDIENCES[0].value);

  /** Kept across retries of the same message, so a lost answer cannot send it twice. */
  let draftId = crypto.randomUUID();

  let confirming = $state(false);
  let sending = $state(/** @type {'' | 'test' | 'all'} */ (''));

  const complete = $derived(Boolean(title.trim() && body.trim()));
  const reach = $derived(counts?.[audience] ?? 0);

  $effect(() => {
    load();
  });

  async function load() {
    try {
      [counts, messages] = await Promise.all([fetchAudienceCounts(), fetchPushMessages()]);
      loadError = '';
      status = 'ready';
    } catch (cause) {
      loadError = errorMessage(cause);
      status = 'error';
    }
  }

  /** Changed words are a new message, and need confirming again. */
  function edited() {
    confirming = false;
    draftId = crypto.randomUUID();
  }

  /** @param {number} count */
  function phones(count) {
    return `${formatCount(count)} ${count === 1 ? 'phone' : 'phones'}`;
  }

  /** @param {import('$lib/admin/push.js').PushResult} result */
  function describe(result) {
    if (result.targeted === 0) {
      return 'No phones to send to.';
    }

    const missing = result.unconfigured.map((platform) => PLATFORM_NAMES[platform]).join(' and ');
    return [
      `Reached ${formatCount(result.delivered)} of ${phones(result.targeted)}.`,
      missing && `${missing} push is not set up yet.`,
    ]
      .filter(Boolean)
      .join(' ');
  }

  /** @param {'test' | 'all'} kind */
  async function send(kind) {
    if (sending || !complete) return;

    sending = kind;
    error = '';
    notice = '';

    try {
      const test = kind === 'test';
      const result = await sendPush(test ? crypto.randomUUID() : draftId, {
        title: title.trim(),
        body: body.trim(),
        path,
        audience: test ? 'test' : audience,
      });

      notice = `${test ? 'Test sent.' : 'Sent.'} ${describe(result)}`;

      if (!test) {
        title = '';
        body = '';
        draftId = crypto.randomUUID();
      }
    } catch (cause) {
      error = errorMessage(cause);
    } finally {
      sending = '';
      confirming = false;
    }

    await load();
  }

  /** @param {SubmitEvent} event */
  function onSubmit(event) {
    event.preventDefault();
    if (complete && !sending) confirming = true;
  }

  /** @param {string} value */
  function audienceLabel(value) {
    if (value === 'test') return 'Test';
    return AUDIENCES.find((option) => option.value === value)?.label ?? value;
  }

  /** @param {string} value */
  function destinationLabel(value) {
    return DESTINATIONS.find((option) => option.value === value)?.label ?? value;
  }
</script>

<AdminShell
  title="Notifications"
  subtitle="Messages that appear on collectors' phones, even with the app closed."
>
  {#if notice}
    <div class="message"><Callout tone="success" message={notice} /></div>
  {/if}
  {#if error}
    <div class="message"><Callout tone="error" message={error} /></div>
  {/if}

  {#if status === 'loading'}
    <Loader label="Loading notifications" />
  {:else if status === 'error'}
    <Callout tone="error" message={loadError} />
  {:else}
    <div class="stack">
      <Panel
        title="New notification"
        hint="Reaches phones with News from Innerdial switched on. Keep offers and promotions out of these: Apple does not allow them without separate consent."
      >
        <div class="compose">
          <form onsubmit={onSubmit}>
            <Field
              label="Title"
              id="push-title"
              required
              hint="{title.trim().length}/{MAX_TITLE_LENGTH} characters"
            >
              <input
                id="push-title"
                type="text"
                bind:value={title}
                maxlength={MAX_TITLE_LENGTH}
                placeholder="Straps have arrived"
                oninput={edited}
              />
            </Field>

            <Field
              label="Message"
              id="push-body"
              required
              hint="{body.trim().length}/{MAX_BODY_LENGTH} characters"
            >
              <textarea
                id="push-body"
                bind:value={body}
                maxlength={MAX_BODY_LENGTH}
                placeholder="Your vault now has a shelf for every strap you own."
                oninput={edited}
              ></textarea>
            </Field>

            <div class="row">
              <Field label="Send to" id="push-audience">
                <select
                  id="push-audience"
                  bind:value={audience}
                  onchange={edited}
                >
                  {#each AUDIENCES as option (option.value)}
                    <option value={option.value}>
                      {option.label} · {phones(counts?.[option.value] ?? 0)}
                    </option>
                  {/each}
                </select>
              </Field>

              <Field label="Tapping it opens" id="push-path">
                <select id="push-path" bind:value={path} onchange={edited}>
                  {#each DESTINATIONS as option (option.value)}
                    <option value={option.value}>{option.label}</option>
                  {/each}
                </select>
              </Field>
            </div>

            <div class="form-actions">
              {#if confirming}
                <Button variant="danger" onclick={() => send('all')} disabled={Boolean(sending)}>
                  {sending === 'all' ? 'Sending…' : `Send to ${phones(reach)} now`}
                </Button>
                <Button onclick={() => (confirming = false)} disabled={Boolean(sending)}>
                  Cancel
                </Button>
              {:else}
                <Button
                  variant="primary"
                  type="submit"
                  disabled={!complete || reach === 0 || Boolean(sending)}
                >
                  Send…
                </Button>
                <Button
                  onclick={() => send('test')}
                  disabled={!complete || !counts?.mine || Boolean(sending)}
                >
                  {sending === 'test' ? 'Sending…' : 'Send a test to me'}
                </Button>
              {/if}
            </div>

            {#if !counts?.mine}
              <p class="note">
                To send yourself a test, sign in to the app on your phone with this account and
                allow notifications.
              </p>
            {/if}
          </form>

          <div class="preview" aria-hidden="true">
            <p class="preview-label">Preview</p>
            <div class="bubble">
              <img src="/images/innerdial_logo.svg" alt="" width="36" height="36" />
              <div class="bubble-copy">
                <p class="bubble-title">{title.trim() || 'Title'}</p>
                <p class="bubble-body">{body.trim() || 'Your message appears here.'}</p>
              </div>
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="Sent" hint="The latest messages, tests included.">
        {#if messages.length === 0}
          <Callout message="Nothing sent yet." />
        {:else}
          <ul class="sent">
            {#each messages as message (message.id)}
              <li>
                <div class="sent-copy">
                  <p class="sent-title">{message.title}</p>
                  <p class="sent-body">{message.body}</p>
                  <p class="meta">
                    {audienceLabel(message.audience)} · opens {destinationLabel(message.link_path)} ·
                    {formatRelative(message.created_at)}
                  </p>
                </div>
                <p class="result" class:stopped={message.status === 'failed'}>
                  {#if message.status === 'sending'}
                    Sending…
                  {:else}
                    {formatCount(message.delivered)} of {phones(message.targeted)}
                    {#if message.status === 'failed'}<br />Stopped early{/if}
                  {/if}
                </p>
              </li>
            {/each}
          </ul>
        {/if}
      </Panel>
    </div>
  {/if}
</AdminShell>

<style>
  .message {
    margin-bottom: var(--space-md);
  }

  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .compose {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 20rem);
    gap: var(--space-xl);
  }

  form {
    display: flex;
    flex-direction: column;
    gap: var(--space-md);
  }

  .row {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    gap: var(--space-md);
  }

  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-sm);
  }

  .note,
  .preview-label,
  .meta {
    margin: 0;
    font-size: 0.75rem;
    line-height: 1.45;
    color: var(--color-text-muted);
  }

  .preview-label {
    margin-bottom: var(--space-xs);
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--color-ink);
  }

  .bubble {
    display: flex;
    align-items: center;
    gap: var(--space-sm);
    padding: var(--space-md);
    border: 1px solid var(--color-border);
    border-radius: var(--radius-lg);
    background: color-mix(in srgb, var(--color-surface) 45%, var(--color-background));
  }

  .bubble img {
    flex: 0 0 auto;
    border-radius: var(--radius-md);
    background: var(--color-background);
  }

  .bubble-copy,
  .sent-copy {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .bubble-title,
  .bubble-body,
  .sent-title,
  .sent-body {
    margin: 0;
    font-size: 0.875rem;
    line-height: 1.4;
    color: var(--color-ink);
  }

  .bubble-title,
  .sent-title {
    font-weight: 600;
  }

  .sent {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .sent li {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-lg);
    padding: var(--space-md) 0;
    border-top: 1px solid var(--color-border);
  }

  .sent li:first-child {
    padding-top: 0;
    border-top: none;
  }

  .sent li:last-child {
    padding-bottom: 0;
  }

  .meta {
    margin-top: var(--space-xs);
  }

  .result {
    flex: 0 0 auto;
    margin: 0;
    font-size: 0.8125rem;
    text-align: right;
    color: var(--color-text-muted);
    font-variant-numeric: tabular-nums;
  }

  .result.stopped {
    color: var(--color-danger);
  }

  @media (max-width: 900px) {
    .compose {
      grid-template-columns: minmax(0, 1fr);
      gap: var(--space-lg);
    }
  }
</style>
