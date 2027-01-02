import { describe, expect, test } from 'bun:test';
import { present } from '@platform/assert-shared/present';
import {
  assertRoomModuleName,
  ROOM_ERROR_TYPE,
  type RoomState,
} from '@platform/room-shared/types';
import {
  capabilityIdsMap,
  createCapabilityMap,
  defineCapability,
  EMPTY_CAPABILITIES,
} from '../src/capability';
import type { GameDefinition, HeldGame } from '../src/game';
import {
  CLASSROOM_SCREEN,
  GAME_HOME_SCREEN,
  GamesRoomAttr,
  SelectGame,
} from '../src/games';
import {
  buildSpaceModeCatalog,
  createSpaceModeRegistry,
  gameSupportsModeOffline,
  type SpaceModeGameSummary,
  type SpaceModeOutline,
} from '../src/space-mode';
import { createSpaceModule } from '../src/space-module';

const BOT_MODE: SpaceModeOutline = {
  id: 'vs-bot',
  order: 30,
  group: 'play',
  subject: 'automation',
  label: () => 'Play a bot',
  requiredCapabilities: ['vs-bot'],
  quickPlayKinds: ['computer'],
  offlineCapable: true,
};

const MATCH_MODE: SpaceModeOutline = {
  id: 'multiplayer',
  order: 10,
  group: 'play',
  subject: 'matchmaking',
  label: () => 'Find a match',
  requiredCapabilities: ['matchmaking'],
  quickPlayKinds: ['person'],
};

const PACKS_MODE: SpaceModeOutline = {
  id: 'puzzle-library',
  order: 40,
  group: 'puzzles',
  subject: 'archive',
  label: () => 'Puzzle Packs',
  requiredCapabilities: ['puzzle-packs'],
  quickPlayKinds: ['puzzle'],
  offlineCapable: true,
};

const FEED_MODE: SpaceModeOutline = {
  id: 'puzzle',
  order: 50,
  group: 'puzzles',
  subject: 'puzzle',
  label: () => 'Puzzle Feed',
  requiredCapabilities: ['puzzle-feed'],
  quickPlayKinds: ['puzzle'],
};

const HISTORY_MODE: SpaceModeOutline = {
  id: 'history',
  order: 130,
  group: 'support',
  subject: 'history',
  label: () => 'History and stats',
  requiredCapabilities: ['history'],
  subScreens: ['game-history', 'stats'],
};

const SAMPLE_MODES: readonly SpaceModeOutline[] = [
  BOT_MODE,
  MATCH_MODE,
  PACKS_MODE,
  FEED_MODE,
  HISTORY_MODE,
];

const ALPHA: SpaceModeGameSummary = {
  id: 'alpha',
  title: 'Alpha',
  players: 2,
  bots: true,
  family: 'alpha',
  capabilities: capabilityIdsMap([
    'matchmaking',
    'vs-bot',
    'puzzle-feed',
    'history',
  ]),
};

const BETA: SpaceModeGameSummary = {
  id: 'beta',
  title: 'Beta 2p',
  players: 2,
  bots: true,
  family: 'beta',
  mode: { game: 'Beta', name: '2 players' },
  capabilities: capabilityIdsMap([
    'matchmaking',
    'vs-bot',
    'puzzle-packs',
    'history',
  ]),
};

const BETA_4: SpaceModeGameSummary = {
  id: 'beta-4',
  title: 'Beta 4p',
  players: 4,
  bots: true,
  family: 'beta',
  mode: { game: 'Beta', name: '4 players' },
  capabilities: capabilityIdsMap(['matchmaking', 'vs-bot', 'history']),
};

const GAMMA: SpaceModeGameSummary = {
  id: 'gamma',
  title: 'Gamma',
  players: 1,
  bots: false,
  capabilities: capabilityIdsMap(['puzzle-packs', 'history']),
  offlineDisabledModes: new Set(['vs-bot']),
};

const SAMPLE_GAMES: readonly SpaceModeGameSummary[] = [
  ALPHA,
  BETA,
  BETA_4,
  GAMMA,
];

describe('CapabilityRegistry', () => {
  test('stores, retrieves, and seals typed capabilities in O(1)', () => {
    const botCap = defineCapability<{ readonly maxLevel: number }>('vs-bot');
    const packCap = defineCapability<{ readonly count: number }>(
      'puzzle-packs'
    );
    const builder = createCapabilityMap().set(botCap, { maxLevel: 3 });
    const sealed = builder.seal();

    expect(sealed.has(botCap)).toBe(true);
    expect(sealed.hasId('vs-bot')).toBe(true);
    expect(sealed.get(botCap)).toEqual({ maxLevel: 3 });
    expect(sealed.has(packCap)).toBe(false);
    expect(sealed.get(packCap)).toBeUndefined();
    expect([...sealed.ids]).toEqual(['vs-bot']);
    expect(() => builder.set(packCap, { count: 1 })).toThrow(/sealed/);
  });

  test('rejects duplicate capability registration and empty ids', () => {
    const cap = defineCapability<boolean>('matchmaking');
    const registry = createCapabilityMap().set(cap, true);
    expect(() => registry.set(cap, false)).toThrow(/duplicate/);
    expect(() => defineCapability('')).toThrow();
    expect(EMPTY_CAPABILITIES.has(cap)).toBe(false);
  });

  test('builds lightweight outline capability maps', () => {
    const cap = defineCapability<string>('daily');
    const map = capabilityIdsMap(['daily', 'puzzle-packs']);
    expect(map.has(cap)).toBe(true);
    expect(map.hasId('puzzle-packs')).toBe(true);
    expect(map.hasId('vs-bot')).toBe(false);
    expect(map.get(cap)).toBeUndefined();
  });
});

describe('SpaceModeRegistry', () => {
  test('sorts modes by order, indexes sub-screens, and rejects collisions', () => {
    const registry = createSpaceModeRegistry(SAMPLE_MODES);
    expect(registry.modes.map((m) => m.id)).toEqual([
      'multiplayer',
      'vs-bot',
      'puzzle-library',
      'puzzle',
      'history',
    ]);
    expect(registry.resolveScreen('stats')?.id).toBe('history');
    expect(registry.resolveScreen('game-history')?.id).toBe('history');
    expect(registry.modesForQuickPlay('puzzle').map((m) => m.id)).toEqual([
      'puzzle-library',
      'puzzle',
    ]);

    expect(() => createSpaceModeRegistry([BOT_MODE, BOT_MODE])).toThrow(
      /duplicate space mode id/
    );
    expect(() =>
      createSpaceModeRegistry([HISTORY_MODE, { ...BOT_MODE, id: 'stats' }])
    ).toThrow(/collides|duplicate/);
  });
});

describe('SpaceModeCatalog', () => {
  test('pre-indexes mode eligibility, game families, defaults, and quick play', () => {
    const registry = createSpaceModeRegistry(SAMPLE_MODES);
    const catalog = buildSpaceModeCatalog(registry, SAMPLE_GAMES);

    expect(catalog.availableModes.map((m) => m.id)).toEqual([
      'multiplayer',
      'vs-bot',
      'puzzle-library',
      'puzzle',
      'history',
    ]);

    const mp = present(catalog.entry('multiplayer'), 'multiplayer entry');
    expect(mp.families.map((f) => f.label)).toEqual(['Alpha', 'Beta']);
    expect(mp.family('beta')?.variants.map((v) => v.id)).toEqual([
      'beta',
      'beta-4',
    ]);
    expect(mp.familyOf('beta-4')?.primary.id).toBe('beta');
    expect(mp.hasGame('beta-4')).toBe(true);
    expect(mp.game('beta-4')?.id).toBe('beta-4');

    expect(catalog.defaultGame('puzzle-library', 'beta-4')?.id).toBe('beta');
    expect(catalog.defaultGame('vs-bot', 'beta-4')?.id).toBe('beta-4');
    expect(catalog.defaultGame('puzzle-library', 'alpha', 'gamma')?.id).toBe(
      'gamma'
    );
    expect(catalog.defaultGame('puzzle-library', 'alpha')?.id).toBe('beta');

    expect(catalog.resolveQuickPlay('alpha', 'puzzle')?.id).toBe('puzzle');
    expect(catalog.resolveQuickPlay('gamma', 'puzzle')?.id).toBe(
      'puzzle-library'
    );
    expect(catalog.resolveQuickPlay('gamma', 'computer')).toBeUndefined();
    expect(catalog.resolveQuickPlay('alpha', 'person')?.id).toBe('multiplayer');

    expect(gameSupportsModeOffline(BOT_MODE, ALPHA)).toBe(true);
    expect(gameSupportsModeOffline(BOT_MODE, GAMMA)).toBe(false);
    expect(gameSupportsModeOffline(MATCH_MODE, ALPHA)).toBe(false);
  });

  test('omits modes with no supporting games', () => {
    const registry = createSpaceModeRegistry(SAMPLE_MODES);
    const catalog = buildSpaceModeCatalog(registry, [GAMMA]);
    expect(catalog.availableModes.map((m) => m.id)).toEqual([
      'puzzle-library',
      'history',
    ]);
  });

  test('orders game families A-Z by display label while keeping variant order', () => {
    const registry = createSpaceModeRegistry(SAMPLE_MODES);
    const catalog = buildSpaceModeCatalog(registry, [
      GAMMA,
      BETA,
      BETA_4,
      ALPHA,
    ]);
    const history = present(catalog.entry('history'), 'history entry');
    expect(history.families.map((f) => f.label)).toEqual([
      'Alpha',
      'Beta',
      'Gamma',
    ]);
    expect(history.family('beta')?.variants.map((v) => v.id)).toEqual([
      'beta',
      'beta-4',
    ]);
    expect(catalog.defaultGame('vs-bot')?.id).toBe('alpha');
    expect(catalog.defaultGame('puzzle-library')?.id).toBe('beta');
  });
});

function createAtomicSelectHarness() {
  const heldRef: { current: HeldGame | null } = { current: null };
  const stub = (id: string): GameDefinition => ({
    id,
    commandRouters: [],
    eventRouters: [],
    recoverEffects: () => [],
    holdsSpace: () => heldRef.current,
  });
  const space = createSpaceModule(
    assertRoomModuleName('space'),
    [stub('alpha'), stub('beta')],
    { now: () => 0, random: () => 0, authority: true }
  );
  const run = (state: RoomState, payload: ReturnType<typeof SelectGame>) => {
    const result = space.decide(state, { id: 'cmd', ts: 0, payload }, 'host');
    if (!result.ok) return result.error.type;
    const next = result.events.reduce(space.reduce, state);
    return [GamesRoomAttr.selected.from(next), GamesRoomAttr.screen.from(next)];
  };
  return { space, heldRef, run };
}

describe('atomic SelectGame with screen parameter', () => {
  test('switches games inside a mode atomically without resetting to home', () => {
    const { space, run } = createAtomicSelectHarness();
    const initial = space.initial();
    expect(
      run(initial, SelectGame({ game: 'alpha', screen: 'vs-bot' }))
    ).toEqual(['alpha', 'vs-bot']);

    const inBot = {
      ...initial,
      ...GamesRoomAttr.selected('alpha'),
      ...GamesRoomAttr.screen('vs-bot'),
    };
    expect(run(inBot, SelectGame({ game: 'beta', screen: 'vs-bot' }))).toEqual([
      'beta',
      'vs-bot',
    ]);
    expect(
      run(inBot, SelectGame({ game: 'beta', screen: CLASSROOM_SCREEN }))
    ).toEqual(['beta', CLASSROOM_SCREEN]);
  });

  test('still enforces heldGame conflict when screen is supplied', () => {
    const { space, heldRef, run } = createAtomicSelectHarness();
    heldRef.current = { game: 'alpha', screen: 'vs-bot' };
    const active = {
      ...space.initial(),
      ...GamesRoomAttr.selected('alpha'),
      ...GamesRoomAttr.screen('vs-bot'),
    };
    expect(run(active, SelectGame({ game: 'beta', screen: 'vs-bot' }))).toBe(
      ROOM_ERROR_TYPE.conflict
    );
    expect(
      run(active, SelectGame({ game: 'alpha', screen: GAME_HOME_SCREEN }))
    ).toBe(ROOM_ERROR_TYPE.conflict);
    expect(
      run(active, SelectGame({ game: 'alpha', screen: 'vs-bot' }))
    ).toEqual(['alpha', 'vs-bot']);
  });
});
