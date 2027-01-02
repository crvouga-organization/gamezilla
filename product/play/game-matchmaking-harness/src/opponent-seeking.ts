import { findPositionRules } from '@platform/turn-game-shared/game-capabilities';
import {
  defaultMatchChoice,
  matchChoiceOf,
} from '@product/game-matchmaking-shared/match-choice';
import {
  TIME_CONTROLS,
  timeControlKey,
} from '@product/game-matchmaking-shared/time-control';
import { startSpace } from '@product/spaces-harness/space-actions';
import { tapSpaceBarControl } from '@product/spaces-harness/space-bar-gestures';
import {
  isInSpaceOnlyItsDeviceKnows,
  shownSpaceLink,
  takeSpaceLink,
} from '@product/spaces-harness/take-space-link';
import { Handles } from '@product/test-ids-shared/handles';
import {
  actorUi,
  ensureActor,
  pollUntil,
  scenarioAction,
  waitForActorRestart,
} from '@product/test-world-harness/actor-ui';
import { signInWithGoogle } from '@product/test-world-harness/auth-actions';
import {
  chooseSpaceGameAndMode,
  gameFamilyOf,
  setUpSpaceGame,
} from '@product/test-world-harness/game-tiles';
import type {
  HarnessActor,
  ProductHarness,
} from '@product/test-world-harness/harness';
import { playerIdOf } from '@product/test-world-harness/identity';
import { bringToFront } from '@product/test-world-harness/observations';
import { backToTabs } from '@product/test-world-harness/shell-actions';
import {
  forgetMultiplayerReply,
  sendMultiplayerCommand,
} from './multiplayer-commands';
import { MULTIPLAYER_SCREEN, openMultiplayerPlace } from './multiplayer-places';
import { multiplayerView } from './multiplayer-reads';
import { clockChoiceOf, requestGameOpponent } from './multiplayer-search-ui';
import { multiplayerSpaceId } from './multiplayer-spaces';
import { holdOpponentPool } from './opponent-pool-hold';
import { present } from './present-value';

function opponentSearch(name: string, space: 'local' | 'hosted') {
  return scenarioAction({
    name,
    act: async (s, actor: string, gameId: string, clockChoice?: string) => {
      await Promise.resolve(signInWithGoogle.act(s, actor));
      await Promise.resolve(backToTabs.act(s, actor));
      const prepareSpace = space === 'hosted' ? givenGameSpace : startSpace;
      await Promise.resolve(prepareSpace.act(s, actor));
      const ui = await actorUi(s, actor);
      await ui.get(Handles.spaceMode('multiplayer')).tap();
      await ui.get(MULTIPLAYER_SCREEN).expect.visible();
      await setUpSpaceGame(s, ui, gameId);
      const matched = s.harness.composition.app.turnGames.capability(
        gameId,
        'matchmaking'
      );
      if (matched === undefined)
        throw new Error(`${gameId} offers no finding an opponent`);
      await Promise.resolve(
        requestGameOpponent.act(
          s,
          actor,
          clockChoice ?? defaultMatchChoice(matched)
        )
      );
    },
  });
}

export const seekGameOpponent = opponentSearch('seekGameOpponent', 'hosted');
export const seekGameOpponentInLocalSpace = opponentSearch(
  'seekGameOpponentInLocalSpace',
  'local'
);

const SPACE_ARRIVAL_MS = 10_000;
const DEVICE_KNOWN_MS = 5_000;

export const givenGameSpace = scenarioAction({
  name: 'givenGameSpace',
  act: async (s, actor: string) => {
    const id = await multiplayerSpaceId(s, actor);
    if (id !== null) {
      await present(s.actors.get(actor), 's.actors.get(actor)').openLink(
        `/space/${id}`
      );
      return;
    }
    await Promise.resolve(startSpace.act(s, actor));
    const link = await shownSpaceLink(s, actor);
    if (link !== null) await takeSpaceLink(s, actor, link);
    await pollUntil(
      s,
      async () => ((await multiplayerSpaceId(s, actor)) === null ? null : true),
      { maxMs: SPACE_ARRIVAL_MS, description: `${actor}'s new space` }
    );
  },
});

const FINDING_SURFACES = [
  MULTIPLAYER_SCREEN,
  'multiplayer-game',
  'multiplayer-waiting',
  'multiplayer-find',
  'multiplayer-access-denial',
  'multiplayer-unavailable',
] as const;

export const GAME_SESSION_CONTENT = 'game-session-content';

const NOWHERE_TO_FIND = [Handles.spaceStopped, Handles.spaceNotFound] as const;

export function findingAnOpponentHandles(): readonly string[] {
  return [
    Handles.spaceMode('multiplayer'),
    Handles.navBack,
    Handles.spaceJoin,
    Handles.spaceLoading,
    Handles.spaceJoinPrompt,
    ...FINDING_SURFACES,
    ...NOWHERE_TO_FIND,
    GAME_SESSION_CONTENT,
    'game-back-stay',
  ];
}

function joinStepOf(visible: ReadonlySet<string>): string | null {
  return visible.has(Handles.spaceJoin) ? Handles.spaceJoin : null;
}

function wayBackIn(visible: ReadonlySet<string>): string | null {
  return (
    [Handles.spaceMode('multiplayer'), Handles.navBack].find((way) =>
      visible.has(way)
    ) ?? null
  );
}

type SearchRequirement = 'required' | 'optional';

export function findingAnOpponentStep(
  visible: ReadonlySet<string>,
  requirement: SearchRequirement
): 'arrived' | 'nowhere' | string | null {
  if (visible.has(Handles.spaceLoading)) return null;
  if (visible.has('game-back-stay')) return 'game-back-stay';
  if (FINDING_SURFACES.some((surface) => visible.has(surface)))
    return 'arrived';
  if (NOWHERE_TO_FIND.some((surface) => visible.has(surface)))
    return requirement === 'optional' ? 'arrived' : 'nowhere';
  if (visible.has(Handles.spaceJoinPrompt)) return joinStepOf(visible);
  if (visible.has(GAME_SESSION_CONTENT) && !visible.has(Handles.navBack))
    return 'arrived';
  return wayBackIn(visible);
}

type WayInNode = {
  tap(): Promise<void>;
  isVisible(): Promise<boolean>;
};

export async function tapWayIn(
  ui: { get(testId: string): WayInNode },
  step: string,
  tapNavBack: (handle: string) => Promise<void>
): Promise<void> {
  const node = ui.get(step);
  try {
    if (step === Handles.navBack) await tapNavBack(step);
    else await node.tap();
  } catch (error) {
    if (await node.isVisible()) throw error;
  }
}

export type FindingAnOpponentLook = {
  readonly visible: ReadonlySet<string>;
  readonly stage: string | null;
  readonly step: ReturnType<typeof findingAnOpponentStep>;
};

type LookNode = {
  isVisible(): Promise<boolean>;
  attribute(name: string): Promise<string | null>;
};

export async function lookTowardsFindingAnOpponent(
  ui: { get(testId: string): LookNode },
  requirement: SearchRequirement
): Promise<FindingAnOpponentLook> {
  const visible = new Set<string>();
  for (const handle of findingAnOpponentHandles())
    if (await ui.get(handle).isVisible()) visible.add(handle);
  const stage = visible.has(MULTIPLAYER_SCREEN)
    ? await ui.get(MULTIPLAYER_SCREEN).attribute('data-stage')
    : null;
  if (stage === 'loading') return { visible, stage, step: null };
  return {
    visible,
    stage,
    step: findingAnOpponentStep(visible, requirement),
  };
}

type Look = { readonly seen: string; times: number; readonly at: string };

type LookLog = {
  readonly looks: Look[];
  saw(seen: string): void;
  elapsed(): string;
};

function lookLogFor(s: ProductHarness): LookLog {
  const clock = s.session.ports.clock;
  const began = clock.now();
  const elapsed = (): string => `${String(clock.now() - began)}ms`;
  const looks: Look[] = [];
  const saw = (seen: string): void => {
    const last = looks.at(-1);
    if (last?.seen === seen) last.times += 1;
    else looks.push({ seen, times: 1, at: elapsed() });
  };
  return { looks, saw, elapsed };
}

const MAX_DESCRIBED_LOOKS = 40;

function describeLooks(looks: readonly Look[]): string {
  const shown =
    looks.length > MAX_DESCRIBED_LOOKS
      ? [
          {
            seen: '…',
            times: looks.length - MAX_DESCRIBED_LOOKS,
            at: '',
          },
          ...looks.slice(-MAX_DESCRIBED_LOOKS),
        ]
      : looks;
  return shown
    .map((look) => `${look.seen} x${String(look.times)} @${look.at}`)
    .join(' -> ');
}

type FindingLookContext = {
  readonly s: ProductHarness;
  readonly actor: string;
  readonly ui: HarnessActor['ui'];
  readonly gameId: string;
  readonly family: string;
  readonly requirement: SearchRequirement;
  readonly log: LookLog;
};

/** An open match of this game hides the picker behind a way back to it. */
async function goesBackToMatch(c: FindingLookContext): Promise<boolean> {
  const go = c.ui.get('return-to-game-go');
  if (!(await go.isVisible())) return false;
  const { game } = await multiplayerView(c.s, c.actor);
  const rules =
    game && findPositionRules(c.s.harness.composition.app.turnGames, game.fen);
  if (rules?.id !== c.gameId) return false;
  await go.tap();
  return true;
}

async function towardsFindingStep(
  c: FindingLookContext
): Promise<boolean | null> {
  await bringToFront(c.s, c.actor);
  const look = await lookTowardsFindingAnOpponent(c.ui, c.requirement);
  const { step } = look;
  c.log.saw(
    `[${[...look.visible].join(', ')}] stage=${String(look.stage)} step=${String(step)}`
  );
  if (step === 'arrived') {
    if (await goesBackToMatch(c)) return null;
    if (await chooseSpaceGameAndMode(c.s, c.ui, c.gameId)) return null;
    return true;
  }
  if (step === 'nowhere')
    throw new Error(`${c.actor}'s space has no finding an opponent left`);
  if (step === null) return null;
  await tapWayIn(c.ui, step, (handle) =>
    tapSpaceBarControl(c.ui, handle, 5_000)
  );
  c.log.saw(`tapped ${step} until ${c.log.elapsed()}`);
  if (
    step === Handles.spaceMode('multiplayer') &&
    (await c.ui.get(step).isVisible())
  )
    await c.ui.get(step).expect.hidden({ timeoutMs: 5_000 });
  if (step === 'game-back-stay') {
    await c.ui.get(step).expect.hidden({ timeoutMs: 5_000 });
    return true;
  }
  return null;
}

async function enterSpaceOf(
  s: ProductHarness,
  actor: string,
  requirement: SearchRequirement
): Promise<boolean> {
  const spaceId = await multiplayerSpaceId(s, actor);
  if (spaceId === null) {
    if (await isInSpaceOnlyItsDeviceKnows(s, actor)) return true;
    if (requirement === 'optional') return false;
    throw new Error(`${actor} has no space to play in`);
  }
  const device = present(s.actors.get(actor), 's.actors.get(actor)');
  if ((await device.currentPath()).includes(spaceId)) return true;
  await device.openLink(`/space/${spaceId}`);
  await waitForActorRestart(s, device);
  return true;
}

async function reachFindingAnOpponent(
  s: ProductHarness,
  actor: string,
  gameId: string,
  requirement: SearchRequirement
): Promise<void> {
  await holdOpponentPool(s);
  await ensureActor(s, actor);
  if (!(await enterSpaceOf(s, actor, requirement))) return;
  await s.session.waitForIdle();
  const context: FindingLookContext = {
    s,
    actor,
    ui: await actorUi(s, actor),
    gameId,
    family: gameFamilyOf(s, gameId),
    requirement,
    log: lookLogFor(s),
  };
  await pollUntil(s, () => towardsFindingStep(context), {
    maxMs: 15_000,
    stepMs: 1,
    description: async () =>
      `${actor} opens finding an opponent (saw ${describeLooks(context.log.looks)})`,
    actor,
  });
}

export const openFindingAnOpponent = scenarioAction({
  name: 'openFindingAnOpponent',
  act: (s, actor: string, gameId: string) =>
    reachFindingAnOpponent(s, actor, gameId, 'required'),
});

export const openMatchedGame = scenarioAction({
  name: 'openMatchedGame',
  act: async (s, actor: string, gameId: string) => {
    await ensureActor(s, actor);
    await bringToFront(s, actor);
    const screen = (await actorUi(s, actor)).get(MULTIPLAYER_SCREEN);
    const finished =
      (await screen.isVisible()) &&
      (await screen.attribute('data-stage')) === 'finished';
    if (!finished) await reachFindingAnOpponent(s, actor, gameId, 'required');
  },
});

export const openFindingAnOpponentIfAny = scenarioAction({
  name: 'openFindingAnOpponentIfAny',
  act: (s, actor: string, gameId: string) =>
    reachFindingAnOpponent(s, actor, gameId, 'optional'),
});

async function seekFromFindingAnOpponent(
  s: ProductHarness,
  actor: string,
  gameId: string,
  timeControl: string
) {
  await reachFindingAnOpponent(s, actor, gameId, 'optional');
  const ui = await actorUi(s, actor);
  if (await ui.get('multiplayer-access-denial').isVisible()) return;
  const choice = ui.get(
    `multiplayer-time-control-${timeControlKey(clockChoiceOf(timeControl))}`
  );
  if (
    matchChoiceOf(timeControl)?.clock === null &&
    (await openMultiplayerPlace(s, actor, 'home')) !== 'unreachable'
  ) {
    await forgetMultiplayerReply(s, actor);
    if (await staysOffline(s, actor)) return;
    await ui.get('multiplayer-find').tap();
    await s.session.waitForIdle();
    return;
  }
  await openMultiplayerPlace(s, actor, 'home');
  if (
    !TIME_CONTROLS.some((clock) => clock.id === clockChoiceOf(timeControl)) ||
    !(await ui.get('multiplayer-clock-select').isVisible())
  ) {
    await Promise.resolve(
      sendMultiplayerCommand.act(s, actor, {
        name: 'findChessOpponent',
        args: { timeControl, requestId: s.session.ports.createId() },
      })
    );
    return;
  }
  await forgetMultiplayerReply(s, actor);
  await ui.get('multiplayer-clock-select').tap();
  await choice.tap();
  if (await staysOffline(s, actor)) return;
  await ui.get('multiplayer-find').tap();
  await s.session.waitForIdle();
}

async function staysOffline(
  s: ProductHarness,
  actor: string
): Promise<boolean> {
  const ui = await actorUi(s, actor);
  const answer = await pollUntil(
    s,
    async () => {
      if ((await ui.get('multiplayer-find').attribute('disabled')) === null)
        return 'ready';
      return (await ui.get('multiplayer-offline').isVisible())
        ? 'offline'
        : null;
    },
    { maxMs: DEVICE_KNOWN_MS, description: 'the search to be offered', actor }
  );
  return answer === 'offline';
}

export const findGameOpponent = scenarioAction({
  name: 'findGameOpponent',
  act: async (s, actor: string, gameId: string, timeControl: string) => {
    await ensureActor(s, actor);
    if (
      (await multiplayerSpaceId(s, actor)) === null &&
      (await playerIdOf(s, actor)) !== null
    )
      await Promise.resolve(startSpace.act(s, actor));
    await seekFromFindingAnOpponent(s, actor, gameId, timeControl);
  },
});

export const findGameOpponentOutsideSpaces = scenarioAction({
  name: 'findGameOpponentOutsideSpaces',
  act: async (s, actor: string, gameId: string, timeControl: string) => {
    await ensureActor(s, actor);
    await seekFromFindingAnOpponent(s, actor, gameId, timeControl);
  },
});

export const stopSeekingOpponent = scenarioAction({
  name: 'stopSeekingOpponent',
  act: async (s, actor: string) => {
    const ui = await actorUi(s, actor);
    if (await ui.get('multiplayer-waiting-offline').isVisible()) return;
    if (await ui.get('multiplayer-waiting').isVisible()) {
      const stop = ui.get(Handles.navBack);
      await forgetMultiplayerReply(s, actor);
      const heldBack =
        (await stop.attribute('disabled')) !== null ||
        (await stop.attribute('aria-disabled')) === 'true';
      if (!heldBack) await stop.tap();
      return;
    }
    const { search } = await multiplayerView(s, actor);
    await Promise.resolve(
      sendMultiplayerCommand.act(s, actor, {
        name: 'stopFindingChessOpponent',
        args: {
          searchId: search?.search_id ?? 'no-search',
          requestId: s.session.ports.createId(),
        },
      })
    );
  },
});

export async function opponentSearchView(s: ProductHarness, actor: string) {
  const ui = await actorUi(s, actor);
  return {
    ...(await multiplayerView(s, actor)),
    waiting: await ui.get('multiplayer-waiting').isVisible(),
    board: await ui.get(Handles.multiplayerBoard).isVisible(),
  };
}

export const OPPONENT_SEEKING_ACTIONS = [
  seekGameOpponent,
  findGameOpponent,
  findGameOpponentOutsideSpaces,
  givenGameSpace,
  openFindingAnOpponent,
  openMatchedGame,
  stopSeekingOpponent,
];
