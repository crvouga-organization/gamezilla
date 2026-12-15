import { type CuratedSpec, layer } from './ui';

export const CURATED_GAMES: Readonly<Record<string, CuratedSpec>> = {
  'chess.move': {
    samples: [
      layer('impact', 'impactWood_light_001.ogg', {
        gain: 1.0,
        rate: 1.08,
        maxMs: 110,
      }),
    ],
    synthGain: 0.25,
  },
  'chess.capture': {
    samples: [
      layer('impact', 'impactWood_heavy_002.ogg', {
        gain: 0.95,
        rate: 1.05,
        maxMs: 150,
      }),
      layer('impact', 'impactWood_light_003.ogg', {
        offsetMs: 14,
        gain: 0.55,
        maxMs: 100,
      }),
    ],
    synthGain: 0.22,
  },
  'chess.castle': {
    samples: [
      layer('impact', 'impactWood_light_002.ogg', {
        gain: 0.92,
        rate: 1.1,
        maxMs: 105,
      }),
      layer('impact', 'impactWood_medium_001.ogg', {
        offsetMs: 118,
        gain: 1.0,
        rate: 1.02,
        maxMs: 130,
      }),
    ],
    synthGain: 0.18,
  },
  'chess.check': {
    samples: [
      layer('impact', 'impactWood_medium_000.ogg', { gain: 0.65, maxMs: 120 }),
      layer('impact', 'impactBell_heavy_001.ogg', {
        offsetMs: 28,
        gain: 0.32,
        rate: 1.5,
        maxMs: 360,
      }),
    ],
    synthGain: 0.85,
  },
  'chess.checkmate': {
    samples: [
      layer('impact', 'impactWood_heavy_000.ogg', { gain: 0.85, maxMs: 180 }),
      layer('impact', 'impactBell_heavy_000.ogg', {
        offsetMs: 55,
        gain: 0.55,
        maxMs: 850,
      }),
    ],
    synthGain: 0.95,
  },
  'chess.stalemate': {
    samples: [
      layer('impact', 'impactWood_medium_004.ogg', { gain: 0.65, maxMs: 140 }),
      layer('impact', 'impactBell_heavy_004.ogg', {
        offsetMs: 45,
        gain: 0.42,
        rate: 0.9,
        maxMs: 700,
      }),
    ],
    synthGain: 0.88,
  },
  'chess.promote': {
    samples: [
      layer('impact', 'impactWood_light_004.ogg', { gain: 0.65, maxMs: 100 }),
    ],
    synthGain: 0.95,
  },
  'chess.illegal': {
    samples: [
      layer('impact', 'impactSoft_medium_001.ogg', { gain: 0.72, maxMs: 160 }),
    ],
    synthGain: 0.72,
  },
  'chess.gameEnd': {
    samples: [
      layer('impact', 'impactBell_heavy_002.ogg', { gain: 0.48, maxMs: 780 }),
    ],
    synthGain: 0.88,
  },
  'gameplay.shotFired': {
    samples: [
      layer('scifi', 'low_frequency_explosion_001.ogg', {
        gain: 0.75,
        rate: 1.35,
        maxMs: 320,
      }),
    ],
    synthGain: 0.82,
  },
  'gameplay.hit': {
    samples: [
      layer('scifi', 'explosion_crunch_000.ogg', { gain: 0.92, maxMs: 540 }),
      layer('scifi', 'impact_metal_002.ogg', {
        offsetMs: 12,
        gain: 0.65,
        maxMs: 360,
      }),
    ],
    synthGain: 0.62,
  },
  'gameplay.miss': {
    samples: [
      layer('impact', 'impactSoft_medium_002.ogg', {
        gain: 0.48,
        rate: 0.82,
        maxMs: 220,
      }),
    ],
    synthGain: 0.95,
  },
  'gameplay.sunk': {
    samples: [
      layer('scifi', 'low_frequency_explosion_000.ogg', {
        gain: 0.88,
        maxMs: 720,
      }),
      layer('scifi', 'explosion_crunch_002.ogg', {
        offsetMs: 145,
        gain: 0.78,
        maxMs: 650,
      }),
      layer('rpg', 'creak1.ogg', {
        offsetMs: 260,
        gain: 0.58,
        rate: 0.82,
        maxMs: 620,
      }),
      layer('impact', 'impactBell_heavy_003.ogg', {
        offsetMs: 380,
        gain: 0.48,
        maxMs: 850,
      }),
    ],
    synthGain: 0.72,
  },
  'gameplay.shipPlace': {
    samples: [
      layer('impact', 'impactPlank_medium_001.ogg', {
        gain: 0.88,
        rate: 0.85,
        maxMs: 220,
      }),
      layer('rpg', 'doorClose_1.ogg', { offsetMs: 14, gain: 0.52, maxMs: 220 }),
    ],
    synthGain: 0.35,
  },
  'gameplay.shipRotate': {
    samples: [
      layer('rpg', 'metalLatch.ogg', { gain: 0.82, rate: 1.15, maxMs: 140 }),
    ],
    synthGain: 0.38,
  },
  'gameplay.fleetReady': {
    samples: [
      layer('impact', 'impactBell_heavy_003.ogg', {
        gain: 0.45,
        rate: 1.32,
        maxMs: 420,
      }),
      layer('rpg', 'metalClick.ogg', { gain: 0.45, maxMs: 90 }),
    ],
    synthGain: 0.92,
  },
  'gameplay.cardDeal': {
    samples: [layer('casino', 'cardFan1.ogg', { gain: 1.0, maxMs: 460 })],
  },
  'gameplay.cardPass': {
    samples: [
      layer('casino', 'cardSlide1.ogg', { gain: 0.9, maxMs: 170 }),
      layer('casino', 'cardSlide4.ogg', {
        offsetMs: 75,
        gain: 0.88,
        maxMs: 170,
      }),
      layer('casino', 'cardPlace1.ogg', {
        offsetMs: 155,
        gain: 0.82,
        maxMs: 140,
      }),
    ],
  },
  'gameplay.cardPlay': {
    samples: [layer('casino', 'cardPlace2.ogg', { gain: 1.0, maxMs: 180 })],
  },
  'gameplay.trickTaken': {
    samples: [layer('casino', 'cardShove1.ogg', { gain: 0.92, maxMs: 280 })],
    synthGain: 0.35,
  },
  'gameplay.heartsBroken': {
    samples: [
      layer('impact', 'impactGlass_heavy_001.ogg', { gain: 0.78, maxMs: 420 }),
    ],
    synthGain: 0.82,
  },
  'gameplay.queenOfSpades': {
    samples: [
      layer('casino', 'cardPlace4.ogg', { gain: 0.72, maxMs: 140 }),
      layer('impact', 'impactBell_heavy_004.ogg', {
        offsetMs: 24,
        gain: 0.55,
        rate: 0.78,
        maxMs: 680,
      }),
    ],
    synthGain: 0.92,
  },
  'gameplay.shootMoon': {
    samples: [layer('casino', 'cardFan2.ogg', { gain: 0.52, maxMs: 360 })],
    synthGain: 0.96,
  },
  'gameplay.drop': {
    samples: [
      layer('interface', 'drop_002.wav', {
        gain: 0.65,
        rate: 1.15,
        maxMs: 130,
      }),
    ],
    synthGain: 0.78,
  },
  'gameplay.land': {
    samples: [
      layer('casino', 'chipsCollide1.ogg', { gain: 0.96, maxMs: 150 }),
      layer('impact', 'impactWood_light_003.ogg', {
        offsetMs: 4,
        gain: 0.45,
        maxMs: 110,
      }),
    ],
  },
};
