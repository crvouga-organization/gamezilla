import { expect, test } from 'bun:test';
import { markExecuted } from '../src/executed-ranges';
import { renderSites } from '../src/render-sites';
import { stateCoverage } from '../src/state-coverage';

const path = 'product/play/demo-client/src/screen.tsx';
const source = `import { Empty } from '@platform/ui-semantic-client/semantic-state';
import { helper } from './helper';
export function Screen() {
  return helper() ? <Empty scope="page" /> : <Local />;
}
`;
const code = 'function Screen(){return helper()?a(Empty):b(Local)}';

const map = { mappings: 'kCAGoB', sources: ['../src/screen.tsx'] };

function coverage(ran: boolean, exclusions = {}) {
  const marks = new Uint8Array(code.length);
  if (ran)
    markExecuted(marks, [
      {
        ranges: [{ startOffset: 0, endOffset: code.length, count: 1 }],
      },
    ]);
  return stateCoverage({
    root: '/repo',
    sites: renderSites(path, source),
    chunks: [
      {
        path: '/repo/product/play/demo-client/build/chunk.js',
        code,
        map,
        marks,
      },
    ],
    exclusions,
  });
}

test('only design-system elements are places that draw UI', () => {
  expect(renderSites(path, source)).toEqual([
    { path, line: 4, column: 21, component: 'Empty', owner: 'Screen' },
  ]);
});

test('a place counts once a story ran it, and names itself until then', () => {
  expect(coverage(true)).toMatchObject({ sites: 1, drawn: 1, missing: [] });
  expect(coverage(false)).toMatchObject({
    drawn: 0,
    missing: [{ path, component: 'Empty', owner: 'Screen', loaded: true }],
  });
});

test('an exclusion covers a missing place and is stale once it is drawn', () => {
  const exclusions = { [path]: 'draws nothing a person sees' };
  expect(coverage(false, exclusions)).toMatchObject({
    missing: [],
    excluded: [{ component: 'Empty' }],
    staleExclusions: [],
  });
  expect(coverage(true, exclusions).staleExclusions).toEqual([path]);
});

test('an exclusion can name one component and leave the rest of its file counted', () => {
  const reason = 'no screen turns it on';
  expect(coverage(false, { [`${path}#Screen`]: reason })).toMatchObject({
    missing: [],
    excluded: [{ owner: 'Screen' }],
    staleExclusions: [],
  });
  expect(coverage(false, { [`${path}#Other`]: reason })).toMatchObject({
    missing: [{ owner: 'Screen' }],
    excluded: [],
    staleExclusions: [`${path}#Other`],
  });
});

const translated = `import { Hint } from '@platform/ui-semantic-client/semantic-state';
export function Screen() {
  return ready() ? <Trans>Go <b><Hint>now</Hint></b></Trans> : <p>{() => <Hint />}</p>;
}
`;

test('an element inside translated text is drawn when that text is', () => {
  const [inText, onItsOwn] = renderSites(path, translated);
  expect(inText).toMatchObject({
    column: 33,
    translation: { line: 3, column: 20 },
  });
  expect(onItsOwn).not.toHaveProperty('translation');
  const marks = new Uint8Array(code.length).fill(1);
  const chunk = {
    path: '/repo/product/play/demo-client/build/chunk.js',
    code,
    map: { mappings: 'kCAEmB', sources: map.sources },
    marks,
  };
  expect(
    stateCoverage({
      root: '/repo',
      sites: renderSites(path, translated),
      chunks: [chunk],
      exclusions: {},
    })
  ).toMatchObject({ sites: 2, drawn: 1, missing: [{ column: 74 }] });
});
