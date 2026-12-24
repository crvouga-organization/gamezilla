import type { ProductHarness } from '@product/test-world-harness/harness';
import { soundSourceKey } from '@product/test-world-harness/sound-source';
import {
  parseSoundSourceTag,
  soundUrlsForEvent,
} from '@platform/sounds-shared/sound-evidence';
import { GAME_CUES, type GameCue } from '@platform/turn-game-shared/game-cue';
import type { TurnHarnessGame } from './harness-game';

function buildCueSourceMap(): ReadonlyMap<string, readonly GameCue[]> {
  const map = new Map<string, GameCue[]>();
  for (const cue of GAME_CUES) {
    for (const url of soundUrlsForEvent(`game.${cue}`)) {
      const key = soundSourceKey(url);
      const list = map.get(key) ?? [];
      if (!list.includes(cue)) list.push(cue);
      map.set(key, list);
    }
  }
  return map;
}

const CUES_OF_SOURCE: ReadonlyMap<string, readonly GameCue[]> =
  buildCueSourceMap();

const BOARD_END = 'board-end';

export const RESULT_SOUNDS: readonly string[] = [
  'win',
  'lose',
  'draw',
  'resign',
  'time-expired',
  'game-end',
  BOARD_END,
];

function taggedGameCue(source: string): GameCue | undefined {
  const tag = parseSoundSourceTag(source);
  if (tag?.kind !== 'event' || !tag.value.startsWith('game.')) return undefined;
  const candidate = tag.value.slice('game.'.length);
  return GAME_CUES.find((cue) => cue === candidate);
}

export function cuesOfSources(sources: readonly unknown[]): readonly GameCue[] {
  return sources.flatMap((source) => {
    if (typeof source !== 'string') return [];
    const tag = parseSoundSourceTag(source);
    if (tag?.kind === 'board') return [];
    const exact = taggedGameCue(source);
    if (exact !== undefined) return [exact];
    return CUES_OF_SOURCE.get(soundSourceKey(source)) ?? [];
  });
}

export async function readGameCuesHeard(
  s: ProductHarness,
  actorId: string
): Promise<readonly GameCue[]> {
  const actor = s.actors.get(actorId);
  if (actor === undefined) throw new Error(`Missing sound device: ${actorId}`);
  return cuesOfSources(await actor.device.playedAudioSources());
}

const BOARD_SOUND_NAMES: Readonly<Record<string, string>> = {
  move: 'move',
  end: BOARD_END,
};

function boardSoundNames(game: TurnHarnessGame): ReadonlyMap<string, string> {
  const names = new Map<string, string>();
  for (const [source, kind] of Object.entries(game.puzzleSounds ?? {})) {
    const name = BOARD_SOUND_NAMES[kind];
    if (name !== undefined) names.set(soundSourceKey(source), name);
  }
  return names;
}

const BOARD_CUE_TAGS: ReadonlySet<string> = new Set([
  'check',
  'checkmate',
  'stalemate',
  'promote',
]);

function classifySoundSource(
  source: string,
  boardSounds: ReadonlyMap<string, string>
): readonly string[] {
  const key = soundSourceKey(source);
  const tag = parseSoundSourceTag(source);
  if (tag?.kind === 'board') {
    if (BOARD_CUE_TAGS.has(tag.value)) return [tag.value];
    const mapped = boardSounds.get(key);
    return mapped === undefined ? [] : [mapped];
  }
  const exact = taggedGameCue(source);
  if (exact !== undefined) return [exact];
  const cues = CUES_OF_SOURCE.get(key);
  if (cues !== undefined && cues.length > 0) return [...cues];
  const boardSound = boardSounds.get(key);
  return boardSound === undefined ? [] : [boardSound];
}

export async function readGameSoundsHeard(
  s: ProductHarness,
  actorId: string,
  game: TurnHarnessGame
): Promise<readonly string[]> {
  const actor = s.actors.get(actorId);
  if (actor === undefined) throw new Error(`Missing sound device: ${actorId}`);
  const boardSounds = boardSoundNames(game);
  return (await actor.device.playedAudioSources()).flatMap((source) =>
    typeof source === 'string' ? classifySoundSource(source, boardSounds) : []
  );
}
