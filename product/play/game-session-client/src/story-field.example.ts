import { present } from '@pkgs/assert-root-shared-ts/present';

export function inputWithin(field: HTMLElement): HTMLInputElement {
  return present(field.querySelector('input'), 'the input of this field');
}
