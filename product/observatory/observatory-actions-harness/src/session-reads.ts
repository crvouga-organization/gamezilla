import sql from '@platform/sql-shared/sql';
import { actorUi } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorEmail, playerIdOf } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';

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

function actorOf(name: string): string {
  return name.toLowerCase();
}

const sessionsSeen = new WeakMap<ProductHarness, Map<string, string>>();

export async function liveSessionOf(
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
