import type { Recipe } from './kit';
import { bells, click, cloth, key, softs, swish } from './kit';
import { brasses, chimes, neonZap, plucks, woodKnock } from './parts-harmonic';

export const TABLE_RECIPES: readonly Recipe[] = [
  {
    id: 'gameplay.drop',
    layer: 'play',
    tags: ['board', 'drop'],
    usage: 'A disc or piece falls through a column',
    parts: [
      swish(1450, 115, 28, { atMs: 0, gain: 0.82 }),
      neonZap(680, 260, 105, { gain: 0.35 }),
    ],
  },
  {
    id: 'gameplay.land',
    layer: 'play',
    tags: ['board', 'land'],
    usage: 'A dropped disc settles onto the stack',
    parts: [
      woodKnock(235, 75, 0, 0.92),
      key(310, 42, 4, 0.55),
      cloth(110, 82, 820, { atMs: 0, gain: 0.45 }),
    ],
  },
  {
    id: 'gameplay.push',
    layer: 'play',
    tags: ['board', 'push'],
    usage: 'A crate or block is pushed one cell',
    parts: [
      swish(480, 175, 65, { atMs: 0, gain: 0.62 }),
      woodKnock(122, 120, 16, 0.95),
      cloth(86, 155, 720, { atMs: 22, gain: 0.82 }),
    ],
  },
  {
    id: 'gameplay.crateHome',
    layer: 'play',
    tags: ['board', 'goal'],
    usage: 'A pushed block reaches its goal cell',
    parts: [
      woodKnock(145, 78, 0, 0.72),
      ...chimes(['D5', 'A5'], 52, 130, { startMs: 18, gain: 0.78 }),
    ],
  },
  {
    id: 'gameplay.shotFired',
    layer: 'play',
    tags: ['board', 'shot', 'naval'],
    usage: 'A naval artillery shell launches from the battery',
    parts: [{ atMs: 0, gain: 1, voice: { kind: 'cannon' } }],
  },
  {
    id: 'gameplay.hit',
    layer: 'feedback',
    tags: ['board', 'hit', 'naval'],
    usage: 'A shot strikes an armored warship hull and detonates',
    parts: [
      { atMs: 0, gain: 1, voice: { kind: 'blast' } },
      ...brasses(['D3'], 0, 220, { startMs: 14, gain: 0.42, brightness: 0.6 }),
    ],
  },
  {
    id: 'gameplay.miss',
    layer: 'play',
    tags: ['board', 'miss', 'naval'],
    usage: 'A shot plunges into open ocean water with a splash',
    parts: [{ atMs: 0, gain: 1, voice: { kind: 'splash' } }],
  },
  {
    id: 'gameplay.sunk',
    layer: 'message',
    tags: ['board', 'sunk', 'naval'],
    usage: 'A warship takes its final blow and sinks beneath the waves',
    parts: [
      { atMs: 0, gain: 1, voice: { kind: 'sink' } },
      ...bells(['A4', 'F#4', 'D4'], 145, 290, { startMs: 140, gain: 0.58 }),
      ...brasses(['D3'], 0, 480, {
        startMs: 120,
        gain: 0.45,
        brightness: 0.55,
      }),
    ],
  },
  {
    id: 'gameplay.sonarPing',
    layer: 'touch',
    tags: ['board', 'sonar', 'naval'],
    usage: 'Target coordinates lock on the naval sonar grid',
    parts: [
      {
        atMs: 0,
        gain: 1,
        voice: { kind: 'sonar', note: 'D6', durationMs: 140 },
      },
    ],
  },
  {
    id: 'gameplay.shipPlace',
    layer: 'play',
    tags: ['board', 'place', 'naval'],
    usage: 'A warship settles into position on the ocean chart',
    parts: [
      woodKnock(112, 115, 0, 0.85),
      cloth(80, 125, 760, { atMs: 0, gain: 0.78 }),
      swish(960, 185, 58, { atMs: 16, gain: 0.42 }),
    ],
  },
  {
    id: 'gameplay.shipRotate',
    layer: 'touch',
    tags: ['board', 'rotate', 'naval'],
    usage: 'A warship rotates between horizontal and vertical bearing',
    parts: [
      click(2800, 0, 0.55),
      key(215, 38, 0, 0.75),
      swish(1520, 78, 22, { atMs: 8, gain: 0.48 }),
    ],
  },
  {
    id: 'gameplay.fleetReady',
    layer: 'feedback',
    tags: ['board', 'fleet', 'naval'],
    usage: 'The final warship is deployed and the fleet is ready for battle',
    parts: [
      woodKnock(115, 95, 0, 0.55),
      ...bells(['D5', 'A5'], 85, 210, { startMs: 20, gain: 0.72 }),
      ...brasses(['D4', 'F#4', 'A4'], 0, 260, {
        startMs: 30,
        gain: 0.5,
        brightness: 0.72,
      }),
      ...chimes(['D6'], 0, 250, { startMs: 190, gain: 0.65 }),
    ],
  },
  {
    id: 'gameplay.cardDeal',
    layer: 'play',
    tags: ['cards', 'deal'],
    usage: 'Cards are dealt to the table',
    parts: [
      swish(1600, 62, 14, { atMs: 0, gain: 0.78 }),
      swish(1750, 62, 14, { atMs: 75, gain: 0.78 }),
      swish(1900, 62, 14, { atMs: 150, gain: 0.78 }),
      click(3100, 8, 0.35),
      click(3200, 83, 0.35),
      click(3300, 158, 0.35),
    ],
  },
  {
    id: 'gameplay.cardPass',
    layer: 'play',
    tags: ['cards', 'pass'],
    usage: 'Passing three cards across the Hearts table',
    parts: [
      swish(1250, 140, 42, { atMs: 0, gain: 0.85 }),
      swish(1450, 145, 50, { atMs: 78, gain: 0.78 }),
      cloth(120, 65, 760, { atMs: 155, gain: 0.55 }),
    ],
  },
  {
    id: 'gameplay.cardPlay',
    layer: 'play',
    tags: ['cards', 'play'],
    usage: 'A card is played onto the table',
    parts: [
      swish(1680, 68, 18, { atMs: 0, gain: 0.74 }),
      click(2800, 26, 0.45),
      cloth(140, 52, 880, { atMs: 28, gain: 0.76 }),
    ],
  },
  {
    id: 'gameplay.trickTaken',
    layer: 'play',
    tags: ['cards', 'trick'],
    usage: 'A trick is won and swept in',
    parts: [
      swish(1150, 130, 38, { atMs: 0, gain: 0.65 }),
      cloth(115, 72, 780, { atMs: 28, gain: 0.68 }),
      ...plucks(['D5', 'A5'], 58, 105, { startMs: 36, gain: 0.6 }),
    ],
  },
  {
    id: 'gameplay.heartsBroken',
    layer: 'message',
    tags: ['cards', 'hearts'],
    usage: 'The first heart is played and the suit opens',
    parts: [
      click(4200, 0, 0.55),
      ...bells(['B5', 'F#5', 'D5'], 95, 260, { startMs: 12, gain: 0.8 }),
      ...brasses(['B3', 'D4'], 0, 310, { startMs: 24, gain: 0.45 }),
    ],
  },
  {
    id: 'gameplay.queenOfSpades',
    layer: 'message',
    tags: ['cards', 'queen', 'spades'],
    usage: 'The Queen of Spades drops onto the trick',
    parts: [
      click(3600, 0, 0.58),
      cloth(95, 85, 860, { atMs: 10, gain: 0.55 }),
      ...brasses(['E4', 'D4', 'B3'], 125, 260, {
        startMs: 18,
        gain: 0.78,
        brightness: 0.65,
      }),
      ...bells(['B4', 'E4'], 140, 320, { startMs: 22, gain: 0.68 }),
    ],
  },
  {
    id: 'gameplay.shootMoon',
    layer: 'reward',
    tags: ['cards', 'moon', 'stinger'],
    usage: 'One player takes every scoring card in a deal',
    parts: [
      swish(2400, 480, 320, { atMs: 0, gain: 0.4 }),
      ...brasses(['D4', 'A4'], 0, 540, { startMs: 40, gain: 0.42 }),
      ...chimes(['D5', 'E5', 'F#5', 'A5', 'B5', 'D6'], 78, 340, {
        startMs: 20,
        gain: 0.92,
      }),
      ...bells(['F#6'], 0, 480, { startMs: 490, gain: 0.7 }),
    ],
  },
  {
    id: 'gameplay.wallPlace',
    layer: 'play',
    tags: ['board', 'wall'],
    usage: 'A wall is slotted between cells',
    parts: [
      woodKnock(138, 96, 0, 0.98),
      cloth(94, 88, 780, { atMs: 8, gain: 0.68 }),
      key(125, 72, 16, 0.55),
    ],
  },
  {
    id: 'gameplay.pawnJump',
    layer: 'play',
    tags: ['board', 'jump', 'quoridor'],
    usage: 'A pawn hops over an opponent pawn',
    parts: [
      woodKnock(250, 48, 0, 0.72),
      swish(1400, 95, 42, { atMs: 28, gain: 0.48 }),
      woodKnock(215, 68, 108, 0.96),
      ...plucks(['A5'], 0, 75, { startMs: 108, gain: 0.38 }),
    ],
  },
  {
    id: 'gameplay.pathExtend',
    layer: 'touch',
    tags: ['path', 'draw'],
    usage: 'A drawn path grows by one cell',
    parts: [
      ...plucks(['E5'], 0, 58, { gain: 0.82, brightness: 0.8 }),
      cloth(130, 32, 680, { atMs: 0, gain: 0.35 }),
    ],
  },
  {
    id: 'gameplay.pairConnected',
    layer: 'play',
    tags: ['path', 'connect'],
    usage: 'Two matching ends are joined by a path',
    parts: [
      ...plucks(['D5', 'F#5', 'A5'], 44, 125, { gain: 0.82, brightness: 0.88 }),
      ...chimes(['A5'], 0, 180, { startMs: 88, gain: 0.62 }),
    ],
  },
  {
    id: 'gameplay.pathCut',
    layer: 'play',
    tags: ['path', 'cut'],
    usage: 'A new path crosses and removes another',
    parts: [
      click(3200, 0, 0.55),
      ...plucks(['F#5', 'D5'], 48, 82, { startMs: 10, gain: 0.75 }),
    ],
  },
  {
    id: 'gameplay.tilePlace',
    layer: 'play',
    tags: ['words', 'tile'],
    usage: 'A wooden letter tile clicks onto the board',
    parts: [woodKnock(320, 52, 0, 0.94), click(2900, 0, 0.38)],
  },
  {
    id: 'gameplay.tileRemove',
    layer: 'touch',
    tags: ['words', 'tile'],
    usage: 'A wooden letter tile returns to the rack',
    parts: [
      woodKnock(240, 44, 0, 0.78),
      cloth(112, 38, 650, { atMs: 6, gain: 0.45 }),
    ],
  },
  {
    id: 'gameplay.wordAccepted',
    layer: 'play',
    tags: ['words', 'valid'],
    usage: 'A played word is valid and scores',
    parts: [
      woodKnock(280, 46, 0, 0.52),
      ...chimes(['D5', 'F#5', 'A5'], 54, 145, { startMs: 16, gain: 0.85 }),
    ],
  },
  {
    id: 'gameplay.wordRejected',
    layer: 'feedback',
    tags: ['words', 'invalid'],
    usage: 'A draft word is not valid',
    parts: [
      woodKnock(122, 82, 0, 0.75),
      ...softs(['F#4', 'E4'], 78, 125, { startMs: 18, gain: 0.72 }),
    ],
  },
  {
    id: 'gameplay.serve',
    layer: 'play',
    tags: ['ball', 'serve'],
    usage: 'A ball is put into play',
    parts: [neonZap(320, 760, 72, { gain: 0.78 }), key(230, 38, 0, 0.55)],
  },
  {
    id: 'gameplay.bouncePaddle',
    layer: 'play',
    tags: ['ball', 'paddle'],
    usage: 'The ball meets a paddle',
    parts: [neonZap(580, 420, 52, { gain: 0.82 }), key(260, 36, 0, 0.52)],
  },
  {
    id: 'gameplay.bounceWall',
    layer: 'play',
    tags: ['ball', 'wall'],
    usage: 'The ball rebounds off a wall',
    parts: [
      neonZap(280, 190, 48, { gain: 0.8 }),
      cloth(120, 44, 720, { atMs: 0, gain: 0.48 }),
    ],
  },
  {
    id: 'gameplay.steer',
    layer: 'touch',
    tags: ['cycle', 'turn'],
    usage: 'A racer turns a corner',
    parts: [
      neonZap(440, 820, 58, { gain: 0.76 }),
      swish(1650, 58, 16, { atMs: 0, gain: 0.45 }),
    ],
  },
  {
    id: 'gameplay.crash',
    layer: 'feedback',
    tags: ['cycle', 'crash'],
    usage: 'A racer hits a wall or trail',
    parts: [
      neonZap(620, 75, 290, { gain: 0.85 }),
      key(78, 280, 0, 0.92),
      swish(1350, 360, 26, { atMs: 0, gain: 0.88 }),
      ...brasses(['B2'], 0, 260, { gain: 0.55, brightness: 0.5 }),
    ],
  },
  {
    id: 'gameplay.danger',
    layer: 'feedback',
    tags: ['alert', 'check'],
    usage: 'The side to move is under direct threat',
    parts: [
      ...bells(['E5', 'B5'], 105, 160, { gain: 0.8 }),
      ...brasses(['E4'], 0, 220, { gain: 0.45, brightness: 0.6 }),
    ],
  },
];
