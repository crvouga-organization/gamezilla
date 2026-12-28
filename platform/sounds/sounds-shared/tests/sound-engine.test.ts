import { expect, test } from 'bun:test';
import { createInMemoryAudioPlaybackPort } from '../src/in-memory-audio-playback-port';
import { createSoundEngine } from '../src/sound-engine';
import { perceptualVolumeGain } from '../src/volume-curve';

test('a hidden or disposed engine never starts an effect that was seeking', async () => {
  const audio = createInMemoryAudioPlaybackPort();
  const engine = createSoundEngine({ audio });
  engine.playEvent('game.move');
  engine.setForeground(false);
  engine.setForeground(true);
  await flushAudioMicrotasks();
  expect(audio.playedSources()).toEqual([]);
  engine.play('ui.switch.soft');
  engine.dispose();
  await flushAudioMicrotasks();
  expect(audio.playedSources()).toEqual([]);
});

test('a cold sound engine allocates only the cue requested by the first interaction', () => {
  const audio = createInMemoryAudioPlaybackPort();
  const engine = createSoundEngine({ audio });
  expect(audio.players()).toHaveLength(0);
  engine.play('motif.victory');
  engine.play('motif.victory');
  expect(audio.players()).toHaveLength(1);
  engine.dispose();
});

test('cues before the first user gesture allocate no player', () => {
  let activated = false;
  const audio = {
    ...createInMemoryAudioPlaybackPort(),
    canPlayCues: () => activated,
  };
  const engine = createSoundEngine({ audio });
  engine.play('motif.victory');
  expect(audio.players()).toHaveLength(0);
  activated = true;
  engine.play('motif.victory');
  expect(audio.players()).toHaveLength(1);
  engine.dispose();
});

test('looping game music respects musicMuted, muted, volume, speech ducking, foreground, and stops on release', () => {
  const audio = createInMemoryAudioPlaybackPort();
  let muted = false;
  let musicMuted = false;
  let volume = 0.8;
  const engine = createSoundEngine({
    audio,
    muted: () => muted,
    musicMuted: () => musicMuted,
    masterVolume: () => volume,
  });

  const stop = engine.startMusic('ambience.ocean');
  const musicPlayer = audio.players()[0];
  expect(musicPlayer).toBeDefined();
  if (!musicPlayer) throw new Error('expected music player');
  expect(audio.getStatus(musicPlayer).playing).toBe(true);
  const fullVolume = musicPlayer.volume;

  volume = 0.4;
  engine.syncMusic();
  const expectedHalfSlider =
    fullVolume * (perceptualVolumeGain(0.4) / perceptualVolumeGain(0.8));
  expect(musicPlayer.volume).toBeCloseTo(expectedHalfSlider);

  engine.setSpeechActive(true);
  expect(musicPlayer.volume).toBeLessThan(expectedHalfSlider);
  engine.setSpeechActive(false);
  expect(musicPlayer.volume).toBeCloseTo(expectedHalfSlider);

  engine.setForeground(false);
  expect(audio.getStatus(musicPlayer).playing).toBe(false);
  engine.setForeground(true);
  expect(audio.getStatus(musicPlayer).playing).toBe(true);

  musicMuted = true;
  engine.syncMusic();
  expect(audio.getStatus(musicPlayer).playing).toBe(false);

  musicMuted = false;
  engine.syncMusic();
  expect(audio.getStatus(musicPlayer).playing).toBe(true);

  muted = true;
  engine.syncMusic();
  expect(audio.getStatus(musicPlayer).playing).toBe(false);

  muted = false;
  engine.syncMusic();
  expect(audio.getStatus(musicPlayer).playing).toBe(true);

  stop();
  expect(audio.getStatus(musicPlayer).playing).toBe(false);
  engine.dispose();
});

test('playEvent deduplicates optimistic echoes, skips intentional silence, and plays one consistent sound per key', async () => {
  const audio = createInMemoryAudioPlaybackPort();
  let nowMs = 1000;
  const engine = createSoundEngine({ audio, now: () => nowMs, seed: 42 });

  const silent = engine.playEvent('ui.tab');
  expect(silent.outcome).toBe('skip');
  expect(silent.reason).toBe('silent-event');

  const connLost = engine.playEvent('ui.connection-lost');
  expect(connLost.outcome).toBe('play');
  expect(connLost.soundId).toBe('motif.connection.lost');
  expect(connLost.commands[0]?.bus).toBe('interface');

  const first = engine.playEvent('game.move', {
    actionId: 'move-1',
    origin: 'local',
  });
  expect(first.outcome).toBe('play');
  expect(first.soundId).toBe('tabletop.oak.move');
  expect(first.variantSlot).toBe(1);

  nowMs += 200;
  const echo = engine.playEvent('game.move', {
    actionId: 'move-1',
    origin: 'remote',
  });
  expect(echo.outcome).toBe('skip');
  expect(echo.reason).toBe('deduped-action');

  nowMs += 200;
  const second = engine.playEvent('game.move', {
    actionId: 'move-2',
    origin: 'local',
  });
  expect(second.outcome).toBe('play');
  expect(second.variantSlot).toBe(1);

  nowMs += 300;
  const firstSuccess = engine.playEvent('ui.success');
  nowMs += 300;
  const secondSuccess = engine.playEvent('ui.success');
  expect(firstSuccess.variantSlot).toBe(1);
  expect(secondSuccess.variantSlot).toBe(1);

  nowMs += 300;
  const ladderStep = engine.playEvent('game.combo', {
    variantSlot: 4,
    playbackRate: 1.5,
  });
  expect(ladderStep.variantSlot).toBe(4);
  expect(ladderStep.commands[0]?.playbackRate).toBe(1.5);
  await flushAudioMicrotasks();
  const comboPlayer = audio.players().at(-1);
  expect(comboPlayer?.playbackRate).toBe(1.5);

  nowMs += 300;
  engine.playEvent('game.combo', { variantSlot: 4 });
  await flushAudioMicrotasks();
  expect(comboPlayer?.playbackRate).toBe(1);

  engine.dispose();
});

async function flushAudioMicrotasks(): Promise<void> {
  for (let i = 0; i < 32; i += 1) await Promise.resolve();
}

test('playEvent reuses pre-warmed players without duplicating URLs', async () => {
  const audio = createInMemoryAudioPlaybackPort();
  const engine = createSoundEngine({ audio, seed: 7 });
  engine.warm(['tabletop.oak.move']);
  await flushAudioMicrotasks();
  const warmedUrls = audio
    .players()
    .map((player) => String(audio.getSource(player)));
  expect(warmedUrls.length).toBeGreaterThan(0);

  const decision = engine.playEvent('game.move', {
    actionId: 'move-warm-1',
    origin: 'local',
  });
  expect(decision.outcome).toBe('play');
  await flushAudioMicrotasks();
  const afterUrls = audio
    .players()
    .map((player) => String(audio.getSource(player)));
  expect(afterUrls).toEqual(warmedUrls);
  expect(afterUrls.every((url) => !url.includes('#event='))).toBe(true);
  expect(audio.playedSources().length).toBe(1);
  expect(
    audio.playedSources().every((src) => warmedUrls.includes(String(src)))
  ).toBe(true);
  engine.dispose();
});
