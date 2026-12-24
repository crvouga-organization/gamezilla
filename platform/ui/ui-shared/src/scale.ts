import designTokens from './design-tokens.json' with { type: 'json' };
import { readGroup, readNumber, readPx } from './design-tokens.ts';

const { font, opacity: opacityTokens, radius, space } = designTokens;

export const spacing = readGroup({ space }, space.scale, readPx);

export const spaceSize = readGroup({ space }, space.size, readPx);

export const fontSize = readGroup({ font }, font.size, readPx);

export const lineHeight = readGroup({ font }, font.lineHeight, readNumber);

export const fontLeading = readGroup({ font }, font.leading, readPx);

export const fontWeight = readGroup({ font }, font.weight, readNumber);

export const borderRadius = readGroup({ radius }, radius.scale, readPx);

export const radiusRole = readGroup({ radius }, radius.role, readPx);

export const spaceRole = readGroup({ space }, space.role, readPx);

export const opacity = readGroup({}, opacityTokens, readNumber);

export type SpacingKey = keyof typeof spacing;
export type BorderRadiusKey = keyof typeof borderRadius;
