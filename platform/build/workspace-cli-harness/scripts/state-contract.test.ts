import { expect, test } from 'bun:test';
import { contractViolations } from './semantic-boundary';
import { stateContractViolations, stateFindings } from './state-contract';

const SCREEN = 'product/friends/friends-client/src/screen-view.tsx';

function rules(text: string, path = SCREEN): readonly string[] {
  return stateFindings({ path, text }).map((finding) => finding.rule);
}

test('a change says what is still true when it fails', () => {
  expect(rules('const a = <Change title="Leave?" />;')).toEqual(['change']);
  expect(rules('const a = <Change errorBody={copy()} />;')).toEqual([]);
});

test('only an explained reason carries words for the person', () => {
  expect(rules('throw new Error(t`Try again`);')).toEqual(['thrown-copy']);
  expect(rules('throw new Error(ok ? t`One` : t`Two`);')).toEqual([
    'thrown-copy',
  ]);
  expect(rules('const label = save.error()?.message ?? fallback;')).toEqual([
    'thrown-copy',
  ]);
  expect(rules('const shown = { reason: state.error.message };')).toEqual([
    'thrown-copy',
  ]);
  expect(rules('throw explained(t`The space is full`);')).toEqual([]);
  expect(rules("throw new Error('Missing row');")).toEqual([]);
  expect(rules('log.warn(error.message);')).toEqual([]);
});

test('a failed read uses the shared advice', () => {
  const byHand =
    'const a = <Failure title="x" body={t`Check your connection and try again.`} />;';
  expect(rules(byHand)).toEqual(['failed-read']);
  expect(rules('const a = <Failure read="absent" title="x" />;')).toEqual([]);
  expect(
    rules('const a = <Failure title="x" body={t`Update the app.`} />;')
  ).toEqual([]);
});

test('the empty state owns the wait before it', () => {
  const byHand = `function List() {
    return <Show when={ready()} fallback={<Loading scope="page" />}><Empty scope="page" /></Show>;
  }`;
  expect(rules(byHand)).toEqual(['empty-wait']);
  expect(
    rules(
      'function List() { return <Empty scope="page" read={{ pending: true }} />; }'
    )
  ).toEqual([]);
  expect(
    rules(
      'function List() { return <><Loading scope="operation" /><Empty scope="page" /></>; }'
    )
  ).toEqual([]);
});

test('private content uses the shared words', () => {
  expect(rules('const a = <Empty subject="locked" body={why()} />;')).toEqual([
    'private-copy',
  ]);
  expect(rules('const a = <Empty subject="private" title="x" />;')).toEqual([]);
  expect(
    rules('const a = <Empty subject={denial.subject} body={denial.body} />;')
  ).toEqual([]);
});

test('stories, tests and other packages are out of scope', () => {
  const text = 'const a = <Change title="Leave?" />;';
  expect(
    rules(text, 'product/friends/friends-client/src/a.stories.tsx')
  ).toEqual([]);
  expect(rules(text, 'platform/device/device-client/src/a.tsx')).toEqual([]);
});

test('an exception covers its own rule and fails once it is stale', () => {
  const sources = [
    { path: 'src/screen-view.tsx', text: 'const a = <Change title="x" />;' },
  ];
  const pkg = 'product/friends/friends-client';
  const allowed = { [SCREEN]: { change: 'why' } };
  expect(stateContractViolations(pkg, sources, {})).toHaveLength(1);
  expect(stateContractViolations(pkg, sources, allowed)).toEqual([]);
  expect(stateContractViolations(pkg, [], allowed)).toEqual([
    `${SCREEN} change: no longer needed in STATE_CONTRACT_EXCEPTIONS`,
  ]);
  expect(stateContractViolations('product/play/other', [], allowed)).toEqual(
    []
  );
});

test('the package lint reports it', () => {
  const file = {
    path: 'src/screen-view.tsx',
    text: 'const a = <Change title="x" />;',
  };
  expect(
    contractViolations('product/friends/friends-client', [file]).join()
  ).toContain('errorBody');
});
