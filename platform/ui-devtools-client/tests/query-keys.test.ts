import { expect, test } from 'bun:test';
import { queryCommand } from '../src/query-keys';

const keys = {
  altKey: false,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  repeat: false,
};
const modes = ['editing', 'suggesting', 'dismissed'] as const;
for (const mac of [true, false]) {
  for (const mode of modes) {
    test(
      'query keyboard commands on ' + (mac ? 'Mac' : 'PC') + ' while ' + mode,
      () => {
        const tab = { ...keys, key: 'Tab' };
        const enter = { ...keys, key: 'Enter' };
        expect(
          queryCommand({ ...enter, metaKey: mac, ctrlKey: !mac }, mode, mac)
        ).toBe('run');
        expect(queryCommand({ ...enter, shiftKey: true }, mode, mac)).toBe(
          'advance'
        );
        expect(queryCommand(enter, mode, mac)).toBe(
          mode === 'suggesting' ? 'pick' : 'native'
        );
        expect(queryCommand({ ...tab, key: 'Escape' }, mode, mac)).toBe(
          'dismiss'
        );
        expect(queryCommand(tab, mode, mac)).toBe(
          (
            {
              editing: 'indent',
              suggesting: 'pick',
              dismissed: 'native',
            } as const
          )[mode]
        );
        for (const modify of [
          'ctrlKey',
          'shiftKey',
          'metaKey',
          'altKey',
          'repeat',
        ]) {
          expect(queryCommand({ ...tab, [modify]: true }, mode, mac)).toBe(
            'native'
          );
        }
        for (const key of ['ArrowDown', 'ArrowUp']) {
          const direction = key === 'ArrowDown' ? 'next' : 'previous';
          expect(queryCommand({ ...keys, key }, mode, mac)).toBe(
            mode === 'suggesting' ? direction : 'native'
          );
          expect(
            queryCommand({ ...keys, key, shiftKey: true }, mode, mac)
          ).toBe('native');
        }
      }
    );
  }
}
