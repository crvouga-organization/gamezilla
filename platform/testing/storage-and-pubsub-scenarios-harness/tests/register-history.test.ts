import { describe, expect, test } from 'bun:test';
import {
  acknowledge,
  beginWrite,
  judgeReading,
  nextTurn,
  openRegisters,
} from '../src/register-history';

function readNow(
  registers: ReturnType<typeof openRegisters>,
  value: string | null
) {
  const now = nextTurn(registers);
  return (
    judgeReading(registers, { key: 'lamp', value, since: now, until: now })
      ?.kind ?? null
  );
}

describe('what a register can answer', () => {
  test('nothing was written yet, so only nothing is an answer', () => {
    const registers = openRegisters();
    expect(readNow(registers, null)).toBeNull();
    expect(readNow(registers, 'red')).toBe('unknown');
  });

  test('an acknowledged write replaces what was there before', () => {
    const registers = openRegisters();
    acknowledge(
      registers,
      beginWrite(registers, 'lamp', { by: 'one', value: 'red' })
    );
    expect(readNow(registers, null)).toBe('outdated');
    expect(readNow(registers, 'red')).toBeNull();
  });

  test('two writes at the same time may end in either order, but not in both', () => {
    const registers = openRegisters();
    const red = beginWrite(registers, 'lamp', { by: 'one', value: 'red' });
    const blue = beginWrite(registers, 'lamp', { by: 'two', value: 'blue' });
    acknowledge(registers, red);
    acknowledge(registers, blue);
    expect(readNow(registers, 'red')).toBeNull();
    const green = beginWrite(registers, 'lamp', { by: 'one', value: 'green' });
    expect(readNow(registers, 'green')).toBeNull();
    expect(readNow(registers, 'red')).toBe('outdated');
    acknowledge(registers, green);
    expect(readNow(registers, 'blue')).toBe('outdated');
  });

  test('a write without an answer may show up at any time or never', () => {
    const registers = openRegisters();
    beginWrite(registers, 'lamp', { by: 'one', value: 'red' });
    expect(readNow(registers, null)).toBeNull();
    acknowledge(
      registers,
      beginWrite(registers, 'lamp', { by: 'two', value: 'blue' })
    );
    expect(readNow(registers, 'blue')).toBeNull();
    expect(readNow(registers, 'red')).toBeNull();
  });
});

describe('what a slow or a cached reader can answer', () => {
  test('a refused write is never an answer', () => {
    const registers = openRegisters();
    const red = beginWrite(registers, 'lamp', { by: 'one', value: 'red' });
    red.isRefused = true;
    expect(readNow(registers, 'red')).toBe('refused');
  });

  test('a slow read may still see what was replaced while it ran', () => {
    const registers = openRegisters();
    acknowledge(
      registers,
      beginWrite(registers, 'lamp', { by: 'one', value: 'red' })
    );
    const since = nextTurn(registers);
    acknowledge(
      registers,
      beginWrite(registers, 'lamp', { by: 'two', value: 'blue' })
    );
    const until = nextTurn(registers);
    expect(
      judgeReading(registers, { key: 'lamp', value: 'red', since, until })
    ).toBeNull();
  });

  test('a reader with a cache has to know what its own server was told, and no more', () => {
    const registers = openRegisters();
    const cached = (value: string | null) => {
      const now = nextTurn(registers);
      const when = { key: 'lamp', since: now, until: now, knowsOnly: 'one' };
      return judgeReading(registers, { ...when, value })?.kind ?? null;
    };
    acknowledge(
      registers,
      beginWrite(registers, 'lamp', { by: 'one', value: 'red' })
    );
    acknowledge(
      registers,
      beginWrite(registers, 'lamp', { by: 'two', value: 'blue' })
    );
    const green = beginWrite(registers, 'lamp', { by: 'one', value: 'green' });
    expect(readNow(registers, 'green')).toBeNull();
    expect(readNow(registers, 'red')).toBe('outdated');
    expect(cached('red')).toBeNull();
    acknowledge(registers, green);
    expect(cached('red')).toBe('outdated');
  });
});
