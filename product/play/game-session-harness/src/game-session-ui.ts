import type {
  GameSessionChoice,
  GameSessionInput,
} from '@product/game-session-shared/game-session-choice';
import {
  deviceControlExplanation,
  deviceControlStatus,
} from '@product/spaces-harness/space-device-control-ui';
import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';
import {
  bringToFront,
  partitioned,
} from '@product/test-world-harness/observations';
import { finishThisInstant } from '@product/test-world-harness/same-instant';
import { readGameSessionProbe } from './game-session-probe';
import { harnessGameAt, knownSetupAt } from './harness-game-of';
import { keepsOwnPrivateSetup } from './own-private-setups';
import { dealKnownHandsOnStart } from './room-draws';

export async function gameSessionReference(
  s: ProductHarness,
  actor: string,
  operation?: GameSessionInput['operation']
) {
  const probe = await readGameSessionProbe(s, actor);
  if (probe === null) throw new Error(`${actor} sees no Game Session screen`);
  const game =
    probe.current ??
    (operation === 'rematch' || operation === 'start' ? probe.cancelled : null);
  return {
    gameId: game?.id ?? null,
    revision: game?.revision ?? 0,
  };
}

const SYNC_WAIT_MS = 2000;

async function awaitOnlineSpace(
  s: ProductHarness,
  actor: string
): Promise<void> {
  const probe = await readGameSessionProbe(s, actor);
  if (probe?.current == null || probe.connected) return;
  if (partitioned(s).some((pair) => pair.split('|').includes(actor))) return;
  const game = harnessGameAt(s, probe.current.fen);
  if (
    game.shared.registration.rules.setup === undefined &&
    game.shared.turnGame?.rules.hands === undefined
  )
    return;
  for (let waited = 0; waited < SYNC_WAIT_MS; waited += 100) {
    await s.session.advanceTime(100);
    await s.harness.drainServerFetch();
    if ((await readGameSessionProbe(s, actor))?.connected === true) return;
  }
}

export async function sendGameSessionChoice(
  s: ProductHarness,
  actor: string,
  choice: GameSessionChoice
): Promise<string> {
  await awaitOnlineSpace(s, actor);
  await dealKnownHandsOnStart(s, actor, choice.operation);
  const ui = await actorUi(s, actor);
  await bringToFront(s, actor);
  const cancellingSetup =
    choice.operation === 'cancel' &&
    (await readGameSessionProbe(s, actor))?.current?.status === 'configuring';
  const raw = JSON.stringify(choice);
  await ui.get('game-session-command-input').clear();
  await ui.get('game-session-command-input').input(raw);
  await ui.get('game-session-command-send').key('enter');
  return waitGameSessionChoice(s, actor, raw, cancellingSetup);
}

async function blockedChoiceReason(s: ProductHarness, actor: string) {
  const control = await deviceControlStatus(s, actor);
  if (control === 'following' || control === 'offline') {
    const explanation = await deviceControlExplanation(s, actor);
    if (explanation === null)
      throw new Error(`${actor}'s disabled game controls have no explanation`);
    return explanation;
  }
  return null;
}

export async function waitGameSessionChoice(
  s: ProductHarness,
  actor: string,
  raw: string,
  cancellingSetup = false
): Promise<string> {
  const blocked = await blockedChoiceReason(s, actor);
  if (blocked !== null) return blocked;
  for (let turn = 0; turn < 1_000; turn += 1) {
    const probe = await readGameSessionProbe(s, actor);
    if (
      cancellingSetup &&
      !probe &&
      (await (await actorUi(s, actor)).get(Handles.gameChoices).isVisible())
    )
      return '';
    if (probe?.receipt.request === raw && !probe.receipt.pending)
      return probe.receipt.reason;
    if (probe?.receipt.request === raw && probe.waiting) return '';
    await finishThisInstant(s);
  }
  throw new Error(
    `${actor}'s game choice was never confirmed at the same instant`
  );
}

async function withKnownSetup(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput
): Promise<GameSessionInput> {
  if (input.operation !== 'setup' || input.setup !== '') return input;
  const probe = await readGameSessionProbe(s, actor);
  if (probe?.current == null || probe.mySide === null) return input;
  const setup = keepsOwnPrivateSetup(s, actor)
    ? probe.privateSetup?.arranged || undefined
    : knownSetupAt(s, probe.current.fen, probe.mySide);
  return setup === undefined ? input : { ...input, setup };
}

export async function chooseGameSession(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput
): Promise<string> {
  const dbgProbe = await readGameSessionProbe(s, actor);
  const dbgRef = await gameSessionReference(s, actor, input.operation);
  const dbgOut = await sendGameSessionChoice(s, actor, {
    ...(await withKnownSetup(s, actor, input)),
    ...dbgRef,
  });
  const dbgAfter = await readGameSessionProbe(s, actor);
  require('node:fs').appendFileSync('/home/chris-vouga/.cache/dbg4426.log', `${actor} ${JSON.stringify(input)} ref=${JSON.stringify(dbgRef)} before=${JSON.stringify({c:dbgProbe?.current?.id,st:dbgProbe?.current?.status,x:dbgProbe?.cancelled?.id})} reason=${JSON.stringify(dbgOut)} after=${JSON.stringify({c:dbgAfter?.current?.id,st:dbgAfter?.current?.status,err:dbgAfter?.error})}\n`);
  return dbgOut;
}

export async function configureGameSession(
  s: ProductHarness,
  actor: string,
  input: GameSessionInput
): Promise<void> {
  const reason = await chooseGameSession(s, actor, input);
  if (reason !== '')
    throw new Error(`could not establish ${input.operation}: ${reason}`);
}

export async function waitGameSessionSettled(
  s: ProductHarness,
  actor: string,
  before: number,
  returnedToMenu?: () => Promise<boolean>
): Promise<string> {
  for (let turn = 0; turn < 1_000; turn += 1) {
    const probe = await readGameSessionProbe(s, actor);
    if (probe === null && (await returnedToMenu?.())) return '';
    if (probe !== null && probe.settled > before) return probe.error;
    if (probe?.waiting === true) return '';
    await finishThisInstant(s);
  }
  throw new Error(`${actor}'s game operation never settled`);
}

export const attemptGameSession = scenarioAction({
  name: 'attemptGameSession',
  act: async (s, actor: string, input: GameSessionInput) => {
    await chooseGameSession(s, actor, input);
  },
});

export const configureGameSessionChoice = scenarioAction({
  name: 'configureGameSessionChoice',
  act: configureGameSession,
});

export const attemptGameSessionChoice = scenarioAction({
  name: 'attemptGameSessionChoice',
  act: async (s, actor: string, choice: GameSessionChoice) => {
    const { gameId, revision } = choice;
    await sendGameSessionChoice(s, actor, {
      ...(await withKnownSetup(s, actor, choice)),
      gameId,
      revision,
    });
  },
});
