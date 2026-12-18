import { recordAudioFailure } from './audio-failure';
import {
  createFeedbackState,
  decideFeedback,
  type FeedbackContext,
  type FeedbackDecision,
  type FeedbackOccurrence,
  type FeedbackOrigin,
  type FeedbackState,
} from './feedback-decision';
import type { AudioPlaybackPort } from './ports';
import { playAudioOrIgnoreAutoplayBlock } from './safe-audio-play';
import { SPEECH_DUCK_FACTOR } from './semantic-sound';
import type { SoundBus, SoundThemeId } from './sound-presets';
import { type FeedbackEventId, type SoundId, sounds } from './sounds.generated';
import { clampUnitVolume, perceptualVolumeGain } from './volume-curve';

export type SoundEngineOptions = {
  readonly muted?: (() => boolean) | undefined;
  readonly interfaceMuted?: (() => boolean) | undefined;
  readonly effectsMuted?: (() => boolean) | undefined;
  readonly musicMuted?: (() => boolean) | undefined;
  readonly masterVolume?: (() => number) | undefined;
  readonly interfaceVolume?: (() => number) | undefined;
  readonly effectsVolume?: (() => number) | undefined;
  readonly ambienceVolume?: (() => number) | undefined;
  readonly theme?: (() => SoundThemeId | undefined) | undefined;
  readonly respectReducedMotion?: boolean | undefined;
  readonly reducedMotion?: (() => boolean) | undefined;
  readonly speechActive?: (() => boolean) | undefined;
  readonly foreground?: (() => boolean) | undefined;
  readonly now?: (() => number) | undefined;
  readonly seed?: number | undefined;
  readonly audio: AudioPlaybackPort;
};

export type PlaySoundOptions = {
  readonly volume?: number | undefined;
  readonly variantSlot?: number | undefined;
  readonly actionId?: string | undefined;
  readonly origin?: FeedbackOrigin | undefined;
  readonly intensity?: number | undefined;
  readonly confirmed?: boolean | undefined;
  readonly mergeKey?: string | undefined;
};

const WARM_SOUND_IDS: readonly SoundId[] = [
  'ui.switch.soft',
  'ui.switch.back',
  'ui.switch.confirm',
  'ui.switch.error',
];

type AudioPlayerLike = {
  volume: number;
  cue?: string | undefined;
  seekTo: (seconds: number) => Promise<void>;
  play: () => void;
  pause?: () => void;
  remove: () => void;
};

async function warmPlayer(player: AudioPlayerLike): Promise<void> {
  try {
    await player.seekTo(0);
    player.pause?.();
  } catch (error) {
    recordAudioFailure('warm', error);
  }
}

async function seekToStartForEngine(player: AudioPlayerLike): Promise<void> {
  try {
    await player.seekTo(0);
  } catch (error) {
    recordAudioFailure('seek to start', error);
  }
}

async function playFromStart(
  player: AudioPlayerLike,
  cue?: string
): Promise<void> {
  try {
    await seekToStartForEngine(player);
    player.cue = cue;
    playAudioOrIgnoreAutoplayBlock(() => player.play());
  } catch (error) {
    recordAudioFailure('play from start', error);
  }
}

export type SoundEngine = {
  readonly play: (id: SoundId, options?: PlaySoundOptions) => void;
  readonly playEvent: (
    event: FeedbackEventId,
    options?: PlaySoundOptions
  ) => FeedbackDecision;
  readonly dispatch: (occurrence: FeedbackOccurrence) => FeedbackDecision;
  readonly startMusic: (id: SoundId, options?: PlaySoundOptions) => () => void;
  readonly startAmbience: (
    event: FeedbackEventId,
    options?: PlaySoundOptions
  ) => () => void;
  readonly syncMusic: () => void;
  readonly setSpeechActive: (active: boolean) => void;
  readonly setForeground: (active: boolean) => void;
  readonly warm: (ids?: readonly SoundId[]) => void;
  readonly dispose: () => void;
};

function createNoopSoundEngine(): SoundEngine {
  const emptyState = createFeedbackState();
  const skip: FeedbackDecision = {
    nextState: emptyState,
    commands: [],
    outcome: 'skip',
    reason: 'audio-unavailable',
  };
  return {
    play: () => undefined,
    playEvent: () => skip,
    dispatch: () => skip,
    startMusic: () => () => undefined,
    startAmbience: () => () => undefined,
    syncMusic: () => undefined,
    setSpeechActive: () => undefined,
    setForeground: () => undefined,
    warm: () => undefined,
    dispose: () => undefined,
  };
}

type MusicTrack = {
  readonly id: SoundId;
  readonly options?: PlaySoundOptions | undefined;
};

type EngineAccessors = {
  readonly audio: AudioPlaybackPort;
  readonly isMuted: () => boolean;
  readonly busMuted: (bus: SoundBus) => boolean;
  readonly masterVolume: () => number;
  readonly busVolume: (bus: SoundBus) => number;
  readonly theme: () => SoundThemeId | undefined;
  readonly respectReducedMotion: boolean;
  readonly reducedMotion: () => boolean;
  readonly isSpeechActive: () => boolean;
  readonly isForeground: () => boolean;
  readonly now: () => number;
};

type MusicState = {
  readonly players: Map<SoundId, AudioPlayerLike>;
  readonly stack: MusicTrack[];
  activeId: SoundId | null;
  playing: boolean;
};

function desiredMusicVolume(
  accessors: EngineAccessors,
  track: MusicTrack | undefined
): number {
  if (
    track === undefined ||
    accessors.isMuted() ||
    accessors.busMuted('ambience') ||
    !accessors.isForeground()
  ) {
    return 0;
  }
  if (accessors.respectReducedMotion && accessors.reducedMotion()) return 0;
  const family = sounds.get(track.id);
  const multiplier = clampUnitVolume(track.options?.volume ?? 1);
  const duck = accessors.isSpeechActive() ? SPEECH_DUCK_FACTOR.ambience : 1;
  return clampUnitVolume(
    family.gain *
      multiplier *
      perceptualVolumeGain(accessors.masterVolume()) *
      perceptualVolumeGain(accessors.busVolume('ambience')) *
      duck
  );
}

function playerForMusic(
  state: MusicState,
  audio: AudioPlaybackPort,
  id: SoundId
): AudioPlayerLike {
  const existing = state.players.get(id);
  if (existing) return existing;
  const url = sounds.get(id).variants[0].url;
  const created = audio.createPlayer(url, 'music');
  state.players.set(id, created);
  return created;
}

function stopActiveMusic(state: MusicState): void {
  if (state.activeId !== null) {
    const player = state.players.get(state.activeId);
    player?.pause?.();
    if (player !== undefined) void seekToStartForEngine(player);
  }
  state.activeId = null;
  state.playing = false;
}

function syncMusicState(accessors: EngineAccessors, state: MusicState): void {
  const track = state.stack.at(-1);
  const volume = desiredMusicVolume(accessors, track);
  if (track === undefined || volume <= 0) {
    stopActiveMusic(state);
    return;
  }
  const player = playerForMusic(state, accessors.audio, track.id);
  player.volume = volume;
  const markBlocked = (): void => {
    if (state.activeId === track.id) state.playing = false;
  };
  if (state.activeId !== track.id) {
    stopActiveMusic(state);
    state.activeId = track.id;
    state.playing = true;
    playAudioOrIgnoreAutoplayBlock(() => player.play(), markBlocked);
    return;
  }
  if (!state.playing) {
    state.playing = true;
    playAudioOrIgnoreAutoplayBlock(() => player.play(), markBlocked);
  }
}

function createMusicController(accessors: EngineAccessors) {
  const state: MusicState = {
    players: new Map<SoundId, AudioPlayerLike>(),
    stack: [],
    activeId: null,
    playing: false,
  };
  const sync = (): void => syncMusicState(accessors, state);
  const start = (id: SoundId, options?: PlaySoundOptions): (() => void) => {
    const entry: MusicTrack = { id, options };
    state.stack.push(entry);
    sync();
    return () => {
      const index = state.stack.lastIndexOf(entry);
      if (index >= 0) state.stack.splice(index, 1);
      sync();
    };
  };
  const dispose = (): void => {
    state.stack.length = 0;
    stopActiveMusic(state);
    for (const player of state.players.values()) player.remove();
    state.players.clear();
  };
  return { start, sync, dispose };
}

function buildContext(accessors: EngineAccessors): FeedbackContext {
  return {
    theme: accessors.theme(),
    masterMuted: accessors.isMuted(),
    masterVolume: accessors.masterVolume(),
    busMuted: {
      interface: accessors.busMuted('interface'),
      effects: accessors.busMuted('effects'),
      ambience: accessors.busMuted('ambience'),
    },
    busVolume: {
      interface: accessors.busVolume('interface'),
      effects: accessors.busVolume('effects'),
      ambience: accessors.busVolume('ambience'),
    },
    speechActive: accessors.isSpeechActive(),
    foreground: accessors.isForeground(),
    reducedMotion: accessors.reducedMotion(),
    respectReducedMotion: accessors.respectReducedMotion,
    canPlayCues: accessors.audio.canPlayCues?.(),
  };
}

function pickDirectVariant(
  id: SoundId,
  lastSlotBySound: Map<SoundId, number>,
  requestedSlot?: number
): { readonly slot: number; readonly url: string } {
  const family = sounds.get(id);
  if (requestedSlot !== undefined) {
    const matched = family.variants.find((v) => v.slot === requestedSlot);
    if (matched !== undefined) return matched;
  }
  if (family.variants.length <= 1) return family.variants[0];
  const prevSlot = lastSlotBySound.get(id);
  const prevIdx =
    prevSlot === undefined
      ? -1
      : family.variants.findIndex((v) => v.slot === prevSlot);
  const nextIdx = (prevIdx + 1) % family.variants.length;
  const chosen = family.variants[nextIdx] ?? family.variants[0];
  lastSlotBySound.set(id, chosen.slot);
  return chosen;
}

function createFallbackNow(): () => number {
  let syntheticMs = 1000;
  return () => {
    syntheticMs += 50;
    return syntheticMs;
  };
}

function createAccessors(
  options: SoundEngineOptions,
  runtimeFlags: { speechActive: boolean; foreground: boolean }
): EngineAccessors {
  return {
    audio: options.audio,
    isMuted: options.muted ?? (() => false),
    busMuted: (bus) => {
      if (bus === 'interface') return options.interfaceMuted?.() ?? false;
      if (bus === 'ambience') return options.musicMuted?.() ?? false;
      return options.effectsMuted?.() ?? false;
    },
    masterVolume: options.masterVolume ?? (() => 1),
    busVolume: (bus) => {
      if (bus === 'interface') return options.interfaceVolume?.() ?? 1;
      if (bus === 'ambience') return options.ambienceVolume?.() ?? 1;
      return options.effectsVolume?.() ?? 1;
    },
    theme: options.theme ?? (() => undefined),
    respectReducedMotion: options.respectReducedMotion ?? true,
    reducedMotion: options.reducedMotion ?? (() => false),
    isSpeechActive: () =>
      runtimeFlags.speechActive || options.speechActive?.() === true,
    isForeground: () =>
      runtimeFlags.foreground && options.foreground?.() !== false,
    now: options.now ?? createFallbackNow(),
  };
}

function speechDuckForBus(bus: SoundBus): number {
  return SPEECH_DUCK_FACTOR[bus];
}

function getOrCreateEffectPlayer(
  players: Map<string, AudioPlayerLike>,
  audio: AudioPlaybackPort,
  url: string
): AudioPlayerLike {
  const existing = players.get(url);
  if (existing) return existing;
  const player = audio.createPlayer(url, 'effect');
  players.set(url, player);
  return player;
}

function isDirectBlocked(accessors: EngineAccessors, bus: SoundBus): boolean {
  if (
    accessors.isMuted() ||
    accessors.busMuted(bus) ||
    !accessors.isForeground()
  ) {
    return true;
  }
  if (accessors.audio.canPlayCues?.() === false) return true;
  return (
    accessors.respectReducedMotion &&
    accessors.reducedMotion() &&
    bus !== 'effects'
  );
}

function playDirectSound(args: {
  readonly id: SoundId;
  readonly playOptions: PlaySoundOptions | undefined;
  readonly accessors: EngineAccessors;
  readonly players: Map<string, AudioPlayerLike>;
  readonly lastDirectSlot: Map<SoundId, number>;
  readonly syncMusic: () => void;
}): void {
  const { id, playOptions, accessors, players, lastDirectSlot, syncMusic } =
    args;
  const family = sounds.get(id);
  if (isDirectBlocked(accessors, family.bus)) return;
  const duck = accessors.isSpeechActive() ? speechDuckForBus(family.bus) : 1;
  const multiplier = clampUnitVolume(playOptions?.volume ?? 1);
  const volume = clampUnitVolume(
    family.gain *
      multiplier *
      perceptualVolumeGain(accessors.masterVolume()) *
      perceptualVolumeGain(accessors.busVolume(family.bus)) *
      duck
  );
  if (volume <= 0) return;
  const variant = pickDirectVariant(
    id,
    lastDirectSlot,
    playOptions?.variantSlot
  );
  const player = getOrCreateEffectPlayer(players, accessors.audio, variant.url);
  player.volume = volume;
  void playFromStart(player);
  syncMusic();
}

function createDispatcher(args: {
  readonly seed: number | undefined;
  readonly accessors: EngineAccessors;
  readonly players: Map<string, AudioPlayerLike>;
  readonly syncMusic: () => void;
}): (occurrence: FeedbackOccurrence) => FeedbackDecision {
  let decisionState: FeedbackState = createFeedbackState(args.seed);
  return (occurrence) => {
    const decision = decideFeedback(
      decisionState,
      occurrence,
      buildContext(args.accessors)
    );
    decisionState = decision.nextState;
    for (const command of decision.commands) {
      if (command.kind !== 'play') continue;
      const player = getOrCreateEffectPlayer(
        args.players,
        args.accessors.audio,
        command.url
      );
      player.volume = command.volume;
      void playFromStart(player, command.event);
    }
    if (decision.commands.length > 0) args.syncMusic();
    return decision;
  };
}

function warmEffectIds(
  players: Map<string, AudioPlayerLike>,
  audio: AudioPlaybackPort,
  ids: readonly SoundId[]
): void {
  void (async () => {
    for (const id of ids) {
      for (const variant of sounds.get(id).variants) {
        await warmPlayer(getOrCreateEffectPlayer(players, audio, variant.url));
      }
    }
  })();
}

function buildOccurrence(
  event: FeedbackEventId,
  atMs: number,
  playOptions?: PlaySoundOptions
): FeedbackOccurrence {
  return {
    event,
    atMs,
    origin: playOptions?.origin,
    actionId: playOptions?.actionId,
    intensity: playOptions?.intensity,
    confirmed: playOptions?.confirmed,
    mergeKey: playOptions?.mergeKey,
    variantSlot: playOptions?.variantSlot,
    volumeMultiplier: playOptions?.volume,
  };
}

export function createSoundEngine(options: SoundEngineOptions): SoundEngine {
  if (typeof options.audio.createPlayer !== 'function') {
    return createNoopSoundEngine();
  }
  const runtimeFlags = { speechActive: false, foreground: true };
  const accessors = createAccessors(options, runtimeFlags);
  const players = new Map<string, AudioPlayerLike>();
  const lastDirectSlot = new Map<SoundId, number>();
  const music = createMusicController(accessors);
  const dispatch = createDispatcher({
    seed: options.seed,
    accessors,
    players,
    syncMusic: music.sync,
  });
  return {
    play: (id, playOptions) =>
      playDirectSound({
        id,
        playOptions,
        accessors,
        players,
        lastDirectSlot,
        syncMusic: music.sync,
      }),
    playEvent: (event, playOptions) =>
      dispatch(buildOccurrence(event, accessors.now(), playOptions)),
    dispatch,
    startMusic: music.start,
    startAmbience: (event, playOptions) => {
      const family = sounds.forEvent(event, accessors.theme());
      return family === null
        ? () => undefined
        : music.start(family.id, playOptions);
    },
    syncMusic: music.sync,
    setSpeechActive: (active) => {
      if (runtimeFlags.speechActive === active) return;
      runtimeFlags.speechActive = active;
      music.sync();
    },
    setForeground: (active) => {
      if (runtimeFlags.foreground === active) return;
      runtimeFlags.foreground = active;
      accessors.audio.setForeground?.(active);
      music.sync();
    },
    warm: (ids = WARM_SOUND_IDS) =>
      warmEffectIds(players, accessors.audio, ids),
    dispose: () => {
      music.dispose();
      for (const player of players.values()) player.remove();
      players.clear();
    },
  };
}
