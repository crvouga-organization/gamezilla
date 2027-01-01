export const ART = {
  ink: '#123833',
  pine: '#0c6052',
  green: '#64b55e',
  mint: '#a9e9aa',
  teal: '#10b6ad',
  lagoon: '#008684',
  blue: '#3479bd',
  sky: '#82d7f1',
  gold: '#ffbf35',
  ochre: '#e58d20',
  orange: '#f67c3e',
  red: '#ef5649',
  berry: '#bb4148',
  ivory: '#fff0cf',
  paper: '#fffaf0',
  sand: '#ebba78',
  wood: '#ac6238',
  slate: '#497681',
  mist: '#c4e1dd',
} as const;

export const ART_STYLE = {
  viewBox: '0 0 48 48',
  stroke: ART.ink,
  weight: 2,
  logoViewBox: '0 0 100 100',
  tileRadius: 24,
  logoWeight: 4,
  sceneWeight: 2.5,
  wordmarkRatio: 0.68,
  wordmarkLeading: 1.1,
  tile: ART.pine,
} as const;

export const PIECE_PALETTES = {
  neo: {
    whiteFill: '#f8fafc',
    whiteStroke: '#1e293b',
    blackFill: '#1e293b',
    blackStroke: '#e2e8f0',
    strokeWidth: 2.1,
  },
  classic: {
    whiteFill: '#fff8e7',
    whiteStroke: '#2b2118',
    blackFill: '#2b2118',
    blackStroke: '#f5e6c8',
    strokeWidth: 2.4,
  },
  'high-contrast': {
    whiteFill: '#ffffff',
    whiteStroke: '#000000',
    blackFill: '#0b0b0b',
    blackStroke: '#ffffff',
    strokeWidth: 3.1,
  },
} as const;
