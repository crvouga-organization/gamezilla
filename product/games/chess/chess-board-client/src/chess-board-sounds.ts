import { createSteadyEffect } from '@platform/clock-client/steady';
import {
  useAudioPlaybackPort,
  useOptionalSoundsPreference,
} from '@platform/sounds-client/contexts';
import {
  createPlayFromStartHandles,
  warmAudioPlayers,
} from '@platform/sounds-client/solid';
import type {
  PlayableAudioPlayer,
  PlayFromStartHandle,
} from '@platform/sounds-shared/play-from-start';
import type {
  AudioPlaybackPort,
  AudioPlayerHandle,
} from '@platform/sounds-shared/ports';
import { semanticTierGain } from '@platform/sounds-shared/semantic-sound';
import { sounds } from '@platform/sounds-shared/sounds.generated';
import { perceptualVolumeGain } from '@platform/sounds-shared/volume-curve';
import { useStageReady } from '@platform/ui-client/screen-slot';
import { useOptionalColorScheme } from '@platform/ui-client/theme-context';
import type { ChessMoveSoundPlayer } from '@product/chess-board-core-shared/move-sound';
import {
  type GameCuePort,
  useGameCuePort,
} from '@product/turn-game-client/game-cue-port';
import {
  type Accessor,
  getOwner,
  onCleanup,
  runWithOwner,
  untrack,
} from 'solid-js';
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
  readonly loadedUrl: Map<BoardSoundKey, string>;
  boards: number;
  readonly owners: Map<BoardSoundKey, symbol>;
};

const banks = new WeakMap<AudioPlaybackPort, Bank>();

function resolveBoardSound(
  key: BoardSoundKey,
  theme?: 'dark' | 'light'
): { readonly url: string; readonly gain: number } {
  const event = `game.${BOARD_CUES[key]}` as const;
  const family = sounds.forEvent(event, theme);
  if (family === null) {
    return { url: '', gain: 0 };
  }
  return {
    url: `${family.variants[0].url}#board=${key}`,
    gain: family.gain * semanticTierGain(event),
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
  const loadedUrl = new Map<BoardSoundKey, string>();
  const players = soundRecord((key) => {
    const initial = resolveBoardSound(key);
    loadedUrl.set(key, initial.url);
    return port.createPlayer(initial.url, 'effect');
  });
  return {
    players,
    loadedUrl,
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
  readonly bank: () => Bank;
  readonly owner: symbol;
  readonly audible: () => boolean;
  readonly effectiveVolume: () => number;
  readonly theme: () => 'dark' | 'light' | undefined;
}): Record<BoardSoundKey, PlayableAudioPlayer> {
  const { owner, audible, effectiveVolume, theme } = args;
  return soundRecord((key) => ({
    seekTo: (seconds: number) => args.bank().players[key].seekTo(seconds),
    pause: () => {
      const bank = args.bank();
      if (bank.owners.get(key) === owner) bank.players[key].pause();
    },
    play: () => {
      if (!audible()) return;
      const resolved = resolveBoardSound(key, theme());
      if (resolved.url.length === 0) return;
      const bank = args.bank();
      if (bank.loadedUrl.get(key) !== resolved.url) {
        bank.loadedUrl.set(key, resolved.url);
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
  loaded: () => Bank | undefined,
  owner: symbol,
  handles: Readonly<Record<BoardSoundKey, PlayFromStartHandle>>
): () => void {
  return () => {
    const bank = loaded();
    if (bank === undefined) return;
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

function boardLoudness(enabled: Accessor<boolean>) {
  const preference = useOptionalSoundsPreference();
  const effectiveVolume = (): number =>
    perceptualVolumeGain(preference?.masterVolume() ?? 1) *
    perceptualVolumeGain(preference?.effectsVolume() ?? 1);
  const effectiveEnabled = (): boolean =>
    enabled() &&
    preference?.muted() !== true &&
    preference?.effectsMuted() !== true &&
    effectiveVolume() > 0;
  return { effectiveVolume, effectiveEnabled };
}

type BoardSounds = ChessMoveSoundPlayer & {
  readonly cancel: () => void;
  readonly canPlay: () => boolean;
};

export function createChessBoardSounds(
  enabled: Accessor<boolean>,
  cues?: GameCuePort
): BoardSounds {
  const port = useAudioPlaybackPort();
  const fallbackCues = useGameCuePort();
  const hapticCues = cues ?? fallbackCues;
  const colorScheme = useOptionalColorScheme();
  const { effectiveVolume, effectiveEnabled } = boardLoudness(enabled);
  const boardOwner = getOwner();
  let loaded: Bank | undefined;
  let closed = false;
  const audible = (): boolean =>
    !closed && port.canPlayCues?.() !== false && untrack(effectiveEnabled);
  const owner = Symbol('board-audio');
  const handles = createPlayFromStartHandles(
    boardPlayers({
      bank: () => loadBank(),
      owner,
      audible,
      effectiveVolume,
      theme: () => untrack(() => colorScheme?.()),
    })
  );
  const cancel = cancelBoardSounds(() => loaded, owner, handles);
  const loadBank = (): Bank => {
    if (loaded !== undefined) return loaded;
    const { bank, isNew } = acquireBoardBank(port);
    loaded = bank;
    if (isNew) {
      runWithOwner(boardOwner, () =>
        warmBank(
          bank,
          BOARD_SOUND_KEYS.map((key) => handles[key])
        )
      );
    }
    return bank;
  };
  createSteadyEffect(useStageReady('after-board'), (ready) => {
    if (ready) loadBank();
  });
  createSteadyEffect(effectiveEnabled, (on) => {
    if (!on) cancel();
  });
  onCleanup(() => {
    closed = true;
    cancel();
    if (loaded !== undefined) releaseBank(port, loaded);
  });
  return {
    ...buildBoardPlayerApi(cancel, (key) => {
      if (audible()) handles[key].play();
      if (!closed && untrack(enabled)) hapticCues.feel?.(BOARD_CUES[key]);
    }),
    canPlay: () => port.canPlayCues?.() !== false,
  };
}
