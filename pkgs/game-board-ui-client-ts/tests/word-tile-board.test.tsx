import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n as render } from '@pkgs/bun-test-solid-client-ts/render';
import {
  type UiCue,
  UiCueProvider,
} from '@pkgs/ui-root-client-ts/theme-context';
import { cleanup, fireEvent } from '@solidjs/testing-library';
import { createRackFace } from '../src/tile-rack/word-drag-face';
import { WordTileBoard, type WordTileBoardCell } from '../src/word-tile-board';

afterEach(cleanup);

test('board drag face preserves letter, point subscript, and blank mark', () => {
  const rack = document.createElement('div');
  const tile = document.createElement('button');
  tile.dataset['cell'] = 'h8';
  tile.dataset['letter'] = 'Z';
  tile.dataset['points'] = '10';
  tile.dataset['blank'] = 'true';
  document.body.append(rack, tile);
  const face = createRackFace(document, rack, tile);
  face.follow({ x: 10, y: 10 });
  const floating = rack.querySelector('span[aria-hidden="true"]');
  expect(floating?.textContent).toContain('Z');
  expect(floating?.textContent).toContain('10');
  expect(floating?.querySelector('[data-blank="true"]')).not.toBeNull();
  face.remove();
  rack.remove();
  tile.remove();
});

test('placing a tile on an empty WordTileBoard cell does not emit ui.pick', () => {
  const uiCues: UiCue[] = [];
  const cells: WordTileBoardCell[] = Array.from({ length: 225 }, (_, i) => ({
    id: `c${i}`,
    letter: '',
    points: null,
    square: null,
    state: 'empty',
    label: `Cell ${i}`,
    enabled: true,
  }));
  const view = render(() => (
    <UiCueProvider value={(cue) => uiCues.push(cue)}>
      <WordTileBoard
        label="Word board"
        testId="wt-ui"
        columnLabels={Array.from({ length: 15 }, (_, i) => String(i + 1))}
        rowLabels={Array.from({ length: 15 }, (_, i) => String(i + 1))}
        cells={cells}
        squareText={() => ''}
        canActivate={() => true}
        onActivate={() => undefined}
      />
    </UiCueProvider>
  ));
  fireEvent.click(view.getByTestId('wt-ui-cell-c0'));
  expect(uiCues.filter((c) => c === 'pick')).toHaveLength(0);
});
