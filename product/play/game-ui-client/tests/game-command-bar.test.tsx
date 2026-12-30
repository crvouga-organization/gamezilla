import { afterEach, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { Button } from '@platform/ui-client/button';
import { CheckIcon, RotateCcwIcon } from '@platform/ui-client/icons';
import { MenuRow } from '@platform/ui-client/menu-row';
import { MenuSection } from '@platform/ui-client/menu-section';
import { ThemeProvider } from '@platform/ui-client/theme-context';
import {
  CommandSpace,
  CommandStageHeight,
  GameActionBar,
  GameCommandBar,
  type SessionFacts,
} from '@product/game-ui-client/game-action-bar';
import { SessionDecisions } from '@product/game-ui-client/game-command';
import { GameActions } from '@product/game-ui-client/game-section';
import { cleanup, render, screen } from '@solidjs/testing-library';
import { Show } from 'solid-js';

afterEach(cleanup);

const COMMAND_BAR_CSS = readFileSync(
  join(import.meta.dir, '../src/game-session-layout/command-bar.module.css'),
  'utf8'
);

const WIDE_SESSION_FACTS: SessionFacts = {
  canFlip: false,
  observing: false,
  accompanied: true,
  record: 'played',
  history: true,
  otherGame: false,
  stopped: false,
  play: {
    sessionActions: [],
    canResign: true,
    canOfferDraw: false,
    canAnswerDraw: false,
    canClaimWin: false,
    heldResign: false,
    heldOfferDraw: false,
    offerAgainLater: false,
    canCancel: false,
  },
};

function commandBarFullWidthSelectors(): string[] {
  const match =
    /(\[data-command-part="row"\]\s+\[data-component="GameActionBar"\][^\{]*)\{\s*grid-column:\s*1\s*\/\s*-1;\s*\}/.exec(
      COMMAND_BAR_CSS
    );
  if (!match?.[1]) {
    throw new Error(
      'Expected full-width GameActionBar rule in command-bar CSS'
    );
  }
  return match[1]
    .split(',')
    .map((selector) =>
      selector.trim().replace(/:global\(([^)]+(?:\([^)]*\)[^)]*)*)\)/g, '$1')
    );
}

test('renders nothing when primary, row, and footer are absent', () => {
  const { container } = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameCommandBar />
    </ThemeProvider>
  ));
  expect(
    container.querySelector('[data-component="GameCommandBar"]')
  ).toBeNull();
});

test('places promoted primary action above secondary row and footer', () => {
  const { container } = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameCommandBar
        aria-label="Game controls"
        primary={
          <Button
            title="Next puzzle"
            icon={CheckIcon}
            variant="solid"
            intent="primary"
          />
        }
        footer={<span data-testid="command-footer">Shortcut: Space</span>}
      >
        <Button title="Restart" icon={RotateCcwIcon} variant="outline" />
      </GameCommandBar>
    </ThemeProvider>
  ));
  const bar = container.querySelector('[data-component="GameCommandBar"]');
  if (bar === null) throw new Error('Expected GameCommandBar');
  const parts = Array.from(bar.children).map((node) =>
    node.getAttribute('data-command-part')
  );
  expect(parts).toEqual(['primary', 'row', 'footer']);
  expect(screen.getByRole('button', { name: 'Next puzzle' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Restart' })).toBeTruthy();
  expect(screen.getByTestId('command-footer')).toBeTruthy();
});

test('supports dialog layout mode', () => {
  const { container } = render(() => (
    <ThemeProvider fixedLayout={{ width: 390, height: 844 }}>
      <GameCommandBar
        layout="dialog"
        primary={<Button title="Play again" variant="solid" intent="primary" />}
      />
    </ThemeProvider>
  ));
  const bar = container.querySelector('[data-component="GameCommandBar"]');
  expect(bar?.getAttribute('data-layout')).toBe('dialog');
});

function renderWideCommandBar(
  items: Parameters<typeof GameActionBar>[0]['items'],
  withInlineCommands: boolean,
  stageHeight = 851
) {
  return renderWithI18n(() => (
    <ThemeProvider fixedLayout={{ width: 1440, height: 900 }}>
      <CommandSpace value={() => 1440}>
        <CommandStageHeight value={() => stageHeight}>
          <GameCommandBar>
            <GameActions>
              <GameActionBar
                aria-label="Game actions"
                width="content"
                items={items}
              >
                <Show when={withInlineCommands}>
                  <SessionDecisions
                    facts={WIDE_SESSION_FACTS}
                    review={() => undefined}
                    history={() => undefined}
                    confirm={() => undefined}
                    all={() => (
                      <MenuSection>
                        <MenuRow
                          title="Review moves"
                          onClick={() => undefined}
                        />
                        <MenuRow title="Resign" onClick={() => undefined} />
                      </MenuSection>
                    )}
                  />
                </Show>
              </GameActionBar>
            </GameActions>
          </GameCommandBar>
        </CommandStageHeight>
      </CommandSpace>
    </ThemeProvider>
  ));
}

test('wide sidebar inline commands span full grid width even without dev-only StackVertical data-component', () => {
  renderWideCommandBar(
    [
      {
        id: 'hint',
        label: 'Hint',
        testId: 'play-bots-hint',
        onPress: () => undefined,
      },
      {
        id: 'flip',
        label: 'Flip board',
        testId: 'space-flip-board',
        onPress: () => undefined,
      },
    ],
    true
  );

  const inline = screen.getByTestId('game-session-commands-inline');
  inline.removeAttribute('data-component');
  expect(inline.hasAttribute('data-component')).toBe(false);

  const nonHasSelectors = commandBarFullWidthSelectors().filter(
    (selector) => !selector.includes(':has(')
  );
  expect(nonHasSelectors.some((selector) => inline.matches(selector))).toBe(
    true
  );
  expect(
    nonHasSelectors.some((selector) =>
      screen.getByTestId('play-bots-hint').matches(selector)
    )
  ).toBe(false);
  expect(
    nonHasSelectors.some((selector) =>
      screen.getByTestId('space-flip-board').matches(selector)
    )
  ).toBe(false);
});

test('a low stage keeps its commands in one row however wide it is', () => {
  renderWideCommandBar([], true, 332);
  expect(screen.queryByTestId('game-session-commands-inline')).toBeNull();
  expect(screen.getByTestId('game-session-review-moves')).toBeDefined();
});

test('wide side rail spans lone odd GameActionBar buttons without affecting paired buttons or move steps', () => {
  renderWideCommandBar(
    [
      {
        id: 'reopen',
        label: 'Reopen game',
        testId: 'play-bots-reopen',
        onPress: () => undefined,
      },
    ],
    false
  );

  const reopen = screen.getByTestId('play-bots-reopen');
  const nonHasSelectors = commandBarFullWidthSelectors().filter(
    (selector) => !selector.includes(':has(')
  );
  expect(nonHasSelectors.some((selector) => reopen.matches(selector))).toBe(
    true
  );
  expect(COMMAND_BAR_CSS).toMatch(
    /\[data-component="GameActionBar"\]:not\(\[data-move-steps\]\)\s*>\s*:global\(\.btn\):nth-child\(odd\):has\(\+\s*:global\(div\.box:not\(\.flex-row\)\)\)/
  );
});
