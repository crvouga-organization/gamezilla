import { expect, test } from 'bun:test';
import { isBlank, normalizeLandmarks } from '../src/capture-signature';
import {
  adoptCaptures,
  publishCaptures,
  renewObservations,
} from '../src/knowledge-publication';
import {
  competitor,
  evidence,
  knowledge,
  observation,
  staged,
} from './fixtures';

const policy = knowledge().policy.capture;
const open = competitor({
  evidence: [],
  access: {
    ...competitor().access,
    images: 'repository',
  },
});

test('a first capture becomes evidence with a content-addressed image', () => {
  const result = publishCaptures(open, [staged()], policy);
  expect(result.added).toBe(1);
  expect(result.images).toEqual([
    {
      from: '/staged/board.webp',
      to: `docs/competitive-intelligence/images/rival-${'a'.repeat(16)}.webp`,
    },
  ]);
});

test('images of a rival that keeps its rights are never published', () => {
  const closed = competitor({ evidence: [] });
  const result = publishCaptures(closed, [staged()], policy);
  expect(result.images).toEqual([]);
  expect(result.evidence[0]?.image?.storage).toBe('withheld');
});

test('repeating the same exploration on the same day changes nothing', () => {
  const first = publishCaptures(open, [staged()], policy);
  const again = publishCaptures(
    { ...open, evidence: [...first.evidence] },
    [staged({ capturedAt: '2026-01-10T18:00:00Z', sha256: 'b'.repeat(64) })],
    policy
  );
  expect(again.evidence).toEqual(first.evidence);
  expect(again.images).toEqual([]);
  expect(again.changes).toEqual([]);
  expect(again.added).toBe(0);
});

test('two captures with the same bytes share one image', () => {
  const result = publishCaptures(
    open,
    [staged(), staged({ id: 'rival.play.copy', step: 'play.copy' })],
    policy
  );
  expect(result.reused).toBe(1);
  expect(result.images).toHaveLength(1);
});

test('look-alike captures of different states keep their own images', () => {
  const result = publishCaptures(
    open,
    [staged(), staged({ id: 'rival.play.next', sha256: 'c'.repeat(64) })],
    policy
  );
  expect(result.images).toHaveLength(2);
});

test('a changed interface is reported and valid evidence is kept', () => {
  const first = publishCaptures(open, [staged()], policy);
  const changed = staged({
    capturedAt: '2026-03-01T10:00:00Z',
    landmarks: ['heading Play', 'button Rematch', 'button Share'],
    dhash: 'ffffffffffffff00',
    sha256: 'd'.repeat(64),
  });
  const known = { ...open, evidence: [...first.evidence] };
  const second = publishCaptures(known, [changed], policy);
  expect(second.evidence).toEqual(first.evidence);
  expect(second.changes).toMatchObject([
    {
      id: 'rival.play.board.2026-03-01',
      review: 'pending',
      added: ['button Rematch', 'button Share'],
      removed: ['button Resign', 'button Draw'],
    },
  ]);
  const third = publishCaptures(known, [changed], policy, second.changes);
  expect(third.changes).toEqual([]);
});

test('confirming a capture keeps the description a reviewer corrected', () => {
  const reviewed = evidence({
    description: 'A reviewer corrected this text by hand.',
    landmarks: [...staged().landmarks],
  });
  const result = publishCaptures(
    { ...open, evidence: [reviewed] },
    [staged({ capturedAt: '2026-02-01T10:00:00Z' })],
    policy
  );
  expect(result.confirmed).toEqual([reviewed.id]);
  expect(result.evidence[0]?.description).toBe(reviewed.description);
});

test('moving content on an unchanged page is not a change', () => {
  const first = publishCaptures(open, [staged()], policy);
  const second = publishCaptures(
    { ...open, evidence: [...first.evidence] },
    [staged({ dhash: 'ffffffffffffff00', capturedAt: '2026-02-01T10:00:00Z' })],
    policy
  );
  expect(second.changes).toEqual([]);
  expect(second.confirmed).toEqual(['rival.play.board']);
});

test('a record is renewed only when every repeatable capture was confirmed', () => {
  const record = competitor({
    evidence: [
      evidence({ capturedAt: '2026-04-01' }),
      evidence({ id: 'rival.play.result', capturedAt: '2026-01-10' }),
    ],
    observations: [
      observation(),
      observation({
        id: 'rival.result.gomoku',
        evidence: ['rival.play.board', 'rival.play.result'],
      }),
    ],
  });
  const renewed = renewObservations(record, ['rival.play.board']);
  expect(renewed.map((entry) => entry.observedAt)).toEqual([
    '2026-04-01',
    '2026-01-10',
  ]);
});

test('adopting the same owner capture twice keeps one record', () => {
  const capture = {
    path: 'docs/ui-inspo/rival-home.png',
    title: 'home',
    sha256: 'e'.repeat(64),
    dhash: null,
    capturedAt: '2026-01-01',
    viewport: null,
  };
  const once = adoptCaptures(open, [capture]);
  const twice = adoptCaptures({ ...open, evidence: once }, [capture]);
  expect(once).toHaveLength(1);
  expect(twice).toEqual(once);
});

test('a page that has not painted yet is told apart from a changed page', () => {
  const dhash = '0'.repeat(16);
  expect(isBlank({ landmarks: [], dhash })).toBe(true);
  expect(isBlank({ landmarks: ['button Play'], dhash })).toBe(false);
  expect(isBlank({ landmarks: [], dhash: '00000000000000ff' })).toBe(false);
});

test('adverts and content declared volatile never count as landmarks', () => {
  const raw = ['Play 12', 'Close shopping anchor', 'heading: QXZW', 'Resign'];
  expect(normalizeLandmarks(raw, ['^heading: [A-Z]{4}$'])).toEqual([
    'Play #',
    'Resign',
  ]);
});
