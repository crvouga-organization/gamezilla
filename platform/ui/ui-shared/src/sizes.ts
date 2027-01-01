import designTokens from './design-tokens.json' with { type: 'json' };
import { readFontStack, readGroup, readPx } from './design-tokens.ts';

const { size } = designTokens;

export const brandMarkSize = readGroup({ size }, size.brandMark, readPx);

export const iconSize = readGroup({}, size.icon, readPx);

export const controlSize = readGroup({}, size.control, readPx);

export const maxWidth = readGroup({}, size.maxWidth, readPx);

export const toggleSize = readGroup({}, size.toggle, readPx);

export const barSize = readGroup({}, size.bar, readPx);

export const ringSize = readGroup({}, size.ring, readPx);

export const resolvedFonts = readGroup(
  {},
  designTokens.font.family,
  readFontStack
);
export const breakpoint = readGroup({}, designTokens.breakpoint, readPx);
