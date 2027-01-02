import { assert } from '@platform/assert-shared/singleton';
import type { JSX } from '@solidjs/web';
import { type CapabilityMap, capabilityBitOf } from './capability';
import type { GameClientDefinition, GameClientMode } from './game';

export type SpaceModeGroup = 'play' | 'puzzles' | 'support';

export type SpaceModeSubject =
  | 'matchmaking'
  | 'friends'
  | 'automation'
  | 'tournaments'
  | 'archive'
  | 'puzzle'
  | 'calendar'
  | 'time-control'
  | 'survival'
  | 'create'
  | 'study'
  | 'rules'
  | 'history'
  | 'settings'
  | 'play';

type SpaceModeRoomScope = 'shared' | 'classroom' | 'local';

export type SpaceModeGameSummary = {
  readonly id: string;
  readonly title: string;
  readonly family?: string | undefined;
  readonly players?: number | undefined;
  readonly bots: boolean;
  readonly mode?: GameClientMode | undefined;
  readonly capabilities?: CapabilityMap | undefined;
  readonly offlineDisabledModes?: ReadonlySet<string> | undefined;
};

type SpaceModeLinkMatch = {
  readonly param: string;
  readonly stripParams?: boolean | undefined;
  readonly openLinkedHistory?: boolean | undefined;
  readonly whenAbsent?: readonly string[] | undefined;
};

export type SpaceModeOutline = {
  readonly id: string;
  readonly order: number;
  readonly group: SpaceModeGroup;
  readonly subject: SpaceModeSubject;
  readonly label: () => string;
  readonly caption?: (() => string) | undefined;
  readonly requiredCapabilities: readonly string[];
  readonly quickPlayKinds?: readonly string[] | undefined;
  readonly linkMatch?: SpaceModeLinkMatch | undefined;
  readonly offlineCapable?: boolean | undefined;
  readonly subScreens?: readonly string[] | undefined;
  readonly roomScope?: SpaceModeRoomScope | undefined;
  readonly startsOnceShown?: boolean | undefined;
};

export type SpaceModeNavigation = {
  readonly screen: () => string;
  readonly show: (screen: string) => void;
  readonly showInRoom: (screen: string) => void;
  readonly showOwn: (screen: string) => void;
  readonly showHistory: (screen: 'history' | 'game-history') => void;
  readonly backFromBoard: (personal: boolean) => void;
  readonly backToModes: () => void;
  readonly openMode: (modeId: string, gameId?: string) => void;
  readonly requestEasyBot: () => void;
};

export type SpaceModeRenderProps = {
  readonly game: GameClientDefinition;
  readonly mode: SpaceModeDefinition;
  readonly navigation: SpaceModeNavigation;
};

export type SpaceModeDefinition = SpaceModeOutline & {
  readonly Status?:
    | ((props: {
        readonly games: readonly GameClientDefinition[];
      }) => JSX.Element)
    | undefined;
  readonly supports?: ((game: SpaceModeGameSummary) => boolean) | undefined;
  readonly supportsOffline?:
    | ((game: SpaceModeGameSummary) => boolean)
    | undefined;
  readonly preload?:
    | ((game?: GameClientDefinition) => Promise<unknown>)
    | undefined;
  readonly Render: (props: SpaceModeRenderProps) => JSX.Element;
};

export function gameSupportsMode(
  mode: SpaceModeOutline & {
    readonly supports?: ((game: SpaceModeGameSummary) => boolean) | undefined;
  },
  game: SpaceModeGameSummary
): boolean {
  if (mode.supports !== undefined) return mode.supports(game);
  const capabilities = game.capabilities;
  if (capabilities === undefined) return false;
  for (const required of mode.requiredCapabilities) {
    if (!capabilities.hasId(required)) return false;
  }
  return true;
}

export function gameSupportsModeOffline(
  mode: SpaceModeOutline & {
    readonly supportsOffline?:
      | ((game: SpaceModeGameSummary) => boolean)
      | undefined;
  },
  game: SpaceModeGameSummary
): boolean {
  if (mode.supportsOffline !== undefined) return mode.supportsOffline(game);
  if (mode.offlineCapable !== true) return false;
  return !game.offlineDisabledModes?.has(mode.id);
}

export interface SpaceModeRegistry<
  M extends SpaceModeOutline = SpaceModeDefinition,
> {
  readonly modes: readonly M[];
  get(modeId: string): M | undefined;
  resolveScreen(screen: string): M | undefined;
  modesForQuickPlay(kind: string): readonly M[];
}

function indexSubScreens<M extends SpaceModeOutline>(
  mode: M,
  byScreen: Map<string, M>
): void {
  for (const screen of mode.subScreens ?? []) {
    assert.nonEmptyString(screen, 'space mode sub-screen must be non-empty');
    assert.ok(
      !byScreen.has(screen),
      `duplicate space mode sub-screen "${screen}"`
    );
    byScreen.set(screen, mode);
  }
}

function indexQuickPlayKinds<M extends SpaceModeOutline>(
  mode: M,
  quickPlay: Map<string, M[]>
): void {
  for (const kind of mode.quickPlayKinds ?? []) {
    const existing = quickPlay.get(kind);
    if (existing === undefined) quickPlay.set(kind, [mode]);
    else existing.push(mode);
  }
}

export type RequiredMask = {
  readonly mask: number;
  readonly exact: boolean;
};

export const registryRequiredMasks = new WeakMap<
  SpaceModeRegistry<SpaceModeOutline>,
  readonly RequiredMask[]
>();

export function computeRequiredMask(required: readonly string[]): RequiredMask {
  let mask = 0;
  for (let i = 0; i < required.length; i++) {
    const id = required[i];
    if (id === undefined) continue;
    const bit = capabilityBitOf(id);
    if (bit === 0) return { mask: 0, exact: false };
    mask |= bit;
  }
  return { mask, exact: true };
}

export function createSpaceModeRegistry<
  M extends SpaceModeOutline = SpaceModeDefinition,
>(modes: readonly M[]): SpaceModeRegistry<M> {
  const sorted = [...modes].sort((a, b) => a.order - b.order);
  const byId = new Map<string, M>();
  const byScreen = new Map<string, M>();
  const quickPlay = new Map<string, M[]>();
  const masks: RequiredMask[] = [];

  for (const mode of sorted) {
    assert.nonEmptyString(mode.id, 'space mode id must be non-empty');
    assert.ok(!byId.has(mode.id), `duplicate space mode id "${mode.id}"`);
    assert.ok(
      !byScreen.has(mode.id),
      `space mode id "${mode.id}" collides with another mode sub-screen`
    );
    byId.set(mode.id, mode);
    byScreen.set(mode.id, mode);
    masks.push(computeRequiredMask(mode.requiredCapabilities));
    indexSubScreens(mode, byScreen);
    indexQuickPlayKinds(mode, quickPlay);
  }

  const EMPTY_MODES: readonly M[] = [];
  const registry: SpaceModeRegistry<M> = Object.freeze({
    modes: sorted,
    get: (modeId: string) => byId.get(modeId),
    resolveScreen: (screen: string) => byScreen.get(screen),
    modesForQuickPlay: (kind: string) => quickPlay.get(kind) ?? EMPTY_MODES,
  });
  registryRequiredMasks.set(registry, masks);
  return registry;
}

export function collectGameSpaceModes(
  games: readonly GameClientDefinition[],
  explicit: readonly SpaceModeDefinition[] = []
): SpaceModeRegistry<SpaceModeDefinition> {
  const seen = new Map<string, SpaceModeDefinition>();
  for (const mode of explicit) {
    if (!seen.has(mode.id)) seen.set(mode.id, mode);
  }
  for (const game of games) {
    for (const mode of game.modes ?? []) {
      if (!seen.has(mode.id)) seen.set(mode.id, mode);
    }
  }
  return createSpaceModeRegistry([...seen.values()]);
}
