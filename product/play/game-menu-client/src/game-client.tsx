import { assert } from '@platform/assert-shared/singleton';
import {
  deferredComponent,
  deferredModule,
} from '@platform/async-client/deferred-component';
import { assertGameCues } from '@platform/turn-game-shared/game-cue';
import { boardOnly } from '@platform/turn-game-shared/game-frame';
import type {
  GameBoardProps,
  GamePresentation,
} from '@platform/turn-game-shared/game-presentation';
import {
  type GameCapability,
  gameFamily,
  gameSides,
} from '@platform/turn-game-shared/game-rules';
import type { PuzzleFeedClient } from '@product/game-puzzle-client/puzzle-feed-client';
import type { PuzzlePacksClient } from '@product/game-puzzle-client/puzzle-packs-client';
import type {
  AnyGameRegistration,
  GameRegistration,
} from '@product/game-session-shared/game-definition';
import { assertGameDefinitions } from '@product/game-session-shared/game-definition';
import { MoveReview } from '@product/game-ui-client/game-subject';
import type { GameLesson } from '@product/how-to-play-client/lesson';
import {
  type CapabilityMap,
  createCapabilityMap,
} from '@product/spaces-shared/capability';
import type {
  GameClientAction,
  GameClientDefinition,
  GameClientMode,
  GameQuickActionKind,
} from '@product/spaces-shared/game';
import {
  gameSupportsMode,
  type SpaceModeDefinition,
} from '@product/spaces-shared/space-mode';
import type { Confirmation } from '@product/turn-game-client/move-confirmation';
import { reviewBoardMoves } from '@product/turn-game-client/turn-games-context';
import type { JSX } from '@solidjs/web';
import type { Accessor } from 'solid-js';
import { GAME_CAPABILITY } from './game-capabilities';
import {
  assertQuickActions,
  buildGameClientActions,
} from './game-client-actions';
import {
  assertContentFrame,
  assertFrame,
  presetChanges,
} from './game-frame-contract';
import {
  createDailyFacet,
  createHistoryFacet,
} from './game-history-home-screen-view';
import { warmInTurn } from './game-menu-downloads';
import { assertGameSettings, type GameSettings } from './game-settings';
import {
  DeferredDailyPuzzlePlay,
  DeferredPuzzleChallenge,
  DeferredPuzzleFeedPlay,
  GameSettingsScreen,
  MultiplayerScreen,
  PuzzlePacksExperience,
  preloadPlayScreens,
  SHARED_GAME_SCREEN,
} from './shared-game-screens';
import { SPACE_MODE_DEFINITIONS } from './space-modes';

export {
  type ConfirmedSimulationFrame,
  useConfirmedSimulation,
} from '@product/game-session-client/confirmed-simulation';

const PuzzleSessionEffects = deferredComponent(
  () => import('@product/game-puzzle-client/puzzle-frame'),
  'PuzzleSessionEffects'
);

export type GameClientPresentation = Omit<GamePresentation<JSX.Element>, 'id'>;

type GameClientPuzzleFeed<C> = 'puzzles' extends keyof C
  ? undefined extends C['puzzles' & keyof C]
    ? { readonly puzzleFeed?: PuzzleFeedClient }
    : { readonly puzzleFeed: PuzzleFeedClient }
  : { readonly puzzleFeed?: never };

type GameClientPuzzlePacks<G extends AnyGameRegistration> =
  NonNullable<G['puzzlePacks']> extends never
    ? { readonly puzzlePacks?: never }
    : undefined extends G['puzzlePacks']
      ? { readonly puzzlePacks?: PuzzlePacksClient }
      : { readonly puzzlePacks: PuzzlePacksClient };

export type GameClient<G extends AnyGameRegistration = AnyGameRegistration> =
  G extends AnyGameRegistration
    ? GameClientParts & { readonly shared: G } & (G extends GameRegistration<
          infer C
        >
          ? {
              readonly presentation: GameClientPresentation;
            } & GameClientPuzzleFeed<C>
          : { readonly presentation?: never; readonly puzzleFeed?: never }) &
        GameClientPuzzlePacks<G>
    : never;

type GameClientParts = {
  readonly title: string;
  readonly caption: string;
  readonly subtitle: () => JSX.Element;
  readonly loadBoardAssets?: () => Promise<unknown>;
  readonly lesson?: GameLesson;
  readonly settings?: GameSettings;
  readonly importedHistory?: {
    readonly label: () => string;
    readonly Screen: () => JSX.Element;
  };
  readonly mode?: GameClientMode;
  readonly quickActions?: readonly GameQuickActionKind[];
};

function offersAny(
  game: GameClient,
  capabilities: readonly GameCapability[]
): boolean {
  const offered = game.shared.registration?.capabilities;
  return capabilities.some((each) => offered?.[each] !== undefined);
}

function fetchedAsPart(
  companion: GameClientPresentation['companion']
): Pick<GameClientPresentation, 'companion'> {
  return companion === undefined
    ? {}
    : { companion: deferredModule(companion).load };
}

function preloadPuzzleScreens(): Promise<unknown> {
  return Promise.all([
    DeferredPuzzleFeedPlay.preload(),
    DeferredDailyPuzzlePlay.preload(),
    DeferredPuzzleChallenge.preload(),
  ]);
}

function createScreenWarmer(game: GameClient): () => Promise<void> {
  const plays = offersAny(game, ['vs-bot', 'vs-human']);
  const matches = offersAny(game, ['matchmaking']);
  return warmInTurn([
    [plays ? preloadPlayScreens : undefined, game.loadBoardAssets],
    [
      game.settings === undefined ? undefined : GameSettingsScreen.preload,
      game.puzzlePacks === undefined
        ? undefined
        : PuzzlePacksExperience.preload,
      matches ? () => MultiplayerScreen.preload() : undefined,
      game.puzzleFeed === undefined ? undefined : preloadPuzzleScreens,
    ],
  ]);
}

function registerPlayCapabilities(
  builder: ReturnType<typeof createCapabilityMap>,
  game: GameClient
): void {
  const id = game.shared.id;
  const caps = game.shared.registration?.capabilities;
  if (caps?.matchmaking !== undefined)
    builder.set(GAME_CAPABILITY.matchmaking, { gameId: id });
  if (caps?.['vs-human'] !== undefined)
    builder.set(GAME_CAPABILITY.vsHuman, { gameId: id });
  if (caps?.['vs-bot'] !== undefined) {
    const registration = game.shared.registration;
    const frame = game.presentation?.frame;
    builder.set(GAME_CAPABILITY.vsBot, {
      gameId: id,
      requiresConnection: registration?.rules.setup !== undefined,
      presets: frame?.presets,
      presetChanges:
        registration !== undefined && frame?.presets !== undefined
          ? (preset) => presetChanges(registration, frame, preset)
          : undefined,
    });
  }
  if (caps?.history !== undefined && caps['vs-human'] !== undefined)
    builder.set(GAME_CAPABILITY.tournaments, { gameId: id });
}

function registerSupportCapabilities(
  builder: ReturnType<typeof createCapabilityMap>,
  game: GameClient
): void {
  const daily = createDailyFacet(game);
  if (daily !== undefined) builder.set(GAME_CAPABILITY.dailyPuzzle, daily);
  const history = createHistoryFacet(game);
  if (history !== undefined) builder.set(GAME_CAPABILITY.history, history);
  if (game.presentation?.Study !== undefined)
    builder.set(GAME_CAPABILITY.study, { Component: game.presentation.Study });
  if (game.lesson !== undefined) {
    const bots = game.shared.registration?.capabilities['vs-bot']?.bots;
    builder.set(GAME_CAPABILITY.lesson, {
      lesson: game.lesson,
      summary: game.subtitle,
      cues: game.puzzlePacks?.cues ?? game.presentation?.cues,
      easyBot:
        Boolean(bots?.difficulties.includes('easy')) &&
        game.lesson.some((step) => step.suggest),
    });
  }
  if (game.settings !== undefined)
    builder.set(GAME_CAPABILITY.settings, { settings: game.settings });
}

function buildGameCapabilities(game: GameClient): CapabilityMap {
  const builder = createCapabilityMap();
  registerPlayCapabilities(builder, game);
  if (game.shared.puzzlePacks !== undefined && game.puzzlePacks !== undefined) {
    const facet = {
      content: game.shared.puzzlePacks,
      client: game.puzzlePacks,
    };
    builder.set(GAME_CAPABILITY.puzzlePacks, facet);
    builder.set(GAME_CAPABILITY.puzzleBuild, facet);
  }
  if (game.puzzleFeed !== undefined)
    builder.set(GAME_CAPABILITY.puzzleFeed, { client: game.puzzleFeed });
  registerSupportCapabilities(builder, game);
  return builder.seal();
}

class DefinedGameClient implements GameClientDefinition {
  readonly #defined = true;
  readonly id: string;
  readonly title: string;
  readonly caption: string;
  readonly players: number;
  readonly bots: boolean;
  readonly actions: readonly GameClientAction[];
  readonly capabilities: CapabilityMap;
  readonly modes: readonly SpaceModeDefinition[];
  declare readonly offlineDisabledModes?: ReadonlySet<string>;
  declare readonly family?: string;
  declare readonly mode?: GameClientMode;
  declare readonly presentation?: GamePresentation<JSX.Element>;
  declare readonly puzzlePacks?: PuzzlePacksClient;
  readonly lesson: GameLesson | undefined;
  readonly preloadMenu: () => Promise<unknown>;
  declare readonly puzzleFeed?: PuzzleFeedClient;
  declare readonly SessionEffects?: () => JSX.Element;

  constructor(game: GameClient) {
    const id = game.shared.id;
    assert.nonEmptyString(id, 'game client id must be non-empty');
    this.id = id;
    this.lesson = game.lesson;
    this.title = game.title;
    this.caption = game.caption;
    this.actions = buildGameClientActions(game);
    this.bots =
      'capabilities' in game.shared &&
      game.shared.capabilities['vs-bot'] !== undefined;
    const rules = game.shared.registration?.rules;
    this.players = rules === undefined ? 1 : gameSides(rules).length;
    if (rules !== undefined) this.family = gameFamily(rules);
    if (game.mode !== undefined) this.mode = game.mode;
    if (rules?.setup !== undefined)
      this.offlineDisabledModes = new Set([SHARED_GAME_SCREEN.vsBot]);
    if (game.presentation !== undefined)
      this.presentation = {
        ...game.presentation,
        ...fetchedAsPart(game.presentation.companion),
        id,
      };
    if (game.puzzlePacks !== undefined) this.puzzlePacks = game.puzzlePacks;
    this.capabilities = buildGameCapabilities(game);
    this.modes = SPACE_MODE_DEFINITIONS.filter((mode) =>
      gameSupportsMode(mode, this)
    );
    this.preloadMenu = createScreenWarmer(game);
    const puzzleFeed = game.puzzleFeed;
    if (puzzleFeed !== undefined) {
      this.puzzleFeed = puzzleFeed;
      this.SessionEffects = () => (
        <PuzzleSessionEffects gameId={id} puzzleFeed={puzzleFeed} />
      );
    }
  }

  static made(value: unknown): value is DefinedGameClient {
    return typeof value === 'object' && value !== null && #defined in value;
  }
}

export type GameClientRegistration<
  G extends AnyGameRegistration = AnyGameRegistration,
> = DefinedGameClient &
  GameClientPuzzlePacks<G> &
  (G extends GameRegistration
    ? { readonly presentation: GamePresentation<JSX.Element> }
    : unknown);

function assertPuzzlesPart(game: GameClient): void {
  assertPuzzleOffer(game);
  assertPuzzleCatalogue(game);
}

function assertPuzzleOffer(game: GameClient): void {
  const id = game.shared.id;
  const offered = game.shared.registration?.capabilities.puzzles !== undefined;
  if (offered && game.puzzleFeed === undefined)
    throw new Error(
      `${id}: the game offers puzzles (capabilities.puzzles) but its client has no puzzleFeed part — give defineGameClient puzzleFeed: { Board, … }`
    );
  if (!offered && game.puzzleFeed !== undefined)
    throw new Error(
      `${id}: the client has a puzzleFeed part but the game offers no puzzles — add capabilities.puzzles to its defineGame, or leave the part out`
    );
  if (
    game.puzzleFeed !== undefined &&
    typeof game.puzzleFeed.Board !== 'function'
  )
    throw new Error(
      `${id}: puzzleFeed.Board is missing — the platform's puzzle screens show the game's own board`
    );
}

function assertPuzzleCatalogue(game: GameClient): void {
  const id = game.shared.id;
  const source =
    game.shared.registration?.capabilities.puzzles?.source !== undefined;
  const copy = game.puzzleFeed?.catalogue !== undefined;
  if (source && !copy)
    throw new Error(
      `${id}: the game loads its catalogue from a file (puzzles.source) but its client has no puzzleFeed.catalogue — name the file for the loader`
    );
  if (!source && copy)
    throw new Error(
      `${id}: the client has puzzleFeed.catalogue but the game loads no catalogue file — add puzzles.source to its defineGame, or leave the copy out`
    );
}

function assertSetupBoard(game: GameClient): void {
  const id = game.shared.id;
  const setups = game.shared.registration?.rules.setup !== undefined;
  const board = game.presentation?.SetupBoard;
  if (setups && typeof board !== 'function')
    throw new Error(
      `${id}: its sides prepare private setups (rules.setup) but its presentation has no SetupBoard — the shared screens show the game's own setup board`
    );
  if (!setups && board !== undefined)
    throw new Error(
      `${id}: the presentation has a SetupBoard but its rules have no private setup — add rules.setup, or leave the board out`
    );
}

function assertFrames(game: GameClient): void {
  const rules = game.shared.registration?.rules;
  if (rules !== undefined && game.presentation !== undefined)
    assertFrame(game.shared.id, rules, game.presentation.frame);
  if (game.puzzlePacks !== undefined)
    assertContentFrame(game.shared.id, game.puzzlePacks);
}

function assertCues(game: GameClient): void {
  for (const part of [game.presentation, game.puzzlePacks])
    if (part !== undefined) assertGameCues(game.shared.id, part.cues);
}

export function defineGameClient<G extends AnyGameRegistration>(
  game: GameClient<G> & { readonly shared: G }
): GameClientRegistration<G>;
export function defineGameClient<G extends AnyGameRegistration>(
  game: GameClient<G> & { readonly shared: G }
): DefinedGameClient {
  assertGameDefinitions('defineGameClient.shared', [game.shared]);
  assertContentPart(game);
  assertPuzzlesPart(game);
  assertSetupBoard(game);
  assertFrames(game);
  assertCues(game);
  assertQuickActions(game);
  if (
    game.shared.registration?.capabilities.matchmaking?.clockChoices === true &&
    typeof game.presentation?.timeoutDrawDescription !== 'function'
  )
    throw new Error(
      `${game.shared.id}: clock choices need presentation.timeoutDrawDescription`
    );
  assertNoOwnScreens(game);
  if (game.settings !== undefined)
    assertGameSettings(game.shared.id, game.settings);
  return new DefinedGameClient(game);
}

const OWN_SCREEN_PARTS = ['choices', 'screens', 'Frame', 'SessionEffects'];

function assertNoOwnScreens(game: GameClient): void {
  for (const part of OWN_SCREEN_PARTS)
    if (part in game)
      throw new Error(
        `${game.shared.id}: ${part} is not part of defineGameClient — every game is shown through the platform's template screens; declare settings rows or a capability instead`
      );
}

function assertContentPart(game: GameClient): void {
  const content = game.puzzlePacks;
  if (game.shared.puzzlePacks === undefined && content !== undefined)
    throw new Error(
      `${game.shared.id}: the client offers puzzle rendering but the game offers no puzzle content`
    );
  if (
    game.shared.puzzlePacks !== undefined &&
    typeof content?.Player !== 'function'
  )
    throw new Error(
      `${game.shared.id}: puzzlePacks.Player is required for its puzzle rules`
    );
  if (
    content?.authoring !== undefined &&
    (typeof content.authoring.Editor !== 'function' ||
      typeof content.authoring.initialDefinition !== 'function')
  )
    throw new Error(
      `${game.shared.id}: puzzle authoring requires its Editor and initialDefinition`
    );
  if (content?.Preview !== undefined && typeof content.Preview !== 'function')
    throw new Error(
      `${game.shared.id}: puzzlePacks.Preview must be a component`
    );
}

export function assertGameClientDefinitions(
  registry: string,
  clients: readonly unknown[]
): void {
  const made: DefinedGameClient[] = [];
  for (const [index, client] of clients.entries()) {
    if (DefinedGameClient.made(client)) {
      made.push(client);
      continue;
    }
    const id =
      typeof client === 'object' && client !== null && 'id' in client
        ? String(client.id)
        : '?';
    throw new Error(
      `${registry}[${String(index)}] (${id}) was not made by defineGameClient — register the game's defineGameClient(...) value itself, never a copy or a hand-built client`
    );
  }
  assertModesOfferedOnce(registry, made);
}

function assertModesOfferedOnce(
  registry: string,
  clients: readonly DefinedGameClient[]
): void {
  const families = Map.groupBy(clients, (client) => client.family ?? client.id);
  for (const [family, modes] of families) {
    if (modes.length === 1) continue;
    const named = modes.flatMap((mode) =>
      mode.mode === undefined ? [] : [mode.mode]
    );
    if (named.length !== modes.length)
      throw new Error(
        `${registry}: ${family} has ${String(modes.length)} modes, so each needs mode: { game, name } — a game is offered once and its mode chosen among its choices`
      );
    if (new Set(named.map((mode) => mode.game)).size !== 1)
      throw new Error(
        `${registry}: the modes of ${family} name the game differently`
      );
    if (new Set(named.map((mode) => mode.name)).size !== named.length)
      throw new Error(`${registry}: two modes of ${family} share a name`);
    const stray = modes.find(
      (mode) => mode.id !== family && !mode.id.startsWith(`${family}-`)
    );
    if (stray !== undefined)
      throw new Error(
        `${registry}: ${stray.id} is a mode of ${family}, so its id starts ${family}- — a mode is found under its game's tile by its id`
      );
    if (!modes.some((mode) => mode.id === family))
      throw new Error(
        `${registry}: no mode of ${family} has the id ${family} — the game's one tile opens that mode`
      );
  }
}

export function confirmableBoard(
  Board: (props: GameBoardProps) => JSX.Element,
  usePreference: () => Accessor<Confirmation>,
  describe: (action: string) => string
) {
  return boardOnly((props) => (
    <MoveReview testId={props.testId} describe={describe}>
      {(clock) => {
        const move = reviewBoardMoves(props, usePreference(), clock);
        return {
          board: Board(move.board),
          pending: move.pending,
          confirm: move.confirm,
          cancel: move.cancel,
        };
      }}
    </MoveReview>
  ));
}
