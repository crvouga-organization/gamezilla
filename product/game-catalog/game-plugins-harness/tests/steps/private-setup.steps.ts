import { expect } from 'bun:test';
import { inMatchedGame } from '@product/game-matchmaking-harness/matched-game-world';
import { shownBoardPosition } from '@product/game-matchmaking-harness/multiplayer-review';
import {
  gameHistoryReviewPosition,
  openGameHistoryRecord,
} from '@product/game-session-harness/game-session-history';
import {
  anotherCompleteSetup,
  changeGameSessionPrivateSetup,
  chooseGameSessionPrivateSetup,
  gameSessionPrivateSetupShown,
} from '@product/game-session-harness/game-session-private-setup';
import { readGameSessionScreen } from '@product/game-session-harness/game-session-screen';
import {
  changeMatchedPrivateSetup,
  chooseMatchedPrivateSetup,
  matchedSideReadinessShown,
  ownMatchedPrivateSetup,
  showMatchedGame,
} from '@product/game-session-harness/matched-game-private-setup';
import { privateSetupsReaching } from '@product/game-session-harness/private-setup-reach';
import { gameSessionSetupReadySides } from '@product/game-session-shared/game-session-state';
import { Given, Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { toldOf } from './game-session-set-up-world';
import { turnGameOf } from './game-world';
import { told } from './matched-game';
import {
  arrangeKnownSetup,
  INCOMPLETE,
  knownSetups,
  leaveSetupIncomplete,
  opposingSetups,
  rememberSetup,
  revealedAfter,
  setupOf,
  setupStatusOf,
  sideOfPerson,
} from './private-setup-world';

const BEFORE_CHANGE = 'private-setup:before-change';

async function ownShown(w: HarnessWorld, actor: string) {
  if (inMatchedGame(w)) return w.s.read(ownMatchedPrivateSetup, actor);
  return w.s.read(gameSessionPrivateSetupShown, actor);
}

async function seesNone(
  w: HarnessWorld,
  viewer: string,
  hidden: readonly string[]
) {
  if (!inMatchedGame(w)) {
    const shown = await w.s.read(gameSessionPrivateSetupShown, viewer);
    for (const setup of hidden) {
      expect(shown.own).not.toBe(setup);
      expect(shown.arranged).not.toBe(setup);
    }
  } else
    for (const setup of hidden)
      expect(await w.s.read(ownMatchedPrivateSetup, viewer)).not.toBe(setup);
  expect(await w.s.read(privateSetupsReaching, viewer, hidden)).toEqual([]);
}

Given('{actor} has a complete private setup', async (w, actor: string) =>
  arrangeKnownSetup(w, actor)
);
Given("{actor}'s private setup is incomplete", async (w, actor: string) =>
  leaveSetupIncomplete(w, actor)
);

When('{actor} changes his/her private setup', async (w, actor: string) => {
  w.memo.set(BEFORE_CHANGE, await ownShown(w, actor));
  const setup = anotherCompleteSetup(turnGameOf(w), [
    await setupOf(w, actor),
    ...Object.values(knownSetups(w)),
  ]);
  w.memo.set('private-setup:change', setup);
  await w.s.apply(
    inMatchedGame(w)
      ? changeMatchedPrivateSetup
      : changeGameSessionPrivateSetup,
    actor,
    setup
  );
  rememberSetup(w, actor, setup);
});

When('{actor} chooses his/her private setup', async (w, actor: string) => {
  await w.s.apply(
    inMatchedGame(w)
      ? chooseMatchedPrivateSetup
      : chooseGameSessionPrivateSetup,
    actor
  );
});

Then(
  '{actor} is told his/her chosen private setup is final',
  async (w, actor: string) => {
    if (inMatchedGame(w)) await told(w, actor, 'CHESS_SETUP_CHOSEN');
    else await toldOf(w, actor, 'your setup is already chosen');
  }
);

Then(
  '{actor} is told his/her private setup is incomplete',
  async (w, actor: string) => {
    expect(await setupStatusOf(w, actor)).toBe(INCOMPLETE);
  }
);
Then("{actor}'s private setup is unchanged", async (w, actor: string) => {
  expect(await ownShown(w, actor)).toEqual<unknown>(w.memo.get(BEFORE_CHANGE));
});
Then(
  "{actor} and {actor} cannot see {actor}'s private setup",
  async (w, first: string, second: string, owner: string) => {
    const hidden = [await setupOf(w, owner)];
    await seesNone(w, first, hidden);
    await seesNone(w, second, hidden);
  }
);
Then('{actor} cannot see either private setup', async (w, viewer: string) => {
  await seesNone(w, viewer, Object.values(knownSetups(w)));
});
Then(
  "{actor} cannot see the rest of {actor}'s private setup",
  async (w, viewer: string, owner: string) => {
    await seesNone(w, viewer, [await setupOf(w, owner)]);
  }
);
Then(
  "{actor} sees her own private setup and what play revealed of {actor}'s",
  async (w, actor: string, other: string) => {
    const [own, hidden] = await opposingSetups(w, actor, other);
    expect(await w.s.read(privateSetupsReaching, actor, [own, hidden])).toEqual(
      [own]
    );
    if (inMatchedGame(w)) {
      expect(await w.s.read(ownMatchedPrivateSetup, actor)).toBe(own);
      expect(await w.s.read(shownBoardPosition, actor)).toBe(
        revealedAfter(w, 1)
      );
      return;
    }
    await w.s.apply(openGameHistoryRecord, actor);
    expect(await w.s.read(gameHistoryReviewPosition, actor)).toBe(
      revealedAfter(w, 1)
    );
  }
);

async function seesReady(w: HarnessWorld, viewer: string, person: string) {
  const side = await sideOfPerson(w, person);
  if (inMatchedGame(w)) {
    await w.s.apply(showMatchedGame, viewer);
    await w.s.until((s) => matchedSideReadinessShown(s, viewer, side), {
      pred: (ready) => ready === true,
    });
    return;
  }
  await w.s.until((s) => readGameSessionScreen(s, viewer), {
    pred: (screen) =>
      screen?.current != null &&
      gameSessionSetupReadySides(screen.current).includes(side),
  });
}

Then(
  '{actor} and {actor} see {actor} is ready',
  async (w, first: string, second: string, person: string) => {
    await seesReady(w, first, person);
    await seesReady(w, second, person);
  }
);
