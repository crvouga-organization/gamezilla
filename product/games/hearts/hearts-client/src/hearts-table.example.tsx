import type { GameBoardProps } from '@platform/turn-game-shared/game-presentation';
import { GAME_SIDES } from '@platform/turn-game-shared/game-rules';
import { Region } from '@platform/ui-semantic-client/semantic-section';
import {
  GameFrameOptions,
  type GameTableStory,
  renderGameTable,
} from '@product/game-session-client/game-frame-table.example';
import { GameOptionsExample } from '@product/game-session-client/game-options.example';
import { cardLabel } from '@product/hearts-shared/card-values';
import {
  decodeHearts,
  encodeHearts,
  initialHearts,
} from '@product/hearts-shared/hearts-position';
import { heartsRules } from '@product/hearts-shared/hearts-rules';
import { DEFAULT_HEARTS_RULES } from '@product/hearts-shared/hearts-variants';
import type { JSX } from '@solidjs/web';
import { merge } from 'solid-js';
import { expect, userEvent, within } from 'storybook/test';
import { heartsFrame } from './hearts-frame';
import { heartsPresentation } from './hearts-presentation';

export function heartsMoves(position: string): readonly string[] {
  return decodeHearts(position)?.plays.map(cardLabel) ?? [];
}

export function heartsTableStory(
  table: GameTableStory,
  position: () => string
): GameTableStory {
  return merge({ seatedMoves: false }, table, {
    get moves() {
      return table.moves ?? heartsMoves(position());
    },
  });
}

export function renderHeartsTable(
  args: GameBoardProps,
  context: Parameters<typeof renderGameTable>[3]
): JSX.Element {
  const shown = heartsTableStory(
    context.parameters.table ?? {},
    () => args.position
  );
  return renderGameTable(
    { gameId: 'hearts', presentation: heartsPresentation },
    GAME_SIDES,
    args,
    {
      ...context,
      parameters: {
        ...context.parameters,
        table: shown,
      },
    }
  );
}

function hostRules() {
  return (
    <GameOptionsExample options={heartsFrame.options} rules={heartsRules} />
  );
}

function guestRules() {
  const position = encodeHearts(
    initialHearts({
      ...DEFAULT_HEARTS_RULES,
      format: 'single',
      jackOfDiamonds: true,
      moon: 'choice',
      passCount: 2,
    })
  );
  return (
    <Region purpose="preparation">
      <GameFrameOptions
        options={heartsFrame.options}
        position={position}
        editable={false}
        apply={() =>
          Promise.reject(new Error('Guests cannot change table rules'))
        }
      />
    </Region>
  );
}

type RuleContext = { readonly canvasElement: HTMLElement };

export const tableRules = {
  host: hostRules,
  guest: guestRules,
  restoreClassic: async ({ canvasElement }: RuleContext) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByRole('button', {
      name: /Customize rules/,
    });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(
      canvas.getByRole('radio', { name: 'Classic · 100' })
    ).toBeChecked();
    await expect(canvas.queryByRole('spinbutton')).toBeNull();
    toggle.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(
      await canvas.findByRole('radio', { name: 'Omnibus · −10' })
    );
    await userEvent.click(toggle);
    await expect(
      canvas.getByTestId('game-session-rule-changes')
    ).toHaveTextContent('Jack of diamonds −10');
    await userEvent.click(
      canvas.getByRole('button', { name: 'Restore preset' })
    );
    await expect(canvas.queryByTestId('game-session-rule-changes')).toBeNull();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  },

  customizeQuick: async ({ canvasElement }: RuleContext) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      await canvas.findByRole('radio', { name: 'Quick · 50' })
    );
    await userEvent.click(
      canvas.getByRole('button', { name: /Customize rules/ })
    );
    await userEvent.click(
      await canvas.findByTestId('game-session-option-target-increase')
    );
    await userEvent.click(canvas.getByRole('radio', { name: 'No passing' }));
    const changes = canvas.getByTestId('game-session-rule-changes');
    await expect(changes).toHaveTextContent('Play to 51');
    await expect(changes).toHaveTextContent('No passing');
    await expect(canvas.queryByText('Cards per pass')).toBeNull();
    await expect(
      canvas.getByRole('heading', { name: 'Scoring' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('heading', { name: 'Passing and play' })
    ).toBeVisible();
  },

  inspectGuestRules: async ({ canvasElement }: RuleContext) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByRole('button', { name: /View rules/ });
    await expect(
      canvas.getByTestId('game-session-rule-changes')
    ).toHaveTextContent('Pass 2 cards');
    await userEvent.click(toggle);
    await expect(await canvas.findByText('Shooter’s choice')).toBeVisible();
    await expect(canvas.queryByText('Target score')).toBeNull();
    await expect(canvas.queryByRole('radio')).toBeNull();
    await expect(canvas.queryByRole('spinbutton')).toBeNull();
    await expect(
      canvas.queryByRole('button', { name: 'Restore preset' })
    ).toBeNull();
    await userEvent.click(toggle);
  },
};

function uncovered(element: Element) {
  const { top, bottom, left, width, height } = element.getBoundingClientRect();
  const doc = element.ownerDocument;
  return (
    width > 0 &&
    height > 0 &&
    Math.round(left) >= 0 &&
    Math.round(left + width) <= doc.documentElement.clientWidth &&
    [top + 2, bottom - 2].every((y) =>
      element.contains(doc.elementFromPoint(left + width / 2, y))
    )
  );
}

async function measureHeartsLayout(board: HTMLElement, elements: Element[]) {
  const view = board.ownerDocument.defaultView;
  if (!view) throw new Error('Missing Hearts viewport');
  await board.ownerDocument.fonts.ready;
  const frame = () =>
    new Promise<void>((resolve) => {
      view.requestAnimationFrame(() => resolve());
    });
  const layout = () =>
    [board, ...elements].flatMap((element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return [x, y, width, height];
    });
  let before = layout();
  let still = 0;
  for (let pass = 0; pass < 30 && still < 2; pass += 1) {
    await frame();
    const next = layout();
    still = next.every((value, i) => value === before[i]) ? still + 1 : 0;
    before = next;
  }
  await expect(still).toBe(2);
  return async () => {
    await frame();
    await frame();
    await expect(layout()).toEqual(before);
  };
}

async function checkGuideNotes(
  notes: HTMLElement,
  resign: HTMLElement,
  phase: 'trick' | 'passing'
) {
  await expect(notes).toHaveAttribute('tabindex', '0');
  const first = notes.querySelector('p');
  if (!first) throw new Error('Missing Hearts guide explanation');
  if (phase === 'trick') {
    await expect(first).toHaveTextContent('Jack of diamonds is winning');
    await expect(first).toHaveTextContent('-9 points so far');
  }
  const rail = resign.closest('[data-game-slot="controls"]');
  if (!rail) throw new Error('Missing Hearts action rail');
  const edge = rail.getBoundingClientRect();
  const text = first.getBoundingClientRect();
  const region = notes.getBoundingClientRect();
  if (region.left < edge.right && region.right > edge.left) {
    await expect(region.bottom).toBeLessThanOrEqual(edge.top);
  }
  await expect(text.top).toBeGreaterThanOrEqual(region.top);
  await expect(text.bottom).toBeLessThanOrEqual(region.bottom);
  await expect(uncovered(notes)).toBe(true);
  await expect(uncovered(first)).toBe(true);
  const last = notes.querySelector('p:last-child');
  if (last && last !== first) {
    notes.scrollTop = notes.scrollHeight;
    await expect(uncovered(last)).toBe(true);
    notes.scrollTop = 0;
  }
}

export async function playHeartsGuide(
  canvasElement: HTMLElement,
  phase: 'trick' | 'passing'
) {
  const canvas = within(canvasElement);
  const summary = (await canvas.findByText('Table guide')).closest('summary');
  if (!summary) throw new Error('Missing Table guide disclosure');
  const board = canvas.getByTestId('game-session-board');
  const hand = within(board).getByRole('toolbar');
  const cards = hand.querySelectorAll('button[data-card]');
  await expect(cards).toHaveLength(phase === 'passing' ? 13 : 12);
  const action =
    phase === 'passing'
      ? canvas.getByTestId('game-session-board-pass')
      : board.querySelector('[data-trick-pile]');
  if (!action) throw new Error('Missing Hearts table action');
  const resign = canvas.getByRole('button', { name: 'Resign' });
  const controls = [...within(board).getAllByRole('button'), resign];
  await expect(controls).toContain(action);
  const checkLayout = await measureHeartsLayout(board, [hand, ...controls]);
  await expect(uncovered(summary)).toBe(true);
  await userEvent.click(summary);
  await checkLayout();
  const notes = canvas.getByRole('region', { name: 'Table guide' });
  await checkGuideNotes(notes, resign, phase);
  await expect(uncovered(summary)).toBe(true);
  const obscured = controls
    .filter((button) => !uncovered(button))
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);
  await expect(obscured).toEqual([]);
  await checkLayout();
  if (phase === 'passing') {
    await userEvent.click(summary);
    await checkLayout();
    await expect(notes).not.toBeVisible();
  }
}
