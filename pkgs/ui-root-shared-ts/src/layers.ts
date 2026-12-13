import designTokens from './design-tokens.json' with { type: 'json' };
import { readGroup, readNumber } from './design-tokens.ts';

const { layer: layerTokens } = designTokens;

export const layer = readGroup({}, layerTokens, readNumber);

export const SURFACE_STACK_BASE = layer.surface;

export const SURFACE_STACK_STEP = 10;
