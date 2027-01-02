import { expect, test } from 'bun:test';
import {
  type Crash,
  firstParty,
  type KnownCrash,
  type Place,
  readableReport,
  readCrash,
  sameCrash,
  signatureIn,
  signatureOf,
  sourceOf,
} from './crash-report';

const VERSION = '101888a14abe0b8c85c6221dc6228a1d02240fa7';
const report = (happened: string) =>
  [
    '<!-- bug-report id=f836c813 reporter=8eee2242 -->',
    '',
    '**What happened**',
    '',
    '```text',
    happened,
    '```',
    '',
    `Version [\`101888a14abe\`](https://github.com/o/r/commit/${VERSION}) · Platform \`web\``,
  ].join('\n');
const BODY = report(
  'Automatic crash: TypeError\nspace-CLDl3nuF.js:53:26391\nopening-solid-3Zcw4BX4.js:3:22941'
);
const crash: Crash = { error: 'TypeError', version: VERSION, frames: [] };
const place = (line: number, code: string): Place => ({
  path: 'product/spaces/spaces-client/src/space-open-tab-strip.tsx',
  line,
  code,
});
const PLACES = [
  place(39, 'const customTitle = title().trim();'),
  place(38, 'const label = createMemo(() => {'),
];

function signed(places: readonly Place[] = PLACES, from = crash): string {
  const signature = signatureOf(from, places);
  if (signature === undefined) throw new Error('No signature');
  return signature;
}

test('a crash report is read into its error, version and positions', () => {
  expect(readCrash(BODY)).toEqual({
    error: 'TypeError',
    version: VERSION,
    frames: [
      { file: 'space-CLDl3nuF.js', line: 53, column: 26391 },
      { file: 'opening-solid-3Zcw4BX4.js', line: 3, column: 22941 },
    ],
  });
});

test('text that is not a position or a crash is left out', () => {
  expect(readCrash(report('The board is upside down'))).toBeUndefined();
  expect(readCrash('Automatic crash: TypeError')).toBeUndefined();
  const hostile = readCrash(
    report(
      'Automatic crash: TypeError\n../../secret.js:1:1\na/b.js:1:1\n$(id).js:1:1\nok.js:1:2\nCaused by Error\nother.js:1:1'
    )
  );
  expect(hostile?.frames).toEqual([{ file: 'ok.js', line: 1, column: 2 }]);
});

test('a position is found in the source, across lines and files', () => {
  // Line 1: a.ts:1 from column 0. Line 2: b.ts:3 from column 0, a.ts:2 from 10.
  const map = { sources: ['a.ts', 'b.ts'], mappings: 'AAAA;ACEA,UDDA' };
  const at = (line: number, column: number) =>
    sourceOf(map, { file: 'x.js', line, column });
  expect(at(1, 1)).toEqual({ path: 'a.ts', line: 1 });
  expect(at(2, 10)).toEqual({ path: 'b.ts', line: 3 });
  expect(at(2, 11)).toEqual({ path: 'a.ts', line: 2 });
  expect(at(9, 1)).toBeUndefined();
  expect(() =>
    sourceOf({ sources: [], mappings: '!' }, { file: 'x', line: 1, column: 1 })
  ).toThrow('Malformed source map');
});

test('only our own source files are named', () => {
  expect(firstParty('product/spaces/spaces-client/src/a.tsx')).toBe(true);
  expect(firstParty('node_modules/solid-js/dist/solid.js')).toBe(false);
  expect(firstParty('product/../../etc/a.ts')).toBe(false);
  expect(firstParty('product/a.ts?ref=other')).toBe(false);
});

test('a crash keeps its signature when its lines move', () => {
  const moved = PLACES.map(({ line, code }) => place(line + 20, code));
  expect(signed(moved)).toBe(signed());
  expect(signed(PLACES, { ...crash, error: 'RangeError' })).not.toBe(signed());
  expect(signed([place(39, 'other();')])).not.toBe(signed());
  expect(signatureOf(crash, [])).toBeUndefined();
});

test('the report says where it broke and keeps what was there', () => {
  const signature = signed();
  const readable = readableReport(BODY, {
    crash,
    places: PLACES,
    signature,
    repository: 'o/r',
    suspects: [{ sha: 'b357274ae1d3', title: 'jump <!-- to @someone' }],
  });
  expect(readable?.title).toBe(
    'Feedback: Automatic crash: TypeError in space-open-tab-strip.tsx:39'
  );
  const body = readable?.body ?? '';
  expect(body.split('\n')[0]).toBe(BODY.split('\n')[0] ?? '');
  expect(body).toContain(BODY.slice(BODY.indexOf('\n')));
  expect(body).toContain(`/blob/${VERSION}/${PLACES[0]?.path ?? ''}#L39`);
  expect(body).toContain('`const customTitle = title().trim();`');
  expect(body).not.toContain('@someone');
  expect(signatureIn(body)).toBe(signature);
  expect(readCrash(body)).toEqual(readCrash(BODY));
  // A second run adds nothing.
  expect(
    readableReport(body, {
      crash,
      places: PLACES,
      signature,
      repository: 'o/r',
      suspects: [],
    })
  ).toBeUndefined();
});

test('a repeat joins the open issue or the one already fixed', () => {
  const signature = signed();
  const known = (number: number, more: Partial<KnownCrash> = {}) => ({
    number,
    state: 'open',
    closed_at: null,
    body: `<!-- crash-signature ${signature} -->`,
    ...more,
  });
  const fixed = (closed_at: string, state_reason = 'completed') =>
    known(5, { state: 'closed', closed_at, state_reason });
  const builtAt = Date.parse('2027-01-02T08:00:00Z');
  const match = (...issues: KnownCrash[]) =>
    sameCrash(issues, { number: 10, signature, builtAt })?.number;
  expect(match(known(9), known(7), known(10))).toBe(7);
  expect(match(known(11))).toBeUndefined();
  expect(match(known(7, { body: null }))).toBeUndefined();
  expect(match(fixed('2027-01-02T09:00:00Z'))).toBe(5);
  // The fix was in the version that crashed, so this is news.
  expect(match(fixed('2027-01-02T07:00:00Z'))).toBeUndefined();
  expect(match(fixed('2027-01-02T09:00:00Z', 'not_planned'))).toBeUndefined();
});
