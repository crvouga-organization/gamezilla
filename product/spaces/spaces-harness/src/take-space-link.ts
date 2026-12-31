import sql from '@platform/sql-shared/sql';
import { doorbellUrl } from '@product/app-module-shared/doorbell';
import { HARNESS_SERVER_URL } from '@product/app-module-shared/harness-constants';
import { spaceDoor } from '@product/space-doorbell-client/space-doorbell';
import { spaceRoomTopic } from '@product/spaces-shared/space-room-topic';
import { pollUntil } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { SPACE_WAIT_MS } from './space-ui';

const SPACE_ADDRESS = /^\/space\/([^/?#]+)/;
const FIRST_VISITOR = 'first-visitor';

export async function shownSpaceLink(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const address = (await s.actors.get(actorId)?.currentPath()) ?? '';
  return SPACE_ADDRESS.exec(address)?.[0] ?? null;
}

async function serverKnows(
  s: ProductHarness,
  spaceId: string
): Promise<boolean> {
  const rows = await s.harness.serverSql.sqlClient.query(
    sql<{
      id: string;
    }>`SELECT id FROM spaces WHERE id = ${spaceId}`
  );
  return rows.length > 0;
}

export async function isInSpaceOnlyItsDeviceKnows(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const link = await shownSpaceLink(s, actorId);
  const spaceId = SPACE_ADDRESS.exec(link ?? '')?.[1];
  return spaceId !== undefined && !(await serverKnows(s, spaceId));
}

async function leadsToItsHost(
  s: ProductHarness,
  spaceId: string
): Promise<boolean> {
  return (
    (await serverKnows(s, spaceId)) &&
    s.harness.roomNode.services.hasAuthority(spaceRoomTopic(spaceId))
  );
}

async function followLink(s: ProductHarness, spaceId: string): Promise<void> {
  const send = s.harness.loadBalancer.fetchFrom(FIRST_VISITOR);
  await send(new URL(doorbellUrl(spaceDoor(spaceId)), HARNESS_SERVER_URL), {
    method: 'POST',
  }).catch(() => undefined);
}

export async function takeSpaceLink(
  s: ProductHarness,
  actorId: string,
  link: string
): Promise<string> {
  const actor = s.actors.get(actorId);
  const spaceId = SPACE_ADDRESS.exec(link)?.[1] ?? '';
  if (actor === undefined || actor.network.isOffline()) return link;
  if (await serverKnows(s, spaceId)) return link;
  await actor.addressBar.select();
  try {
    await pollUntil(
      s,
      async (remainingMs) => {
        if (await leadsToItsHost(s, spaceId)) return true;
        await followLink(s, spaceId);
        return remainingMs() === 0 ? true : null;
      },
      {
        maxMs: SPACE_WAIT_MS,
        actor: actorId,
        description: 'the link to work for others',
      }
    );
  } finally {
    await actor.addressBar.leave();
  }
  return link;
}
