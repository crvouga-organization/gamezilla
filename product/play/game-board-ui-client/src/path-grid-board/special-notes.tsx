import { useLingui } from '@platform/lingui-solid-client/macro';
import type { PathTerrain } from './geometry';
export function specialNotes(index: number, shape: PathTerrain) {
  const { t } = useLingui();
  const notes: string[] = [];
  const lock = shape.locks?.get(index);
  if (lock)
    notes.push(
      lock.ordinal
        ? t`Waypoint ${lock.label}${lock.ordinal}: stop ${lock.ordinal} for pair ${lock.label}`
        : t`Waypoint for pair ${lock.label}`
    );
  const gate = shape.gates?.get(index);
  if (gate) {
    const names = {
      n: t`north`,
      e: t`east`,
      s: t`south`,
      w: t`west`,
    };
    notes.push(t`One-way gate pointing ${names[gate]}`);
  }
  return notes;
}
