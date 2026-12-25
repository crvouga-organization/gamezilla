import { afterEach, expect, test } from 'bun:test';
import { auditTree, formatFailure } from '@platform/a11y-shared/audit';
import { Activate } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import {
  Status,
  Supplement,
} from '@platform/ui-semantic-client/semantic-status';
import { PuzzleRating } from '@product/game-puzzle-client/puzzle-rating';
import { cleanup, render } from '@solidjs/testing-library';

afterEach(cleanup);

test("a hidden puzzle rating inside a button says nothing the button's name leaves out", () => {
  // regression: puzzle-feed-label-not-in-name
  const { container } = render(() => (
    <Activate intent="open-edition" run={() => {}}>
      <Supplement purpose="description">
        Puzzle feed. Automatic target 1500.
      </Supplement>
      <Narrative purpose="identifier">pool01</Narrative>
      <PuzzleRating rating={null} />
      <Status meaning="neutral" label="Auto · 1500" />
    </Activate>
  ));
  expect(container.textContent ?? '').not.toMatch(/\b0\b/);
  expect(auditTree(container).map(formatFailure)).toEqual([]);
});

test('a hidden puzzle rating keeps its prefix out of the visible label', () => {
  // regression: puzzle-feed-hidden-rating-prefix-in-label
  const { container } = render(() => (
    <Activate intent="open-edition" run={() => {}}>
      <Supplement purpose="description">
        Puzzle feed. Automatic target 1500.
      </Supplement>
      <Narrative purpose="instruction">Puzzle</Narrative>
      <PuzzleRating rating={null} prefix="Puzzle rating" />
      <Narrative purpose="annotation">Auto target 1500</Narrative>
    </Activate>
  ));
  expect(container.textContent ?? '').not.toContain('Puzzle rating');
  expect(auditTree(container).map(formatFailure)).toEqual([]);
});
