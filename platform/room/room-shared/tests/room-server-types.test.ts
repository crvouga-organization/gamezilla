import { expect, spyOn, test } from 'bun:test';
import {
  emitTamperRefusal,
  type RoomTamperRefusal,
} from '@platform/room-shared/room-server-types';

test('emitTamperRefusal forwards events to a custom sink without calling console.warn', () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  const seen: RoomTamperRefusal[] = [];
  try {
    const event: RoomTamperRefusal = {
      code: 'non_safe_integer_seq',
      layer: 'wire',
      reason: 'rejected non-safe-integer seq',
      count: 2,
    };
    emitTamperRefusal(event, (entry) => seen.push(entry));
    expect(seen).toEqual([event]);
    expect(warn).not.toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});

test('emitTamperRefusal logs structured JSON with and without count when no sink is provided', () => {
  const logged: unknown[][] = [];
  const warn = spyOn(console, 'warn').mockImplementation((...args) => {
    logged.push(args);
  });
  try {
    emitTamperRefusal({
      code: 'reserved_identity_rejected',
      layer: 'gateway',
      reason: 'reserved identity denied',
    });
    emitTamperRefusal({
      code: 'refusal_cap_reached',
      layer: 'room-server',
      reason: 'cap reached',
      count: 32,
    });
    expect(logged).toHaveLength(2);
    expect(JSON.parse(String(logged[0]?.[0]))).toEqual({
      event: 'match.tamper_refused',
      code: 'reserved_identity_rejected',
      layer: 'gateway',
      reason: 'reserved identity denied',
    });
    expect(JSON.parse(String(logged[1]?.[0]))).toEqual({
      event: 'match.tamper_refused',
      code: 'refusal_cap_reached',
      layer: 'room-server',
      reason: 'cap reached',
      count: 32,
    });
  } finally {
    warn.mockRestore();
  }
});
