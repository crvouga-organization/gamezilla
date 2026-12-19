import { expect, test } from 'bun:test';
import {
  createAppModeration,
  SHIPPED_TEAM_RULES,
} from '@libs/moderation-shared-ts/policy';
import { validateUsername } from '@libs/profile-shared-ts/username';
import { generateRandomUsername } from '@libs/profile-shared-ts/username-generator';

const rules = createAppModeration(SHIPPED_TEAM_RULES);

test('guest suggestions avoid hostile descriptions even with permissive content rules', () => {
  const permissive = { checkWrite: () => ({ allowed: true }) };
  expect(generateRandomUsername(permissive, 2914)).toBe('SilverDragonfly690');
  for (const seed of [
    2914, 117, 182, 457, 464, 579, 650, 1409, 1516, 1567, 2709,
  ]) {
    const name = generateRandomUsername(permissive, seed);
    expect(name).not.toMatch(
      /xenophobic|evil|booby|sexual|ugly|drunk|violent|stupid|pregnant|naked|toxic/i
    );
    expect(validateUsername(name, rules)).toBeNull();
  }
});

test('new usernames retain the two words and three digits format and replay identically', () => {
  const names = new Set<string>();
  const numbers = new Set<string>();
  for (const seed of [
    0,
    '',
    ...Array.from({ length: 100 }, (_, i) => `guest-${i}:seed:0`),
  ]) {
    const name = generateRandomUsername(rules, seed);
    expect(generateRandomUsername(rules, seed)).toBe(name);
    expect(name).toMatch(/^[A-Z][a-z]+[A-Z][a-z]+[1-9]\d{2}$/);
    expect(validateUsername(name, rules)).toBeNull();
    names.add(name);
    numbers.add(name.slice(-3));
  }
  expect(names.size).toBeGreaterThan(95);
  expect(numbers.size).toBeGreaterThan(50);
});

test('team exclusions retry deterministically and never return a rejected fallback', () => {
  const seed = 'guest:seed:0';
  const initial = generateRandomUsername(rules, seed);
  const restricted = createAppModeration([
    { kind: 'username', name: initial, sinceMs: 0 },
  ]);
  const replacement = generateRandomUsername(restricted, seed);
  expect(replacement).not.toBe(initial);
  expect(generateRandomUsername(restricted, seed)).toBe(replacement);
  expect(validateUsername(replacement, restricted)).toBeNull();
  expect(() =>
    generateRandomUsername({ checkWrite: () => ({ allowed: false }) }, seed)
  ).toThrow();
});
