import { describe, expect, test } from 'bun:test';
import { normalizeSearchQuery } from '@product/user-search-shared/search-query-text';
import {
  damerauLevenshtein,
  type SearchableUserFields,
  scoreUserSearchMatch,
  typoAnchorChunks,
  userSearchHighlightQuery,
} from '@product/user-search-shared/user-search-match';

const ALICE: SearchableUserFields = {
  userId: 'd33ab2aa-39c4-4513-926a-afc1023cb888',
  username: 'alice_player',
  displayName: 'Alice Chen',
  bio: 'Loves blitz endgames',
  city: 'Phoenix',
  region: 'Arizona',
  country: 'United States',
  locationLabel: 'Phoenix, Arizona, United States',
  playStyle: 'competitive',
};

const BJV: SearchableUserFields = {
  userId: '80a4bc89-9e0c-40e5-a87b-d0b8213e63b5',
  username: 'bjvouga',
  city: 'San Francisco',
  region: 'California',
  country: 'United States',
  locationLabel: 'San Francisco, California, United States',
  playStyle: 'casual',
};

describe('user search query normalization', () => {
  test('strips whitespace and leading @ symbols', () => {
    expect(normalizeSearchQuery('  @bjvouga  ')).toBe('bjvouga');
    expect(normalizeSearchQuery('@@Alice')).toBe('alice');
    expect(normalizeSearchQuery('@@@')).toBe('');
    expect(userSearchHighlightQuery('  @BJVouga ')).toBe('BJVouga');
  });

  test('computes Damerau-Levenshtein with adjacent transpositions', () => {
    expect(damerauLevenshtein('bjvuoga', 'bjvouga', 2)).toBe(1);
    expect(damerauLevenshtein('bjvoga', 'bjvouga', 2)).toBe(1);
    expect(damerauLevenshtein('alcie', 'alice', 1)).toBe(1);
    expect(damerauLevenshtein('zznobody', 'alice', 2)).toBeGreaterThan(2);
  });

  test('produces typo anchor chunks covering single and double edits', () => {
    expect(typoAnchorChunks('bob')).toEqual([]);
    expect(typoAnchorChunks('acbd')).toContain('abcd');
    expect(typoAnchorChunks('bjvoga').length).toBeGreaterThanOrEqual(2);
    expect(typoAnchorChunks('pheonix').length).toBeGreaterThanOrEqual(2);
  });
});

describe('forgiving username matching', () => {
  test('matches prefix, substring, @handle, separator variants, and typos', () => {
    expect(scoreUserSearchMatch('bjv', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('vouga', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('@bjvouga', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('bj vouga', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('bj-vouga', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('bj_vouga', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('bjvoga', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('bjvuoga', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('bjvog', BJV)).not.toBeNull();

    expect(scoreUserSearchMatch('aliceplayer', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('alice player', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('player', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('alcie', ALICE)).not.toBeNull();
  });

  test('keeps short literal underscore queries exact and avoids noise', () => {
    const ab: SearchableUserFields = { userId: 'u1', username: 'a_b' };
    const abc: SearchableUserFields = { userId: 'u2', username: 'abc' };
    expect(scoreUserSearchMatch(' A_ ', ab)).not.toBeNull();
    expect(scoreUserSearchMatch(' A_ ', abc)).toBeNull();
    expect(scoreUserSearchMatch('zz_nobody', ALICE)).toBeNull();
    expect(scoreUserSearchMatch('zz_nobody', BJV)).toBeNull();
  });

  test('ranks exact > prefix > substring > public info > typo', () => {
    const exact = scoreUserSearchMatch('bjvouga', BJV) ?? 0;
    const prefix = scoreUserSearchMatch('bjv', BJV) ?? 0;
    const sub = scoreUserSearchMatch('vouga', BJV) ?? 0;
    const city = scoreUserSearchMatch('San Francisco', BJV) ?? 0;
    const typo = scoreUserSearchMatch('bjvoga', BJV) ?? 0;
    expect(exact).toBeGreaterThan(prefix);
    expect(prefix).toBeGreaterThan(sub);
    expect(sub).toBeGreaterThan(city);
    expect(city).toBeGreaterThan(typo);
    expect(typo).toBeGreaterThan(0);
  });
});

describe('public identifiable information matching', () => {
  test('matches public display name, location, play style, bio, userId, and cross-field tokens', () => {
    expect(scoreUserSearchMatch('Alice Chen', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('Phoenix', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('pheonix', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('Arizona', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('United States', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('sanfrancisco', BJV)).not.toBeNull();
    expect(scoreUserSearchMatch('competitive', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('endgames', ALICE)).not.toBeNull();
    expect(
      scoreUserSearchMatch('d33ab2aa-39c4-4513-926a-afc1023cb888', ALICE)
    ).not.toBeNull();
    expect(scoreUserSearchMatch('d33ab2aa', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('alice phoenix', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('chen competitive', ALICE)).not.toBeNull();
    expect(scoreUserSearchMatch('alice seattle', ALICE)).toBeNull();
  });

  test('short queries do not falsely match unrelated user UUID prefixes', () => {
    expect(scoreUserSearchMatch('d', ALICE)).toBeNull();
    expect(scoreUserSearchMatch('d33', ALICE)).toBeNull();
  });
});
