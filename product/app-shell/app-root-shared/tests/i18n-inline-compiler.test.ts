import { describe, expect, test } from 'bun:test';
import { compileInlineMessage, i18n } from '@product/app-root-shared/i18n';

describe('compileInlineMessage', () => {
  test('passes through plain strings', () => {
    expect(compileInlineMessage('Spaces')).toEqual(['Spaces']);
  });

  test('interpolates named and positional placeholders', () => {
    expect(compileInlineMessage('Hello {name}!')).toEqual([
      'Hello ',
      ['name'],
      '!',
    ]);
    expect(
      i18n._({
        id: 'test.interp',
        message: '{0} live spaces',
        values: { 0: 3 },
      })
    ).toBe('3 live spaces');
  });

  test('compiles plural blocks with # substitution', () => {
    const compiled = compileInlineMessage(
      '{count, plural, one {# space} other {# spaces}}'
    );
    expect(compiled).toEqual([
      ['count', 'plural', { one: ['#', ' space'], other: ['#', ' spaces'] }],
    ]);
    expect(
      i18n._({
        id: 'test.plural',
        message: '{count, plural, one {# space} other {# spaces}}',
        values: { count: 1 },
      })
    ).toBe('1 space');
    expect(
      i18n._({
        id: 'test.plural',
        message: '{count, plural, one {# space} other {# spaces}}',
        values: { count: 4 },
      })
    ).toBe('4 spaces');
  });

  // regression: exact-plural-ignored-in-inline-text
  test('an exact count wins over the plural form', () => {
    const message = '{n, plural, =1 {Made a friend} other {Made # friends}}';
    const shown = (n: number) =>
      i18n._({ id: 'test.exact', message, values: { n } });
    expect(shown(1)).toBe('Made a friend');
    expect(shown(2)).toBe('Made 2 friends');
  });

  test('handles unmatched opening braces without throwing', () => {
    expect(compileInlineMessage('a {unclosed')).toEqual(['a ', '{unclosed']);
  });
});

test('keeps literal hashes outside counts and named values inside plural cases', () => {
  expect(
    compileInlineMessage(
      'Game #{id}: {n, plural, one {{name} has # move} other {{name} has # moves}}.'
    )
  ).toEqual([
    'Game #',
    ['id'],
    ': ',
    [
      'n',
      'plural',
      {
        one: [['name'], ' has ', '#', ' move'],
        other: [['name'], ' has ', '#', ' moves'],
      },
    ],
    '.',
  ]);
});
