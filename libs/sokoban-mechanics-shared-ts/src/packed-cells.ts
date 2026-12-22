import { present } from '@pkgs/assert-root-shared-ts/present';

export function cellAt(cells: Int32Array, at: number): number {
  return present(cells[at], 'cell inside its packed array');
}
