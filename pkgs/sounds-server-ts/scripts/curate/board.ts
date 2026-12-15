import { type CuratedSpec, layer } from './ui';

export const CURATED_BOARD: Readonly<Record<string, CuratedSpec>> = {
  'gameplay.move': {
    samples: [
      layer('impact', 'impactWood_light_000.ogg', {
        gain: 0.98,
        rate: 1.12,
        maxMs: 110,
      }),
    ],
    synthGain: 0.2,
  },
  'gameplay.capture': {
    samples: [
      layer('impact', 'impactWood_heavy_003.ogg', { gain: 0.95, maxMs: 150 }),
      layer('impact', 'impactPunch_medium_001.ogg', { gain: 0.42, maxMs: 120 }),
    ],
  },
  'gameplay.wallPlace': {
    samples: [
      layer('impact', 'impactPlank_medium_000.ogg', { gain: 0.95, maxMs: 190 }),
      layer('impact', 'impactWood_heavy_001.ogg', {
        offsetMs: 8,
        gain: 0.58,
        maxMs: 150,
      }),
    ],
  },
  'gameplay.pawnJump': {
    samples: [
      layer('impact', 'footstep_wood_000.ogg', {
        gain: 0.78,
        rate: 1.25,
        maxMs: 90,
      }),
      layer('interface', 'drop_003.wav', {
        offsetMs: 36,
        gain: 0.45,
        rate: 1.35,
        maxMs: 90,
      }),
      layer('impact', 'impactWood_medium_002.ogg', {
        offsetMs: 108,
        gain: 1.0,
        rate: 1.08,
        maxMs: 120,
      }),
    ],
    synthGain: 0.25,
  },
  'gameplay.push': {
    samples: [
      layer('impact', 'impactPlank_medium_002.ogg', {
        gain: 0.88,
        rate: 0.85,
        maxMs: 220,
      }),
      layer('rpg', 'dropLeather.ogg', { offsetMs: 16, gain: 0.52, maxMs: 180 }),
    ],
    synthGain: 0.42,
  },
  'gameplay.crateHome': {
    samples: [
      layer('impact', 'impactWood_medium_003.ogg', { gain: 0.78, maxMs: 130 }),
    ],
    synthGain: 0.85,
  },
  'gameplay.pathExtend': {
    samples: [layer('interface', 'pluck_001.wav', { gain: 0.65, maxMs: 110 })],
    synthGain: 0.72,
  },
  'gameplay.pairConnected': {
    samples: [layer('interface', 'glass_001.wav', { gain: 0.52, maxMs: 220 })],
    synthGain: 0.88,
  },
  'gameplay.pathCut': {
    samples: [
      layer('rpg', 'knifeSlice.ogg', { gain: 0.65, rate: 1.35, maxMs: 150 }),
    ],
    synthGain: 0.72,
  },
  'gameplay.tilePlace': {
    samples: [
      layer('casino', 'chipLay1.ogg', { gain: 0.95, rate: 1.12, maxMs: 110 }),
      layer('impact', 'impactWood_light_004.ogg', {
        gain: 0.45,
        rate: 1.25,
        maxMs: 90,
      }),
    ],
    synthGain: 0.28,
  },
  'gameplay.tileRemove': {
    samples: [
      layer('casino', 'chipLay3.ogg', { gain: 0.92, rate: 0.94, maxMs: 100 }),
    ],
  },
  'gameplay.place': {
    samples: [layer('casino', 'chipsStack2.ogg', { gain: 0.92, maxMs: 140 })],
    synthGain: 0.25,
  },
  'gameplay.wordAccepted': {
    samples: [layer('casino', 'chipsStack4.ogg', { gain: 0.52, maxMs: 160 })],
    synthGain: 0.92,
  },
  'gameplay.wordRejected': {
    samples: [layer('interface', 'error_003.wav', { gain: 0.62, maxMs: 260 })],
    synthGain: 0.65,
  },
  'gameplay.serve': {
    samples: [layer('digital', 'pepSound3.ogg', { gain: 0.75, maxMs: 130 })],
    synthGain: 0.58,
  },
  'gameplay.bouncePaddle': {
    samples: [
      layer('impact', 'impactPlate_light_001.ogg', {
        gain: 0.82,
        rate: 1.35,
        maxMs: 85,
      }),
      layer('digital', 'pepSound1.ogg', { gain: 0.52, rate: 1.15, maxMs: 85 }),
    ],
  },
  'gameplay.bounceWall': {
    samples: [
      layer('impact', 'impactPlate_medium_002.ogg', {
        gain: 0.88,
        rate: 0.95,
        maxMs: 95,
      }),
    ],
    synthGain: 0.35,
  },
  'gameplay.steer': {
    samples: [
      layer('digital', 'phaseJump2.ogg', { gain: 0.72, rate: 1.3, maxMs: 95 }),
    ],
    synthGain: 0.45,
  },
  'gameplay.crash': {
    samples: [
      layer('scifi', 'explosion_crunch_003.ogg', { gain: 0.92, maxMs: 560 }),
      layer('scifi', 'laser_retro_002.ogg', {
        gain: 0.48,
        rate: 0.78,
        maxMs: 320,
      }),
    ],
    synthGain: 0.52,
  },
  'gameplay.scoreIncrease': {
    samples: [
      layer('interface', 'confirmation_001.wav', { gain: 0.48, maxMs: 240 }),
    ],
    synthGain: 0.88,
  },
  'gameplay.combo': {
    samples: [layer('digital', 'powerUp7.ogg', { gain: 0.58, maxMs: 320 })],
    synthGain: 0.88,
  },
  'gameplay.danger': {
    samples: [layer('interface', 'bong_001.wav', { gain: 0.55, maxMs: 320 })],
    synthGain: 0.85,
  },
  'gameplay.clockTick': {
    samples: [
      layer('interface', 'tick_001.wav', { gain: 0.88, maxMs: 55 }),
      layer('rpg', 'metalClick.ogg', { gain: 0.48, rate: 1.35, maxMs: 50 }),
    ],
    synthGain: 0.35,
  },
  'gameplay.timerWarning': {
    samples: [
      layer('interface', 'tick_002.wav', { gain: 0.65, maxMs: 70 }),
      layer('interface', 'tick_002.wav', {
        offsetMs: 135,
        gain: 0.65,
        maxMs: 70,
      }),
    ],
    synthGain: 0.92,
  },
  'gameplay.timerExpired': {
    samples: [
      layer('impact', 'impactBell_heavy_000.ogg', {
        gain: 0.62,
        rate: 0.92,
        maxMs: 780,
      }),
    ],
    synthGain: 0.9,
  },
  'multiplayer.countdownTick': {
    samples: [layer('interface', 'tick_004.wav', { gain: 0.55, maxMs: 90 })],
    synthGain: 0.88,
  },
  'multiplayer.countdownFinal': {
    samples: [layer('interface', 'glass_005.wav', { gain: 0.55, maxMs: 300 })],
    synthGain: 0.92,
  },
  'gameplay.select': {
    samples: [layer('interface', 'select_005.wav', { maxMs: 85 })],
  },
  'gameplay.deselect': {
    samples: [layer('interface', 'back_001.wav', { maxMs: 85 })],
  },
  'gameplay.invalidMove': {
    samples: [layer('interface', 'error_004.wav', { gain: 0.68, maxMs: 220 })],
    synthGain: 0.58,
  },
  'gameplay.turnStart': {
    samples: [layer('interface', 'glass_002.wav', { gain: 0.42, maxMs: 180 })],
    synthGain: 0.88,
  },
  'gameplay.puzzleCorrect': {
    samples: [layer('interface', 'glass_004.wav', { gain: 0.42, maxMs: 180 })],
    synthGain: 0.9,
  },
  'gameplay.puzzleWrong': {
    samples: [layer('interface', 'error_005.wav', { gain: 0.58, maxMs: 280 })],
    synthGain: 0.72,
  },
  'gameplay.puzzleHint': {
    samples: [
      layer('interface', 'question_001.wav', { gain: 0.42, maxMs: 240 }),
    ],
    synthGain: 0.88,
  },
  'gameplay.resign': {
    samples: [
      layer('impact', 'impactWood_heavy_004.ogg', {
        gain: 0.58,
        rate: 0.88,
        maxMs: 180,
      }),
    ],
    synthGain: 0.88,
  },
  'gameplay.victory': {
    samples: [
      layer('impact', 'impactBell_heavy_001.ogg', {
        offsetMs: 620,
        gain: 0.35,
        rate: 1.25,
        maxMs: 850,
      }),
    ],
    synthGain: 1.0,
  },
  'gameplay.packCompleted': {
    samples: [
      layer('rpg', 'handleCoins.ogg', {
        offsetMs: 240,
        gain: 0.25,
        rate: 1.2,
        maxMs: 420,
      }),
      layer('impact', 'impactBell_heavy_003.ogg', {
        offsetMs: 680,
        gain: 0.38,
        rate: 1.35,
        maxMs: 900,
      }),
    ],
    synthGain: 1.0,
  },
};
