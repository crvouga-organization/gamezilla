import { assert } from '@platform/assert-shared/singleton';
import type { GameClientDefinition } from './game';
import {
  computeRequiredMask,
  gameSupportsMode,
  type RequiredMask,
  registryRequiredMasks,
  type SpaceModeDefinition,
  type SpaceModeGameSummary,
  type SpaceModeOutline,
  type SpaceModeRegistry,
} from './space-mode-registry';

const MAX_GAME_MASK_BITS = 30;

function foldAscii(code: number): number {
  return code >= 65 && code <= 90 ? code + 32 : code;
}

function compareAlphabetical(a: string, b: string): number {
  const minLen = a.length < b.length ? a.length : b.length;
  for (let i = 0; i < minLen; i++) {
    const diff = foldAscii(a.charCodeAt(i)) - foldAscii(b.charCodeAt(i));
    if (diff !== 0) return diff;
  }
  if (a.length !== b.length) return a.length - b.length;
  return a < b ? -1 : a > b ? 1 : 0;
}

type SpaceModeGameFamily<G extends SpaceModeGameSummary> = {
  readonly family: string;
  readonly primary: G;
  readonly label: string;
  readonly variants: readonly G[];
};

export type SpaceModeEntry<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
> = {
  readonly mode: M;
  readonly games: readonly G[];
  readonly families: readonly SpaceModeGameFamily<G>[];
  hasGame(gameId: string): boolean;
  game(gameId: string): G | undefined;
  family(familyKey: string): SpaceModeGameFamily<G> | undefined;
  familyOf(gameId: string): SpaceModeGameFamily<G> | undefined;
};

type SpaceModeLinkedMatch<M extends SpaceModeOutline> = {
  readonly mode: M;
  readonly stripParams: boolean;
  readonly openLinkedHistory: boolean;
};

export type SpaceModeCatalog<
  M extends SpaceModeOutline = SpaceModeDefinition,
  G extends SpaceModeGameSummary = GameClientDefinition,
> = {
  readonly registry: SpaceModeRegistry<M>;
  readonly availableModes: readonly M[];
  readonly entries: readonly SpaceModeEntry<M, G>[];
  entry(modeOrScreen: string): SpaceModeEntry<M, G> | undefined;
  supports(modeOrScreen: string, gameId: string): boolean;
  defaultGame(
    modeOrScreen: string,
    preferredGameId?: string | null,
    recentGameId?: string | null
  ): G | undefined;
  resolveQuickPlay(gameId: string, kind: string): M | undefined;
  resolveLink(
    params: Readonly<Record<string, string | undefined>>
  ): SpaceModeLinkedMatch<M> | undefined;
};

type MutableFamily<G extends SpaceModeGameSummary> = {
  readonly family: string;
  primary: G;
  label: string;
  readonly variants: G[];
};

type PreparedGames<G extends SpaceModeGameSummary> = {
  readonly games: readonly G[];
  readonly masks: readonly number[];
  readonly familyKeys: readonly string[];
  readonly gameFamilyIdx: readonly number[];
  readonly isPrimary: readonly boolean[];
  readonly gameIndexById: ReadonlyMap<string, number>;
  readonly familyIndexByKey: ReadonlyMap<string, number>;
};

type CatalogEntryInit<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
> = {
  readonly mode: M;
  readonly games: readonly G[];
  readonly families: readonly SpaceModeGameFamily<G>[];
  readonly prepared: PreparedGames<G>;
  readonly gameMask: number;
  readonly overflowSlots: readonly (G | undefined)[] | null;
  readonly familySlots: readonly (SpaceModeGameFamily<G> | undefined)[];
};

class CatalogEntry<M extends SpaceModeOutline, G extends SpaceModeGameSummary>
  implements SpaceModeEntry<M, G>
{
  readonly mode: M;
  readonly games: readonly G[];
  readonly families: readonly SpaceModeGameFamily<G>[];
  readonly prepared: PreparedGames<G>;
  readonly gameMask: number;
  readonly overflowSlots: readonly (G | undefined)[] | null;
  readonly familySlots: readonly (SpaceModeGameFamily<G> | undefined)[];

  constructor(init: CatalogEntryInit<M, G>) {
    assert.ok(init.games.length > 0, 'mode entry must have eligible games');
    this.mode = init.mode;
    this.games = init.games;
    this.families = init.families;
    this.prepared = init.prepared;
    this.gameMask = init.gameMask;
    this.overflowSlots = init.overflowSlots;
    this.familySlots = init.familySlots;
  }

  hasIndex(gIdx: number): boolean {
    if (gIdx < MAX_GAME_MASK_BITS) return (this.gameMask & (1 << gIdx)) !== 0;
    return this.overflowSlots?.[gIdx] !== undefined;
  }

  hasGame(gameId: string): boolean {
    const gIdx = this.prepared.gameIndexById.get(gameId);
    return gIdx !== undefined && this.hasIndex(gIdx);
  }

  game(gameId: string): G | undefined {
    const gIdx = this.prepared.gameIndexById.get(gameId);
    return gIdx !== undefined && this.hasIndex(gIdx)
      ? this.prepared.games[gIdx]
      : undefined;
  }

  family(familyKey: string): SpaceModeGameFamily<G> | undefined {
    const fIdx = this.prepared.familyIndexByKey.get(familyKey);
    return fIdx === undefined ? undefined : this.familySlots[fIdx];
  }

  familyOf(gameId: string): SpaceModeGameFamily<G> | undefined {
    const gIdx = this.prepared.gameIndexById.get(gameId);
    if (gIdx === undefined || !this.hasIndex(gIdx)) return undefined;
    const fIdx = this.prepared.gameFamilyIdx[gIdx];
    return fIdx === undefined ? undefined : this.familySlots[fIdx];
  }
}

type CompiledLinkRule<M extends SpaceModeOutline> = {
  readonly param: string;
  readonly whenAbsent: readonly string[] | undefined;
  readonly match: SpaceModeLinkedMatch<M>;
};

function familyDisplayLabels<G extends SpaceModeGameSummary>(
  games: readonly G[]
): ReadonlyMap<string, string> {
  const labels = new Map<string, string>();
  for (let i = 0; i < games.length; i++) {
    const game = games[i];
    if (game === undefined) continue;
    const familyKey = game.family ?? game.id;
    if (game.id === familyKey || !labels.has(familyKey))
      labels.set(familyKey, game.mode?.game ?? game.title);
  }
  return labels;
}

function compareFamilyOrder<G extends SpaceModeGameSummary>(
  labels: ReadonlyMap<string, string>,
  a: G,
  b: G
): number {
  const familyA = a.family ?? a.id;
  const familyB = b.family ?? b.id;
  if (familyA === familyB) return 0;
  const labelA = labels.get(familyA) ?? a.title;
  const labelB = labels.get(familyB) ?? b.title;
  const byLabel = compareAlphabetical(labelA, labelB);
  return byLabel !== 0 ? byLabel : compareAlphabetical(familyA, familyB);
}

function sortGamesAlphabetically<G extends SpaceModeGameSummary>(
  games: readonly G[]
): readonly G[] {
  if (games.length <= 1) return games;
  const labels = familyDisplayLabels(games);
  for (let i = 1; i < games.length; i++) {
    const prev = games[i - 1];
    const curr = games[i];
    if (
      prev !== undefined &&
      curr !== undefined &&
      compareFamilyOrder(labels, prev, curr) > 0
    ) {
      return games.toSorted((a, b) => compareFamilyOrder(labels, a, b));
    }
  }
  return games;
}

function prepareGames<G extends SpaceModeGameSummary>(
  inputGames: readonly G[]
): PreparedGames<G> {
  const games = sortGamesAlphabetically(inputGames);
  const masks: number[] = [];
  const familyKeys: string[] = [];
  const gameFamilyIdx: number[] = [];
  const isPrimary: boolean[] = [];
  const gameIndexById = new Map<string, number>();
  const familyIndexByKey = new Map<string, number>();

  for (let i = 0; i < games.length; i++) {
    const game = games[i];
    if (game === undefined) continue;
    gameIndexById.set(game.id, i);
    masks.push(
      game.capabilities === undefined ? -1 : game.capabilities.bitmask
    );
    const familyKey = game.family ?? game.id;
    familyKeys.push(familyKey);
    isPrimary.push(game.id === familyKey);
    let fIdx = familyIndexByKey.get(familyKey);
    if (fIdx === undefined) {
      fIdx = familyIndexByKey.size;
      familyIndexByKey.set(familyKey, fIdx);
    }
    gameFamilyIdx.push(fIdx);
  }
  return {
    games,
    masks,
    familyKeys,
    gameFamilyIdx,
    isPrimary,
    gameIndexById,
    familyIndexByKey,
  };
}

function matchesPrepared<
  M extends SpaceModeOutline & {
    readonly supports?: ((game: SpaceModeGameSummary) => boolean) | undefined;
  },
  G extends SpaceModeGameSummary,
>(mode: M, req: RequiredMask, game: G, gameMask: number): boolean {
  if (mode.supports !== undefined) return mode.supports(game);
  if (gameMask < 0) return false;
  if (req.exact) return (gameMask & req.mask) === req.mask;
  return gameSupportsMode(mode, game);
}

function addFamilySlot<G extends SpaceModeGameSummary>(
  families: MutableFamily<G>[],
  familySlots: (MutableFamily<G> | undefined)[],
  prepared: PreparedGames<G>,
  index: number
): void {
  const game = prepared.games[index];
  const fIdx = prepared.gameFamilyIdx[index];
  const familyKey = prepared.familyKeys[index];
  if (game === undefined || fIdx === undefined || familyKey === undefined)
    return;
  const existing = familySlots[fIdx];
  if (existing === undefined) {
    const group: MutableFamily<G> = {
      family: familyKey,
      primary: game,
      label: game.mode?.game ?? game.title,
      variants: [game],
    };
    families.push(group);
    familySlots[fIdx] = group;
    return;
  }
  existing.variants.push(game);
  if (prepared.isPrimary[index] === true && existing.primary.id !== familyKey) {
    existing.primary = game;
    existing.label = game.mode?.game ?? game.title;
  }
}

function buildModeEntry<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
>(
  mode: M,
  req: RequiredMask,
  prepared: PreparedGames<G>
): CatalogEntry<M, G> | null {
  const eligible: G[] = [];
  const families: MutableFamily<G>[] = [];
  const familySlots: (MutableFamily<G> | undefined)[] = [];
  let gameMask = 0;
  let overflowSlots: (G | undefined)[] | null = null;

  for (let i = 0; i < prepared.games.length; i++) {
    const game = prepared.games[i];
    const mask = prepared.masks[i];
    if (game === undefined || mask === undefined) continue;
    if (!matchesPrepared(mode, req, game, mask)) continue;
    eligible.push(game);
    if (i < MAX_GAME_MASK_BITS) {
      gameMask |= 1 << i;
    } else {
      overflowSlots ??= [];
      overflowSlots[i] = game;
    }
    addFamilySlot(families, familySlots, prepared, i);
  }
  if (eligible.length === 0) return null;
  return new CatalogEntry({
    mode,
    games: eligible,
    families,
    prepared,
    gameMask,
    overflowSlots,
    familySlots,
  });
}

function resolvePreferredGame<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
>(
  entry: CatalogEntry<M, G>,
  prepared: PreparedGames<G>,
  preferredGameId: string
): G | undefined {
  const gIdx = prepared.gameIndexById.get(preferredGameId);
  if (gIdx !== undefined) {
    if (entry.hasIndex(gIdx)) return prepared.games[gIdx];
    const fIdx = prepared.gameFamilyIdx[gIdx];
    const byFamily = fIdx === undefined ? undefined : entry.familySlots[fIdx];
    if (byFamily !== undefined) return byFamily.primary;
    return undefined;
  }
  const fIdx = prepared.familyIndexByKey.get(preferredGameId);
  const byFamily = fIdx === undefined ? undefined : entry.familySlots[fIdx];
  return byFamily?.primary;
}

function pickDefaultGame<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
>(
  entry: CatalogEntry<M, G> | undefined,
  prepared: PreparedGames<G>,
  preferredGameId?: string | null,
  recentGameId?: string | null
): G | undefined {
  if (entry === undefined) return undefined;
  if (preferredGameId != null) {
    const found = resolvePreferredGame(entry, prepared, preferredGameId);
    if (found !== undefined) return found;
  }
  if (recentGameId != null) {
    const rIdx = prepared.gameIndexById.get(recentGameId);
    if (rIdx !== undefined && entry.hasIndex(rIdx)) return prepared.games[rIdx];
  }
  return entry.families[0]?.primary ?? entry.games[0];
}

function hasAnyParam(
  keys: readonly string[] | undefined,
  params: Readonly<Record<string, string | undefined>>
): boolean {
  if (keys === undefined) return false;
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key !== undefined && params[key] !== undefined) return true;
  }
  return false;
}

function matchLinkedMode<M extends SpaceModeOutline>(
  linked: readonly CompiledLinkRule<M>[],
  params: Readonly<Record<string, string | undefined>>
): SpaceModeLinkedMatch<M> | undefined {
  for (let i = 0; i < linked.length; i++) {
    const rule = linked[i];
    if (rule === undefined || params[rule.param] === undefined) continue;
    if (hasAnyParam(rule.whenAbsent, params)) continue;
    return rule.match;
  }
  return undefined;
}

function findQuickPlayMode<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
>(
  entries: readonly CatalogEntry<M, G>[] | undefined,
  prepared: PreparedGames<G>,
  gameId: string
): M | undefined {
  if (entries === undefined) return undefined;
  const gIdx = prepared.gameIndexById.get(gameId);
  if (gIdx === undefined) return undefined;
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    if (entry !== undefined && entry.hasIndex(gIdx)) return entry.mode;
  }
  return undefined;
}

function indexEntryQuickPlay<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
>(
  entry: CatalogEntry<M, G>,
  quickPlayByKind: Map<string, CatalogEntry<M, G>[]>
): void {
  const kinds = entry.mode.quickPlayKinds;
  if (kinds === undefined) return;
  for (let i = 0; i < kinds.length; i++) {
    const kind = kinds[i];
    if (kind === undefined) continue;
    const bucket = quickPlayByKind.get(kind);
    if (bucket === undefined) quickPlayByKind.set(kind, [entry]);
    else bucket.push(entry);
  }
}

export function buildSpaceModeCatalog<
  M extends SpaceModeOutline,
  G extends SpaceModeGameSummary,
>(registry: SpaceModeRegistry<M>, games: readonly G[]): SpaceModeCatalog<M, G> {
  const availableModes: M[] = [];
  const entries: CatalogEntry<M, G>[] = [];
  const linkedModes: CompiledLinkRule<M>[] = [];
  const entryByScreen = new Map<string, CatalogEntry<M, G>>();
  const quickPlayByKind = new Map<string, CatalogEntry<M, G>[]>();
  const prepared = prepareGames(games);
  const precomputedMasks = registryRequiredMasks.get(registry);

  for (let i = 0; i < registry.modes.length; i++) {
    const mode = registry.modes[i];
    if (mode === undefined) continue;
    const req =
      precomputedMasks?.[i] ?? computeRequiredMask(mode.requiredCapabilities);
    const entry = buildModeEntry(mode, req, prepared);
    if (entry === null) continue;
    availableModes.push(mode);
    entries.push(entry);
    if (mode.linkMatch !== undefined) {
      linkedModes.push({
        param: mode.linkMatch.param,
        whenAbsent: mode.linkMatch.whenAbsent,
        match: Object.freeze({
          mode,
          stripParams: mode.linkMatch.stripParams === true,
          openLinkedHistory: mode.linkMatch.openLinkedHistory === true,
        }),
      });
    }
    entryByScreen.set(mode.id, entry);
    for (const screen of mode.subScreens ?? [])
      entryByScreen.set(screen, entry);
    indexEntryQuickPlay(entry, quickPlayByKind);
  }

  return Object.freeze({
    registry,
    availableModes,
    entries,
    entry: (modeOrScreen: string) => entryByScreen.get(modeOrScreen),
    supports: (modeOrScreen: string, gameId: string) =>
      entryByScreen.get(modeOrScreen)?.hasGame(gameId) ?? false,
    defaultGame: (modeOrScreen, preferredGameId, recentGameId) =>
      pickDefaultGame(
        entryByScreen.get(modeOrScreen),
        prepared,
        preferredGameId,
        recentGameId
      ),
    resolveQuickPlay: (gameId: string, kind: string) =>
      findQuickPlayMode(quickPlayByKind.get(kind), prepared, gameId),
    resolveLink: (params) => matchLinkedMode(linkedModes, params),
  });
}
