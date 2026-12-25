import { describe, expect, test } from 'bun:test';
import { DRIVER_KEY_TO_DOM } from '@platform/ui-testing-shared/keys';
import {
  DRIVER_KEY_TO_USER_EVENT,
  escapeUserEventText,
  userEventKeyFromDom,
} from '@platform/ui-testing-solid-dom-shared/dom-keys';

describe('dom keys', () => {
  test('every portable key has a user-event descriptor', () => {
    const descriptors: Record<string, string | undefined> =
      DRIVER_KEY_TO_USER_EVENT;
    for (const key of Object.keys(DRIVER_KEY_TO_DOM)) {
      expect(descriptors[key]).toBeString();
    }
  });

  test('DOM identifiers map back to their descriptor', () => {
    expect(userEventKeyFromDom('ArrowLeft')).toBe('{ArrowLeft}');
    expect(userEventKeyFromDom('Home')).toBe('{Home}');
    expect(userEventKeyFromDom('End')).toBe('{End}');
  });

  test('unmapped printable keys type as themselves', () => {
    expect(userEventKeyFromDom('a')).toBe('a');
    expect(escapeUserEventText('{a}')).toBe('{{a}');
  });
});
