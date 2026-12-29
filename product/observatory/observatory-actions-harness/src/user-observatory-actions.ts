import { present } from '@platform/assert-shared/present';
import sql from '@platform/sql-shared/sql';
import {
  liveWatchPath,
  OBSERVATORY_PATH,
} from '@product/observatory-shared/observatory-routes';
import {
  actorUi,
  ensureActor,
  pollUntil,
  scenarioAction,
} from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  actorEmail,
  playerIdOf,
  signedInAccountOf,
} from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { backToTabs } from '@product/test-world-harness/shell-actions';

const ONLINE_MS = 15_000;

function actorOf(name: string): string {
  return name.toLowerCase();
}

const sessionsSeen = new WeakMap<ProductHarness, Map<string, string>>();

async function liveSessionOf(
  s: ProductHarness,
  name: string
): Promise<string | null> {
  const actor = actorOf(name);
  const deviceId = await s.actors.get(actor)?.deviceId();
  if (!deviceId) return null;
  const accountId = await playerIdOf(s, actor);
  if (accountId === null) return null;
  const rows = await s.harness.serverSql.sqlClient.query(sql<{ id: string }>`
    SELECT id FROM population_live_sessions
    WHERE account_id = ${accountId} AND device_id = ${deviceId} AND deleted_at IS NULL`);
  const id = rows[0]?.id;
  if (id === undefined) return null;
  const seen = sessionsSeen.get(s) ?? new Map<string, string>();
  seen.set(actor, id);
  sessionsSeen.set(s, seen);
  return id;
}

const OPEN_MS = 10_000;

export const openUserObservatory = scenarioAction({
  name: 'openUserObservatory',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    await present(s.actors.get(actor), 's.actors.get(actor)').openLink(
      OBSERVATORY_PATH
    );
    await s.session.waitForIdle();
    const onlineNow = ui.get('observatory-online-now');
    const shown = await pollUntil(
      s,
      async () => {
        if (await onlineNow.isVisible()) return 'hub';
        if (await ui.get('observatory-denied').isVisible()) return 'denied';
        return null;
      },
      { maxMs: OPEN_MS, description: 'the User Observatory or its refusal' }
    );
    if (shown !== 'hub') return;
    await onlineNow.tap();
    await s.session.waitForIdle();
  },
});

export async function observatoryDenied(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const ui = await actorUi(s, actor);
  return (
    (await ui.get('observatory-denied').isVisible()) ||
    (await ui.get('observatory-watch-denied').isVisible())
  );
}

function finishIdleStartup(): void {
  if (document.documentElement.dataset['appPrefetched'] !== 'pending') return;
  const view = present(document.defaultView, 'document.defaultView');
  document.dispatchEvent(new view.Event('app:prefetch-now'));
}

export const openPersonApp = scenarioAction({
  name: 'openPersonApp',
  act: async (s, actor: string) => {
    await ensureActor(s, actor);
    if ((await signedInAccountOf(s, actor)) === null)
      await Promise.resolve(signInWithGoogle.act(s, actor));
    await Promise.resolve(backToTabs.act(s, actor));
    await pollUntil(
      s,
      async () => {
        if ((await liveSessionOf(s, actor)) !== null) return true;
        finishIdleStartup();
        return null;
      },
      { maxMs: ONLINE_MS, description: `${actor}'s app is online now` }
    );
  },
});

export const closePersonApp = scenarioAction({
  name: 'closePersonApp',
  act: async (s, actor: string) => {
    await liveSessionOf(s, actor);
    await s.runtime.restartActor(actor);
    await s.session.waitForIdle();
    const remaining = s.actors.keys().next().value;
    if (remaining !== undefined) await bringToFront(s, remaining);
  },
});

export async function onlineNowRow(
  s: ProductHarness,
  observer: string,
  name: string
): Promise<string | null> {
  await bringToFront(s, observer);
  const session =
    (await liveSessionOf(s, name)) ?? sessionsSeen.get(s)?.get(actorOf(name));
  if (session === undefined) return null;
  const row = (await actorUi(s, observer)).get(`online-now-row-${session}`);
  return (await row.isVisible()) ? ((await row.text()) ?? '') : null;
}

const ONLINE_ROW = /online-now-row-([\w-]+)/gu;

export async function othersOnlineNow(
  s: ProductHarness,
  observer: string
): Promise<readonly string[]> {
  await bringToFront(s, observer);
  const own = await liveSessionOf(s, observer);
  const page = await (await actorUi(s, observer)).snapshotHtml();
  const listed = [...(page ?? '').matchAll(ONLINE_ROW)].map(([, id]) => id);
  if (own === null || !listed.includes(own))
    throw new Error(`${observer} is not looking at the list of who is online`);
  return listed.filter((id) => id !== undefined && id !== own).map(String);
}

export const watchLive = scenarioAction({
  name: 'watchLive',
  act: async (s, watcher: string, target: string) => {
    await Promise.resolve(openUserObservatory.act(s, watcher));
    const ui = await actorUi(s, watcher);
    const session = await pollUntil(s, () => liveSessionOf(s, target), {
      maxMs: ONLINE_MS,
      description: `${target} is online now`,
    });
    const row = ui.get(`online-now-row-${session}`);
    await row.wait('visible', { timeoutMs: ONLINE_MS }).catch(() => undefined);
    if (await row.isVisible()) await row.tap();
    await s.session.waitForIdle();
    if (await ui.get('live-watch-place').isVisible()) return;
    await present(s.actors.get(watcher), 's.actors.get(watcher)').openLink(
      liveWatchPath(session)
    );
    await s.session.waitForIdle();
  },
});

export async function watchedPlace(
  s: ProductHarness,
  watcher: string
): Promise<string | null> {
  await bringToFront(s, watcher);
  const place = (await actorUi(s, watcher)).get('live-watch-place');
  return (await place.isVisible()) ? ((await place.text()) ?? '') : null;
}

export async function watchPageText(s: ProductHarness, watcher: string) {
  await bringToFront(s, watcher);
  return (await actorUi(s, watcher)).get('live-watch-page').text();
}

export async function watchedScreen(
  s: ProductHarness,
  watcher: string
): Promise<string | null> {
  await bringToFront(s, watcher);
  const mirror = (await actorUi(s, watcher)).get('live-watch-screen');
  return (await mirror.isVisible()) ? mirror.attribute('srcdoc') : null;
}

export async function watchEndedShown(
  s: ProductHarness,
  watcher: string
): Promise<boolean> {
  await bringToFront(s, watcher);
  return (await actorUi(s, watcher)).get('live-watch-ended').isVisible();
}

export async function emailOf(
  s: ProductHarness,
  actor: string
): Promise<string> {
  return actorEmail(s, actor);
}
