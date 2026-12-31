import { expect, test } from 'bun:test';
import {
  libraryPlan,
  membershipAt,
  publicationPolicy,
  publicationsExtent,
  recordEstimate,
} from '../src/listing-policy';

test('page boundaries follow adjacent records through every short sequence', () => {
  for (let bits = 0; bits < 256; bits++) {
    const roles = Array.from({ length: 8 }, (_, i) => (bits & (2 ** i)) !== 0);
    const groups = roles.map((_, i) => membershipAt(roles, i, (role) => role));
    const runs = groups.join(',').split('heading').filter(Boolean);
    expect(groups.filter((item) => item === 'heading')).toHaveLength(
      roles.filter((item) => !item).length
    );
    for (const group of runs) {
      const members = group.split(',').filter(Boolean);
      if (!members.length) continue;
      if (members.length === 1) expect(members).toEqual(['only']);
      else {
        expect(members[0]).toBe('first');
        expect(members.at(-1)).toBe('last');
        expect(members.slice(1, -1).every((item) => item === 'middle')).toBe(
          true
        );
      }
    }
  }
  for (const purpose of [
    'inbox',
    'friends',
    'activity',
    'search',
    'records',
  ] as const)
    expect(recordEstimate(purpose)).toBeGreaterThan(0);
  expect(recordEstimate('records')).toBe(68);
});

test('attempts leave room for recent progress and publications emphasize identification', () => {
  expect(libraryPlan).toEqual({ attempts: 'rows', creations: 'cards' });
  expect(publicationPolicy).toEqual({
    candidate: 'md',
    edition: 'xl',
    library: 'fill',
  });
});

test('a group of publications reserves the height its cards take', () => {
  const waiting = Array.from({ length: 6 }, () => 'waiting' as const);
  expect(publicationsExtent(waiting)).toBe(760);
  expect(publicationsExtent(['started', 'waiting'])).toBe(256);
  expect(publicationsExtent([])).toBe(0);
});
