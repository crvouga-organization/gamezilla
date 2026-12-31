import { expect, test } from 'bun:test';
import { reviewWorkflow } from './p10-config-policy';

const PR_SETTINGS = {
  on: 'pull_request',
  permissions: { contents: 'read' },
};

test('reviewWorkflow detects all github token expression forms', () => {
  const tokenExpressions = [
    '${{ github.token }}',
    '${{ GITHUB . TOKEN }}',
    "${{ github['token'] }}",
    '${{ toJSON(github) }}',
    '${{ github }}',
    '${{ foo ${{ github.token }}',
    '${{{{github.token}}',
  ];

  for (const expr of tokenExpressions) {
    expect(
      reviewWorkflow('.github/workflows/review.yml', PR_SETTINGS, {
        check: { steps: [{ run: `echo "${expr}"` }] },
      })?.problems,
      expr
    ).toEqual([
      '.github/workflows/review.yml unsafe review permissions or token access: check',
    ]);
    expect(
      reviewWorkflow(
        '.github/workflows/deploy-mobile.yml',
        {},
        { check: { expr } }
      )?.problems,
      expr
    ).toEqual(['Unexpected mobile token']);
  }
});

test('reviewWorkflow ignores safe expressions and closed braces before github', () => {
  const safeExpressions = [
    '${{ github.actor }}',
    '${{ github.tokens }}',
    '${{ mygithub.token }}',
    '${{ github } }',
    '${{ foo } github.token }}',
    '${{ foo }} github.token',
    'github.token ${{ foo }}',
  ];

  for (const expr of safeExpressions) {
    expect(
      reviewWorkflow('.github/workflows/review.yml', PR_SETTINGS, {
        check: { steps: [{ run: `echo "${expr}"` }] },
      })?.problems,
      expr
    ).toEqual([]);
    expect(
      reviewWorkflow(
        '.github/workflows/deploy-mobile.yml',
        {},
        { check: { expr } }
      )?.problems,
      expr
    ).toEqual([]);
  }

  expect(
    reviewWorkflow(
      '.github/workflows/verify-ui-quality.yml',
      { on: 'pull_request', permissions: { contents: 'read' } },
      {
        budget: {
          steps: [
            {
              id: 'budget',
              run: 'echo ok',
              env: { GH_TOKEN: '${{ github.token }}' },
            },
          ],
        },
      }
    )?.problems
  ).toEqual([]);
});

test('reviewWorkflow scans repeated ${{ prefixes in linear time', () => {
  const repeatedPrefix = '${{{{'.repeat(50_000);

  expect(
    reviewWorkflow('.github/workflows/review.yml', PR_SETTINGS, {
      check: { steps: [{ run: repeatedPrefix }] },
    })?.problems
  ).toEqual([]);

  expect(
    reviewWorkflow('.github/workflows/review.yml', PR_SETTINGS, {
      check: { steps: [{ run: `${repeatedPrefix}github.token }}` }] },
    })?.problems
  ).toEqual([
    '.github/workflows/review.yml unsafe review permissions or token access: check',
  ]);

  expect(
    reviewWorkflow(
      '.github/workflows/deploy-mobile.yml',
      {},
      { check: { run: repeatedPrefix } }
    )?.problems
  ).toEqual([]);

  expect(
    reviewWorkflow(
      '.github/workflows/deploy-mobile.yml',
      {},
      { check: { run: `${repeatedPrefix}github }}` } }
    )?.problems
  ).toEqual(['Unexpected mobile token']);
});
