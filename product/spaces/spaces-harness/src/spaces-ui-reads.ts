import sql from '@platform/sql-shared/sql';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { spaceBarShown } from '@product/test-world-harness/driver-gestures';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { actorLocalSql } from '@product/test-world-harness/identity';
import {
  actorHtml,
  bringToFront,
} from '@product/test-world-harness/observations';
import { otherDevice } from '@product/test-world-harness/other-device';
import { readInSpaceSettings, spaceEndOffered } from './space-bar-gestures';
import { SPACE_WAIT_MS } from './space-ui';
import { shownSpaceLink, takeSpaceLink } from './take-space-link';

async function frontUi(s: ProductHarness, actorId: string) {
  await bringToFront(s, actorId);
  return actorUi(s, actorId);
}

export async function lobbyCardVisible(
  s: ProductHarness,
  actorId: string,
  hostUsername: string
): Promise<boolean> {
  try {
    const ui = await frontUi(s, actorId);
    return await ui.get(Handles.spaceCard(hostUsername)).isVisible();
  } catch {
    return false;
  }
}

export async function lobbySpaceCardVisible(
  s: ProductHarness,
  actorId: string,
  spaceLink: string
): Promise<boolean> {
  const ui = await frontUi(s, actorId);
  return ui.get(lobbySpaceCardHandle(spaceLink)).isVisible();
}

export async function lobbySpaceCardText(
  s: ProductHarness,
  actorId: string,
  spaceLink: string
): Promise<string | null> {
  const ui = await frontUi(s, actorId);
  const card = ui.get(lobbySpaceCardHandle(spaceLink));
  return (await card.isVisible()) ? card.text() : null;
}

function linkedSpaceId(spaceLink: string): string {
  const spaceId = /^\/space\/([^/?#]+)/.exec(spaceLink)?.[1];
  if (spaceId === undefined) throw new Error(`Not a space link: ${spaceLink}`);
  return spaceId;
}

function lobbySpaceCardHandle(spaceLink: string): string {
  return Handles.spaceLobbyCard(linkedSpaceId(spaceLink));
}

export const RECOMMENDED_SPACES = 'recommended-spaces-section';

export async function spaceDiscoverable(
  s: ProductHarness,
  actorId: string,
  spaceLink: string
): Promise<boolean> {
  const ui = await frontUi(s, actorId);
  return ui
    .get(`recommended-space-join-${linkedSpaceId(spaceLink)}`)
    .isVisible();
}

export async function activeSpaceVisible(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  try {
    const ui = await frontUi(s, actorId);
    return await spaceBarShown(ui);
  } catch {
    return false;
  }
}

export function spaceMemberRowText(
  s: ProductHarness,
  actorId: string,
  memberId: string
): Promise<string | null> {
  return textOf(s, actorId, Handles.spaceMemberRow(memberId));
}

export function spaceMemberName(
  s: ProductHarness,
  actorId: string,
  memberId: string
): Promise<string | null> {
  return textOf(s, actorId, Handles.spaceMemberName(memberId));
}

export async function readSpaceLink(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  const link = await shownSpaceLink(s, actorId);
  return link === null ? null : takeSpaceLink(s, actorId, link);
}

export async function readSpacePresenceCount(
  s: ProductHarness,
  actorId: string
): Promise<number | null> {
  try {
    const ui = await frontUi(s, actorId);
    const raw = await ui.get(Handles.spacePresenceCount).text();
    if (raw === null) return null;
    const n = Number.parseInt(raw, 10);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

export async function spaceEndedShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  try {
    const ui = await frontUi(s, actorId);
    return await ui.get(Handles.spaceStopped).isVisible();
  } catch {
    return false;
  }
}

export async function joinOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  try {
    const ui = await frontUi(s, actorId);
    return await ui.get(Handles.spaceJoin).isVisible();
  } catch {
    return false;
  }
}

async function shows(
  s: ProductHarness,
  actorId: string,
  handle: string
): Promise<boolean> {
  try {
    const ui = await frontUi(s, actorId);
    return await ui.get(handle).isVisible();
  } catch {
    return false;
  }
}

async function textOf(
  s: ProductHarness,
  actorId: string,
  handle: string
): Promise<string | null> {
  try {
    const ui = await frontUi(s, actorId);
    if (!(await ui.get(handle).isVisible())) return null;
    return await ui.get(handle).text();
  } catch {
    return null;
  }
}

export async function returnToSpaceOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  await bringToFront(s, actorId);
  const html = await actorHtml(s, actorId);
  if (html === null) return false;
  return (
    html.includes('data-testid="space-card-') ||
    html.includes('data-testid="space-miniplayer-open-')
  );
}

export async function otherDeviceInSameSpace(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const here = await shownSpaceLink(s, actorId);
  const there = await shownSpaceLink(s, otherDevice(actorId));
  return here !== null && here === there;
}

export async function hostingLimitShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  if (await shows(s, actorId, Handles.spacesHostingLimit)) return true;
  const phone = otherDevice(actorId);
  if (!s.actors.has(phone)) return false;
  return shows(s, phone, Handles.spacesHostingLimit);
}

export function spacesNeedConnectionShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return shows(s, actorId, Handles.spacesNeedConnection);
}

export function spaceHostOfflineShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return shows(s, actorId, Handles.spaceHostOffline);
}

export async function leaveOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return spaceEndOffered(await frontUi(s, actorId), 'leave', SPACE_WAIT_MS);
}

export async function joinRetryOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  const join = ui.get(Handles.spaceJoin);
  return (
    (await join.isVisible()) && (await join.attribute('disabled')) === null
  );
}

export async function hostedSpaceCount(
  s: ProductHarness,
  actorId: string
): Promise<number> {
  const raw = await textOf(s, actorId, Handles.spacesHostingCount);
  const n = Number.parseInt(/\d+/.exec(raw ?? '')?.[0] ?? '0', 10);
  return Number.isFinite(n) ? n : 0;
}

export function spaceNotFoundShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return shows(s, actorId, Handles.spaceNotFound);
}

export async function backToSpacesOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return (
    (await shows(s, actorId, Handles.spaceNotFoundBack)) ||
    (await shows(s, actorId, Handles.spaceUnreachableBack)) ||
    ((await shows(s, actorId, Handles.spaceJoinPrompt)) &&
      (await shows(s, actorId, Handles.navBack)))
  );
}

export function spaceUnreachableShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return shows(s, actorId, Handles.spaceUnreachable);
}

export function spaceRetryOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return shows(s, actorId, Handles.spaceUnreachableRetry);
}

export function spaceNameShown(
  s: ProductHarness,
  actorId: string
): Promise<string | null> {
  return textOf(s, actorId, Handles.spaceName);
}

export function spaceNameRefusalShown(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  return shows(s, actorId, Handles.spaceRenameNotAllowed);
}

export async function renameOffered(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await frontUi(s, actorId);
  if (!(await ui.get(Handles.spaceSettings).isVisible())) return false;
  return readInSpaceSettings(ui, SPACE_WAIT_MS, () =>
    ui.get(Handles.spaceRename).isVisible()
  );
}

export async function localSpaceHostUsername(
  s: ProductHarness,
  actorId: string,
  link: string
): Promise<string | null> {
  const local = actorLocalSql(s, actorId);
  const spaceId = /^\/space\/([^/?#]+)/.exec(link)?.[1];
  if (local === null || spaceId === undefined) return null;
  const rows = await local.query(sql<{ readonly username: string | null }>`
    SELECT p.username
    FROM spaces AS s
    INNER JOIN profile AS p
      ON p.id = COALESCE(s.host_account_id, s.host_member_id)
    WHERE s.id = ${spaceId}
    LIMIT 1`);
  return rows[0]?.username ?? null;
}

export async function serverKnowsSpace(
  s: ProductHarness,
  link: string
): Promise<boolean> {
  const spaceId = /^\/space\/([^/?#]+)/.exec(link)?.[1];
  if (spaceId === undefined) return false;
  const rows = await s.harness.serverSql.sqlClient.query(
    sql<{
      readonly id: string;
    }>`SELECT id FROM spaces WHERE id = ${spaceId} LIMIT 1`
  );
  return rows.length > 0;
}
