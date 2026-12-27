import { expect } from 'bun:test';
import { readGameSessionDecline } from '@product/game-session-harness/game-session-decline';
import { readGameSessionName } from '@product/game-session-harness/game-session-names';
import {
  gameSessionInvitationShown,
  readGameSessionInvitation,
} from '@product/game-session-harness/game-session-reads';
import type { GameSessionSide } from '@product/game-session-shared/game-session-state';
import { GAME_SESSION_SIDES } from '@product/game-session-shared/game-session-state';
import { nameEveryoneSeesOf } from '@product/profile-harness/profile-ui-reads';
import { Then, When } from '@product/test-world-harness/define';
import {
  choose,
  current,
  identityOf,
  race,
  toldOf,
} from './game-session-set-up-world';

When(
  '{actor} invites {actor} to the {gameSide}',
  async (w, host: string, person: string, side: GameSessionSide) =>
    choose(w, host, {
      operation: 'invite',
      side,
      person: await identityOf(w, person),
    })
);
When(
  '{actor} revokes the invitation to the {gameSide}',
  async (w, host: string, side: GameSessionSide) =>
    choose(w, host, { operation: 'revoke', side })
);
When(
  '{actor} accepts the invitation to the {gameSide}',
  async (w, person: string, side: GameSessionSide) =>
    choose(w, person, { operation: 'accept', side })
);
When(
  '{actor} declines the invitation to the {gameSide}',
  async (w, person: string, side: GameSessionSide) =>
    choose(w, person, { operation: 'decline', side })
);
When(
  '{actor} accepts the invitation to the {gameSide} while {actor} revokes it',
  async (w, person: string, side: GameSessionSide, host: string) =>
    race(w, [
      { actor: person, choice: { operation: 'accept', side } },
      { actor: host, choice: { operation: 'revoke', side } },
    ])
);

Then(
  "{actor} sees {actor}'s invitation to play the {gameSide}",
  async (w, person: string, creator: string, side: GameSessionSide) => {
    const game = await current(w);
    const creatorId = await identityOf(w, creator);
    expect(game.creator).toBe(creatorId);
    expect(
      await w.s.until((s) => gameSessionInvitationShown(s, person, side), {
        pred: (shown) => shown,
      })
    ).toBe(true);
    const seated = GAME_SESSION_SIDES.find(
      (seat) => game[seat].person === creatorId
    );
    if (seated === undefined) return;
    const name = await w.s.read(readGameSessionName, creator, seated);
    expect(name).toBeTruthy();
    expect(
      await w.s.until((s) => readGameSessionInvitation(s, person, side), {
        pred: (text) => text?.includes(String(name)) === true,
      })
    ).toContain(String(name));
  }
);
Then(
  "{actor} does not see Alice's invitation to play the {gameSide}",
  async (w, person: string, side: GameSessionSide) => {
    expect(
      await w.s.until((s) => gameSessionInvitationShown(s, person, side), {
        pred: (shown) => !shown,
      })
    ).toBe(false);
  }
);

Then(
  '{actor} is told {actor} declined the invitation',
  async (w, host: string, person: string) => {
    const name = await w.s.read(nameEveryoneSeesOf, person);
    expect(
      await w.s.until((s) => readGameSessionDecline(s, host), {
        pred: (text) => text?.includes(String(name)) === true,
      })
    ).toContain('declined your invitation');
  }
);
Then(
  '{actor} is told that side is not their invitation',
  async (w, actor: string) => toldOf(w, actor, 'not your invitation')
);
Then(
  '{actor} is told the person must be in the space',
  async (w, actor: string) => toldOf(w, actor, 'person not in the space')
);
