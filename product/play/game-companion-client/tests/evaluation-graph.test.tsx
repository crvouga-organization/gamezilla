import { expect, mock, test } from 'bun:test';
import { join } from 'node:path';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { fireEvent } from '@solidjs/testing-library';
import { createSignal, flush, untrack } from 'solid-js';
import { EvaluationGraph } from '../src/evaluation-graph/index';
import { EXAMPLE_VERDICTS } from '../storybook/fixtures/review-example-data';

test('the plot has its own full-width track below the text label', async () => {
  const css = await Bun.file(
    join(import.meta.dir, '../src/evaluation-graph/evaluation-graph.module.css')
  ).text();
  const graph = css.split('.graph {')[1]?.split('}')[0];
  expect(graph).toContain('display: block;');
  expect(graph).toContain('inline-size: 100%;');
  expect(graph).toContain('margin-block-start:');
});

test('the range seeks through starting, reviewed and pending positions', () => {
  const [ply, seek] = createSignal(0);
  const view = renderWithI18n(() => (
    <EvaluationGraph
      verdicts={EXAMPLE_VERDICTS.slice(0, 8)}
      total={10}
      ply={ply()}
      onSeek={seek}
    />
  ));
  const slider = view.getByRole('slider', { name: 'Move through the game' });
  expect(slider).toHaveAttribute('type', 'range');
  expect(slider).toHaveAttribute('min', '0');
  expect(slider).toHaveAttribute('max', '10');
  expect(slider).toHaveAttribute('step', '1');
  expect(slider).toHaveAttribute('aria-valuetext', 'Starting position');
  expect(view.container.querySelector('rect')).toHaveAttribute('width', '80');

  for (const [move, text] of [
    [8, 'Move 8 of 10, g6, Blunder'],
    [10, 'Move 10 of 10, review pending'],
    [1, 'Move 1 of 10, e4, Book'],
    [0, 'Starting position'],
  ] as const) {
    fireEvent.input(slider, { target: { value: String(move) } });
    expect(untrack(ply)).toBe(move);
    expect(slider).toHaveAttribute('aria-valuetext', text);
  }
});

test('a pending move gets its own verdict when review catches up without seeking', () => {
  const [verdicts, update] = createSignal<typeof EXAMPLE_VERDICTS>([]);
  const onSeek = mock();
  const view = renderWithI18n(() => (
    <EvaluationGraph
      size="sm"
      verdicts={verdicts()}
      total={9}
      ply={9}
      onSeek={onSeek}
    />
  ));
  const slider = view.getByRole('slider');
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    'Move 9 of 9, review pending'
  );
  expect(view.container.querySelector('rect')).toHaveAttribute('width', '0');

  update(EXAMPLE_VERDICTS.slice(8, 9));
  flush();
  expect(slider).toHaveAttribute(
    'aria-valuetext',
    'Move 9 of 9, Nxe5, Brilliant'
  );
  expect(view.container.querySelector('rect')).toHaveAttribute('width', '100');
  expect(onSeek).not.toHaveBeenCalled();
});
