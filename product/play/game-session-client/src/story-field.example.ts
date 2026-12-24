import { present } from '@platform/assert-shared/present';

export function inputWithin(field: HTMLElement): HTMLInputElement {
  return present(field.querySelector('input'), 'the input of this field');
}
