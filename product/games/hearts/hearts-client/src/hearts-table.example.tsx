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
