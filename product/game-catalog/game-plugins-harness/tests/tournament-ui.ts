import { openGameHistory } from '@libs/game-session-harness-ts/game-history-actions';
import {
  openGameChoice,
  pickGame,
} from '@libs/game-session-harness-ts/game-navigation';
import { TournamentsAttr } from '@libs/game-session-shared-ts/space-tournament';
import { restartApp } from '@libs/harness-ts/actions';
import { actorUi } from '@libs/harness-ts/actor-ui';
import { signInWithGoogle } from '@libs/harness-ts/auth-actions';
import { bringToFront } from '@libs/harness-ts/observations';
import type { OpenHarness } from '@libs/harness-ts/open-harness';
import {
  joinViaLink,
  reopenSpaceLink,
  startSpace,
} from '@libs/spaces-harness-ts/space-actions';
import { readSpaceLink } from '@libs/spaces-harness-ts/spaces-ui-reads';
import { present } from './present-value';

export async function openTournamentMenu(s: OpenHarness, actor: string) {
  await s.apply(openGameChoice, actor, 'tournaments');
  return s.read(actorUi, actor);
}

export async function hostTournament(s: OpenHarness, game: string) {
  await s.apply(signInWithGoogle, 'alice');
  await s.apply(startSpace, 'alice');
  const link = present(await s.read(readSpaceLink, 'alice'), 'space link');
  await s.apply(pickGame, 'alice', game);
  return { alice: await openTournamentMenu(s, 'alice'), link };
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
  await ui.get('game-history-tournaments').tap();
  return ui;
}

export async function restartEntrant(s: OpenHarness, link: string) {
  await s.apply(restartApp, 'bob');
  await s.apply(reopenSpaceLink, 'bob', link);
  return openTournament(s, 'bob');
}

export async function readyAndStart(s: OpenHarness, opponent = 'bob') {
  await s.read(bringToFront, opponent);
  const guest = await s.read(actorUi, opponent);
  await guest.get('game-session-ready').tap();
  await s.read(bringToFront, 'alice');
  const alice = await s.read(actorUi, 'alice');
  await alice.get('game-session-ready').tap();
  await alice.get('game-session-start').tap();
  await alice.get('game-session-board').expect.visible();
}

export async function acceptAndStart(s: OpenHarness, opponent = 'bob') {
  await s.read(bringToFront, opponent);
  const guest = await s.read(actorUi, opponent);
  await guest.get('game-session-black-accept').tap();
  await readyAndStart(s, opponent);
}
