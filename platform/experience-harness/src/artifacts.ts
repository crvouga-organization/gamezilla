// @io-wall-ok random
import { randomUUID } from 'node:crypto';
import type { Manifest } from './contracts';
export const executionId = () => randomUUID();
export function files(m: Manifest) {
  return [
    'manifest.json',
    ...m.media.map((v) => v.file),
    ...m.traces,
    ...(m.media.some((v) => v.inputs !== undefined) ? ['inputs.json'] : []),
    ...(m.contact ? [m.contact] : []),
    ...m.timeline.flatMap((s) => s.shots.flatMap((c) => [c.image, c.thumb])),
  ];
}

export function runKey(revision: string, scenario: string) {
  return revision + '/' + scenario + '/' + executionId();
}
