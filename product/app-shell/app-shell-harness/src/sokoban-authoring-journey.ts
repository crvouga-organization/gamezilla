import { authorJourneyPuzzle } from '@product/game-puzzle-harness/content-journey-authoring';
import {
  type ContentJourneySection,
  leaveContentStage,
  type PublishedJourneyContent,
} from '@product/game-puzzle-harness/content-journey-device';
import { discoverJourneyContent } from '@product/game-puzzle-harness/content-journey-discovery';
import {
  authorJourneyPack,
  observeJourneyPack,
  type PublishedJourneyPack,
} from '@product/game-puzzle-harness/content-journey-pack';
import { withdrawJourneyPublications } from '@product/game-puzzle-harness/content-journey-withdraw';
import { SOKOBAN_JOURNEY_BOARD } from '@product/sokoban-harness/sokoban-journey-board';
import {
  hostSpace,
  JOURNEY_WAIT_MS,
  stopActiveSpace,
} from './journey-gestures';
import { hostDeferringStop } from './journey-space';
import type { JourneyAccess, JourneyHost } from './journey-types';
import { openPuzzlePacksLibrary } from './puzzle-packs-library-navigation';

export const openSokobanLibrary = (
  ui: Parameters<typeof openPuzzlePacksLibrary>[0],
  section: ContentJourneySection
) => openPuzzlePacksLibrary(ui, 'sokoban', section);

async function authorSokobanPuzzle(
  host: JourneyHost,
  name: string,
  owned: string[]
): Promise<PublishedJourneyContent> {
  let puzzle: PublishedJourneyContent | undefined;
  await host.act(`authorSokoban${name}`, async (ui) => {
    const device = { ui, timeoutMs: JOURNEY_WAIT_MS };
    puzzle = await authorJourneyPuzzle({
      device,
      title: `${name} ${host.runId}`,
      board: SOKOBAN_JOURNEY_BOARD,
      onCreated: (id) => {
        owned.push(id);
      },
    });
    await leaveContentStage(device);
  });
  if (puzzle === undefined) throw new Error(`${name} was not published`);
  return puzzle;
}

export type SokobanAuthoring = {
  readonly first: PublishedJourneyContent;
  readonly owned: string[];
};

export async function beginSokobanAuthoring(
  host: JourneyHost
): Promise<SokobanAuthoring> {
  const owned: string[] = [];
  await host.open('anonymous');
  host.defer('sokoban-publications', async (ui) => {
    if (owned.length === 0) return;
    await host.online();
    await withdrawJourneyPublications({
      device: { ui, timeoutMs: JOURNEY_WAIT_MS },
      documentIds: owned,
    });
  });
  await hostDeferringStop({ journey: host });
  await host.act('openSokoban', (ui) => openSokobanLibrary(ui, 'build'));
  return { first: await authorSokobanPuzzle(host, 'Lift', owned), owned };
}

export async function publishSokobanPack(
  host: JourneyHost,
  authoring: SokobanAuthoring,
  peerAccess: JourneyAccess = 'anonymous'
): Promise<PublishedJourneyPack> {
  const other = await authorSokobanPuzzle(host, 'Ramp', authoring.owned);
  let published: PublishedJourneyPack | undefined;
  await host.act('authorSokobanPack', async (ui) => {
    const device = { ui, timeoutMs: JOURNEY_WAIT_MS };
    published = await authorJourneyPack({
      device,
      title: `Warehouse ${host.runId}`,
      items: [authoring.first, other],
      onCreated: (id) => {
        authoring.owned.push(id);
      },
      preview: () => SOKOBAN_JOURNEY_BOARD.preview(device),
    });
  });
  if (published === undefined)
    throw new Error('The Sokoban pack was not published');
  await host.openPeer(peerAccess);
  let peerLink = '';
  host.defer('sokoban-guest-space', async () => {
    await host.peerDevice.online();
    if (peerLink !== '') await host.openGuest(peerLink);
    await host.actAsGuest('endSokobanGuestSpace', stopActiveSpace);
  });
  await host.actAsGuest('hostSokobanGuestSpace', hostSpace);
  peerLink = await host.peerDevice.spaceLink();
  const pack = published;
  await host.actAsGuest('discoverSokobanPack', async (ui) => {
    await openSokobanLibrary(ui, 'play');
    await discoverJourneyContent(
      { ui, timeoutMs: JOURNEY_WAIT_MS },
      pack.revisionId
    );
  });
  return pack;
}

export async function observeSokobanPack(
  host: JourneyHost,
  pack: PublishedJourneyPack
): Promise<void> {
  await host.actAsGuest('observePublishedSokobanPack', (ui) =>
    observeJourneyPack({ ui, timeoutMs: JOURNEY_WAIT_MS }, pack)
  );
}
