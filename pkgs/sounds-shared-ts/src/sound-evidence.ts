import type { SoundThemeId } from './sound-presets';
import { type FeedbackEventId, sounds } from './sounds.generated';

const ALL_THEMES: readonly (SoundThemeId | undefined)[] = [
  undefined,
  'dark',
  'light',
];

export type ChessBoardSoundName =
  | 'move'
  | 'capture'
  | 'check'
  | 'checkmate'
  | 'stalemate'
  | 'castle'
  | 'promote'
  | 'illegal'
  | 'gameEnd';

export const CHESS_BOARD_EVENTS: Readonly<
  Record<ChessBoardSoundName, FeedbackEventId>
> = {
  move: 'game.move',
  capture: 'game.capture',
  check: 'game.check',
  checkmate: 'game.checkmate',
  stalemate: 'game.stalemate',
  castle: 'game.castle',
  promote: 'game.promote',
  illegal: 'game.refused',
  gameEnd: 'game.game-end',
};

export function soundUrlsForEvent(event: FeedbackEventId): readonly string[] {
  const urls = new Set<string>();
  for (const theme of ALL_THEMES) {
    const family = sounds.forEvent(event, theme);
    if (family === null) continue;
    for (const variant of family.variants) urls.add(variant.url);
  }
  return [...urls];
}

export function soundPrimaryUrlForEvent(
  event: FeedbackEventId,
  theme?: SoundThemeId
): string | undefined {
  return sounds.forEvent(event, theme)?.variants[0].url;
}

export type SoundSourceTag =
  | { readonly kind: 'event'; readonly value: string }
  | { readonly kind: 'board'; readonly value: string };

export function parseSoundSourceTag(source: unknown): SoundSourceTag | null {
  if (typeof source !== 'string') return null;
  const hashIndex = source.indexOf('#');
  if (hashIndex < 0) return null;
  const fragment = source.slice(hashIndex + 1);
  if (fragment.startsWith('event=')) {
    return { kind: 'event', value: fragment.slice('event='.length) };
  }
  if (fragment.startsWith('board=')) {
    return { kind: 'board', value: fragment.slice('board='.length) };
  }
  return null;
}

export function chessBoardSoundNameForUrl(
  source: unknown
): ChessBoardSoundName | undefined {
  if (typeof source !== 'string') return undefined;
  const tag = parseSoundSourceTag(source);
  if (tag?.kind === 'board') {
    return Object.keys(CHESS_BOARD_EVENTS).find(
      (k): k is ChessBoardSoundName => k === tag.value
    );
  }
  const clean = source.split('#')[0] ?? source;
  for (const [name, event] of Object.entries(CHESS_BOARD_EVENTS)) {
    const urls = soundUrlsForEvent(event);
    if (urls.includes(clean)) {
      return Object.keys(CHESS_BOARD_EVENTS).find(
        (k): k is ChessBoardSoundName => k === name
      );
    }
  }
  return undefined;
}

export function chessBoardPuzzleSoundMap(): Readonly<
  Record<string, 'move' | 'end'>
> {
  const map: Record<string, 'move' | 'end'> = {};
  const moveNames: readonly ChessBoardSoundName[] = [
    'move',
    'capture',
    'check',
    'castle',
  ];
  const endNames: readonly ChessBoardSoundName[] = [
    'checkmate',
    'stalemate',
    'gameEnd',
  ];
  for (const name of moveNames) {
    for (const url of soundUrlsForEvent(CHESS_BOARD_EVENTS[name])) {
      map[url] = 'move';
    }
  }
  for (const name of endNames) {
    for (const url of soundUrlsForEvent(CHESS_BOARD_EVENTS[name])) {
      map[url] = 'end';
    }
  }
  return map;
}
