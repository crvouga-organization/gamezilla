export const REPRODUCTIONS = ['confirmed', 'pending', 'failed'] as const;
export type Reproduction = (typeof REPRODUCTIONS)[number];

export const RESOLUTIONS = [
  'fixed',
  'duplicate',
  'false-positive',
  'not-reproducible',
  'expected-behavior',
] as const;
export type Resolution = (typeof RESOLUTIONS)[number];
