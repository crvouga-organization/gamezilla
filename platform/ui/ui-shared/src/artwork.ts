import { ART } from './palette-values.ts';

export { ART };

const logoSize = 100;

export const ART_STYLE = {
  viewBox: '0 0 48 48',
  stroke: ART.ink,
  weight: 2,
  logoSize,
  logoViewBox: `0 0 ${logoSize} ${logoSize}`,
  tileRadius: 24,
  logoWeight: 3.5,
  sceneWeight: 2.5,
  wordmarkRatio: 0.68,
  wordmarkLeading: 1.1,
  tile: ART.brandDeep,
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
