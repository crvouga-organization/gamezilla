import { expect, test } from 'bun:test';
import { usePerspective } from '@platform/space-ui-client/visit';
import { createRoot } from 'solid-js';

// regression: perspective-judged-position-on-every-square
test('an unflipped board is read without asking whether it can flip', () => {
  let asked = 0;
  createRoot((dispose) => {
    const orientation = usePerspective(
      () => 'black',
      () => {
        asked += 1;
        return true;
      },
      () => false
    );
    expect(orientation()).toBe('black');
    dispose();
  });
  expect(asked).toBe(0);
});
