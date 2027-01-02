import { openGameHistory } from '@product/game-session-harness/game-history-actions';
import {
  openGameChoice,
  openSpaceMode,
} from '@product/game-session-harness/game-navigation';
import { TournamentsAttr } from '@product/game-session-shared/space-tournament';
import {
  joinViaLink,
  reopenSpaceLink,
  startSpace,
} from '@product/spaces-harness/space-actions';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import { restartApp } from '@product/test-world-harness/actions';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import { gameFamilyOf } from '@product/test-world-harness/game-tiles';
import { bringToFront } from '@product/test-world-harness/observations';
import type { OpenHarness } from '@product/test-world-harness/open-harness';
import { present } from './present-value';

export async function openTournamentMenu(s: OpenHarness, actor: string) {
  await s.apply(openGameChoice, actor, 'tournaments');
  return s.read(actorUi, actor);
}

export async function hostTournament(s: OpenHarness, game: string) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  const family = await s.read(gameFamilyOf, game);
  await s.apply(openSpaceMode, 'alice', 'tournaments', family);
  const alice = await s.read(actorUi, 'alice');
  if (family !== game) {
    await alice.get('tournament-mode').tap();
    await alice.get('tournament-mode-' + game).tap();
  }
  return { alice, link };
}

export async function joinTournamentSpace(
  s: OpenHarness,
  actor: string,
  link: string
) {
  await s.apply(signInWithGoogle, actor);
  await s.apply(joinViaLink, actor, link);
  return s.read(actorUi, actor);
}

export function savedTournaments(s: OpenHarness) {
  return s.until(
    ({ harness }) => {
      const node = harness.roomNode;
      return node
        .listTopics()
        .flatMap((topic) =>
          TournamentsAttr.from(node.inspect(topic)?.committedState ?? {})
        );
    },
    { pred: (entries) => entries.length > 0 }
  );
}

export async function openTournament(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  await s.apply(openGameHistory, actor);
  const ui = await s.read(actorUi, actor);
  await ui.get('history-menu').tap();
  await ui.get('game-history-tournaments').tap();
  return ui;
}

export async function restartEntrant(s: OpenHarness, link: string) {
  await s.apply(restartApp, 'bob');
  await s.apply(reopenSpaceLink, 'bob', link);
  return openTournament(s, 'bob');
}

export async function confirmReady(s: OpenHarness, actor: string) {
  await s.read(bringToFront, actor);
  const ready = (await s.read(actorUi, actor)).get('game-session-ready');
  if ((await ready.isVisible()) && (await ready.text())?.includes("I'm ready"))
    await ready.tap();
}

export async function readyAndStart(s: OpenHarness, opponent = 'bob') {
  await confirmReady(s, opponent);
  await confirmReady(s, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
}

export async function acceptAndStart(s: OpenHarness, opponent = 'bob') {
  await s.read(bringToFront, opponent);
  const guest = await s.read(actorUi, opponent);
  await guest.get('game-session-black-accept').tap();
  await readyAndStart(s, opponent);
}
