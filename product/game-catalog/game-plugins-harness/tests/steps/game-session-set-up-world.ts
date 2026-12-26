import { expect } from 'bun:test';
import { operateGameSession } from '@product/game-session-harness/game-session-controls';
import { readGameSessionIdentity } from '@product/game-session-harness/game-session-identity';
import type { GameSessionLineup } from '@product/game-session-harness/game-session-lineup';
import { joinGameSessions } from '@product/game-session-harness/game-session-lineup';
import { readGameSessionProbe } from '@product/game-session-harness/game-session-probe';
import { raceGameSessionChoices } from '@product/game-session-harness/game-session-race';
import { configureGameSessionChoice } from '@product/game-session-harness/game-session-ui';
import type {
  GameSessionChoice,
  GameSessionInput,
} from '@product/game-session-shared/game-session-choice';
import type {
  GameSession,
  GameSessionSide,
} from '@product/game-session-shared/game-session-state';
import { deviceControlStatus } from '@product/spaces-harness/space-device-control-ui';
import { readSpaceLink } from '@product/spaces-harness/spaces-ui-reads';
import type { ProductHarness } from '@product/test-world-harness/harness';
import { shownText } from '@product/test-world-harness/observations';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';
import { backToGameSessions, gameOf, hostOf, view } from './game-world';

export function clockChoice(text: string): {
  minutes: number;
  increment: number;
} {
  const [minutes, increment] = text.split('+').map(Number);
  if (minutes === undefined || increment === undefined)
    throw new Error(`a clock choice reads like 5+2, not "${text}"`);
  return { minutes, increment };
}

export async function choose(
  w: HarnessWorld,
  actor: string,
  input: GameSessionInput
): Promise<void> {
  await w.s.apply(operateGameSession, actor, input);
}

export async function chosen(
  w: HarnessWorld,
  actor: string,
  input: GameSessionInput
): Promise<void> {
  await w.s.apply(configureGameSessionChoice, actor, input);
  if (input.operation === 'cancel') await backToGameSessions(w, actor);
}

export async function inSpace(w: HarnessWorld, person: string): Promise<void> {
  await w.s.apply(joinGameSessions, gameOf(w).shared.id, hostOf(w), person);
}

export async function identityOf(
  w: HarnessWorld,
  person: string
): Promise<string> {
  const seen = await w.s.read(readGameSessionProbe, person);
  return seen?.myId || (await w.s.read(readGameSessionIdentity, person));
}

export async function current(
  w: HarnessWorld,
  includeCancelled = false
): Promise<GameSession> {
  await backToGameSessions(w, hostOf(w));
  const seen = await view(w, hostOf(w));
  const game = seen.current ?? (includeCancelled ? seen.cancelled : null);
  if (game === null) throw new Error('The host sees no game session');
  return game;
}

export async function seatOf(
  w: HarnessWorld,
  person: string
): Promise<{ readonly kind: 'person'; readonly person: string }> {
  return { kind: 'person', person: await identityOf(w, person) };
}

export async function readySidesOf(
  w: HarnessWorld,
  actor: string
): Promise<readonly GameSessionSide[]> {
  const game = await current(w);
  const id = await identityOf(w, actor);
  return game.ready.filter((side) => game[side].person === id);
}

export async function race(
  w: HarnessWorld,
  attempts: readonly {
    readonly actor: string;
    readonly choice: GameSessionInput;
  }[]
): Promise<void> {
  const game = await current(w);
  const link = await w.s.read(readSpaceLink, hostOf(w));
  const spaceId = link?.split('/space/')[1];
  if (spaceId === undefined) throw new Error('The host is not in a space');
  await w.s.apply(raceGameSessionChoices, {
    spaceId,
    choices: attempts.map(({ actor, choice }) => ({
      actor,
      choice: {
        ...choice,
        gameId: game.id,
        revision: game.revision,
      } satisfies GameSessionChoice,
    })),
  });
}

export async function expectConnectionNeeded(
  w: HarnessWorld,
  actor: string
): Promise<void> {
  const game = await view(w, actor);
  if (game.error !== '') {
    expect(game.error).toBe('connection needed');
    return;
  }
  expect(game.connected).toBe(false);
  expect(game.waiting).toBe(false);
  expect(game.gates['move']).toBe(false);
  expect(await w.s.read(deviceControlStatus, actor)).toBe('offline');
  expect(await w.s.read(shownText, actor, ['space-device-notice'])).toContain(
    'Play paused until you reconnect'
  );
}

export async function toldOf(
  w: HarnessWorld,
  actor: string,
  ...reasons: readonly string[]
): Promise<void> {
  expect(reasons).toContain((await view(w, actor)).error);
}

export function settingUp(
  host: string,
  second: string | 'open' = 'open'
): GameSessionLineup {
  return {
    host,
    first: host,
    second,
    watchers: second === 'open' ? ['bob'] : [],
    ready: false,
    active: false,
  };
}

export function settingUpAgainstBots(host: string): GameSessionLineup {
  return {
    host,
    first: host,
    second: 'bot',
    third: 'bot',
    fourth: 'bot',
    ready: false,
    active: false,
  };
}

export async function sideShownTo(
  s: ProductHarness,
  person: string
): Promise<GameSessionSide | null> {
  if (!s.actors.has(person)) return null;
  return (await readGameSessionProbe(s, person))?.mySide ?? null;
}
