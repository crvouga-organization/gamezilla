import type { ChessMoveSoundPlayer } from '@pkgs/chess-board-core-shared-ts/move-sound';
import {
  createPlayFromStartHandles,
  useAudioPlaybackPort,
  useOptionalSoundsPreference,
  warmAudioPlayers,
} from '@pkgs/sounds-client-ts/solid';
import type {
  PlayableAudioPlayer,
  PlayFromStartHandle,
} from '@pkgs/sounds-shared-ts/play-from-start';
import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
} from '@pkgs/sounds-shared-ts/ports';
import { semanticTierGain } from '@pkgs/sounds-shared-ts/semantic-sound';
import { sounds } from '@pkgs/sounds-shared-ts/sounds.generated';
import { perceptualVolumeGain } from '@pkgs/sounds-shared-ts/volume-curve';
import {
  type GameCuePort,
  useGameCuePort,
} from '@pkgs/turn-game-client-ts/game-cue-port';
import { useOptionalColorScheme } from '@pkgs/ui-root-client-ts/theme-context';
import { type Accessor, createEffect, onCleanup, untrack } from 'solid-js';
import { attemptQuietly } from './attempt-quietly';

const BOARD_SOUND_KEYS = [
  'move',
  'capture',
  'check',
  'checkmate',
  'stalemate',
  'castle',
  'promote',
  'illegal',
  'gameEnd',
] as const;

type BoardSoundKey = (typeof BOARD_SOUND_KEYS)[number];

type BoardGameCue = Parameters<GameCuePort['play']>[0];

const BOARD_CUES: Readonly<Record<BoardSoundKey, BoardGameCue>> = {
  move: 'move',
  capture: 'capture',
  check: 'check',
  checkmate: 'checkmate',
  stalemate: 'stalemate',
  castle: 'castle',
  promote: 'promote',
  illegal: 'refused',
  gameEnd: 'game-end',
};

type Bank = {
  readonly players: Readonly<Record<BoardSoundKey, AudioPlayerHandle>>;
  readonly variantIndex: Map<BoardSoundKey, number>;
  boards: number;
  readonly owners: Map<BoardSoundKey, symbol>;
};

const banks = new WeakMap<AudioPlaybackPort, Bank>();

function resolveBoardVariantUrl(
  key: BoardSoundKey,
  index: number,
  theme?: 'dark' | 'light'
): { readonly url: string; readonly gain: number; readonly nextIndex: number } {
  const event = `game.${BOARD_CUES[key]}` as const;
  const family = sounds.forEvent(event, theme);
  if (family === null) {
    return { url: '', gain: 0, nextIndex: 0 };
  }
  const slot =
    family.variants[index % family.variants.length] ?? family.variants[0];
  return {
    url: `${slot.url}#board=${key}`,
    gain: family.gain * semanticTierGain(event),
    nextIndex: (index + 1) % family.variants.length,
  };
}

function soundRecord<Value>(
  build: (key: BoardSoundKey) => Value
): Record<BoardSoundKey, Value> {
  return {
    move: build('move'),
    capture: build('capture'),
    check: build('check'),
    checkmate: build('checkmate'),
    stalemate: build('stalemate'),
    castle: build('castle'),
    promote: build('promote'),
    illegal: build('illegal'),
    gameEnd: build('gameEnd'),
  };
}

function createBank(port: AudioPlaybackPort): Bank {
  const players = soundRecord((key) => {
    const initial = resolveBoardVariantUrl(key, 0);
    return port.createPlayer(initial.url, 'effect');
  });
  return {
    players,
    variantIndex: new Map(),
    boards: 0,
    owners: new Map(),
  };
}

function releaseBank(port: AudioPlaybackPort, bank: Bank): void {
  bank.boards -= 1;
  if (bank.boards > 0) return;
  banks.delete(port);
  for (const key of BOARD_SOUND_KEYS) {
    attemptQuietly(() => bank.players[key].remove());
  }
}

function warmBank(bank: Bank, handles: readonly PlayFromStartHandle[]): void {
  warmAudioPlayers(
    BOARD_SOUND_KEYS.map((key) => ({
      seekTo: (seconds: number) => bank.players[key].seekTo(seconds),
      play: () => bank.players[key].play(),
      pause: () => {
        if (!bank.owners.has(key)) bank.players[key].pause();
      },
    })),
    handles
  );
}

function boardPlayers(args: {
  readonly bank: Bank;
  readonly owner: symbol;
  readonly audible: () => boolean;
  readonly effectiveVolume: () => number;
  readonly theme: () => 'dark' | 'light' | undefined;
}): Record<BoardSoundKey, PlayableAudioPlayer> {
  const { bank, owner, audible, effectiveVolume, theme } = args;
  return soundRecord((key) => ({
    seekTo: (seconds: number) => bank.players[key].seekTo(seconds),
    pause: () => {
      if (bank.owners.get(key) === owner) bank.players[key].pause();
    },
    play: () => {
      if (!audible()) return;
      const idx = bank.variantIndex.get(key) ?? 0;
      const resolved = resolveBoardVariantUrl(key, idx, theme());
      if (resolved.url.length === 0) return;
      bank.variantIndex.set(key, resolved.nextIndex);
      if (idx > 0 || theme() !== undefined) {
        bank.players[key].replace(resolved.url);
      }
      bank.owners.set(key, owner);
      bank.players[key].volume = Math.min(
        1,
        Math.max(0, resolved.gain * effectiveVolume())
      );
      void bank.players[key].play();
    },
  }));
}

function cancelBoardSounds(
  bank: Bank,
  owner: symbol,
  handles: Readonly<Record<BoardSoundKey, PlayFromStartHandle>>
): () => void {
  return () => {
    for (const key of BOARD_SOUND_KEYS) {
      handles[key].cancel();
      if (bank.owners.get(key) !== owner) continue;
      bank.owners.delete(key);
      attemptQuietly(() => bank.players[key].pause());
    }
  };
}

function acquireBoardBank(port: AudioPlaybackPort): {
  readonly bank: Bank;
  readonly isNew: boolean;
} {
  const existing = banks.get(port);
  const bank = existing ?? createBank(port);
  if (existing === undefined) banks.set(port, bank);
  bank.boards += 1;
  return { bank, isNew: existing === undefined };
}

function buildBoardPlayerApi(
  cancel: () => void,
  play: (key: BoardSoundKey) => void
): ChessMoveSoundPlayer & { readonly cancel: () => void } {
  return {
    cancel,
    playMove: () => play('move'),
    playCapture: () => play('capture'),
    playCheck: () => play('check'),
    playCheckmate: () => play('checkmate'),
    playStalemate: () => play('stalemate'),
    playCastle: () => play('castle'),
    playPromote: () => play('promote'),
    playIllegal: () => play('illegal'),
    playGameEnd: () => play('gameEnd'),
  };
}

export function createChessBoardSounds(
  enabled: Accessor<boolean>,
  cues?: GameCuePort
): ChessMoveSoundPlayer & { readonly cancel: () => void } {
  const port = useAudioPlaybackPort();
  const fallbackCues = useGameCuePort();
  const hapticCues = cues ?? fallbackCues;
  const preference = useOptionalSoundsPreference();
  const colorScheme = useOptionalColorScheme();
  const effectiveVolume = (): number =>
    perceptualVolumeGain(preference?.masterVolume() ?? 1) *
    perceptualVolumeGain(preference?.effectsVolume() ?? 1);
  const effectiveEnabled = (): boolean =>
    enabled() &&
    preference?.muted() !== true &&
    preference?.effectsMuted() !== true &&
    effectiveVolume() > 0;
  const { bank, isNew } = acquireBoardBank(port);
  let closed = false;
  const audible = (): boolean => !closed && untrack(effectiveEnabled);
  const owner = Symbol('board-audio');
  const handles = createPlayFromStartHandles(
    boardPlayers({
      bank,
      owner,
      audible,
      effectiveVolume,
      theme: () => untrack(() => colorScheme?.()),
    })
  );
  const cancel = cancelBoardSounds(bank, owner, handles);
  if (isNew) {
    warmBank(
      bank,
      BOARD_SOUND_KEYS.map((key) => handles[key])
    );
  }
  createEffect(effectiveEnabled, (on) => {
    if (!on) cancel();
  });
  onCleanup(() => {
    closed = true;
    cancel();
    releaseBank(port, bank);
  });
  return buildBoardPlayerApi(cancel, (key) => {
    if (audible()) handles[key].play();
    if (!closed && untrack(enabled)) hapticCues.feel?.(BOARD_CUES[key]);
  });
}
