import { t } from '@lingui/core/macro';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import styles from './word-tile-workbench.module.css';

export type TileBagLetter = {
  readonly symbol: string;
  readonly points: number;
  readonly remaining: number;
  readonly total: number;
  readonly kind: 'vowel' | 'consonant' | 'blank';
};

export type TileBagWord = {
  readonly word: string;
  readonly start: string;
  readonly direction: 'across' | 'down';
};

export type WordTileBagContentProps = {
  readonly testId: string;
  readonly bagCount: number;
  readonly opponentRackCount: number;
  readonly vowels: number;
  readonly consonants: number;
  readonly blanks: number;
  readonly letters: readonly TileBagLetter[];
  readonly words: readonly TileBagWord[];
  readonly viewerSeated: boolean;
};

function StatPill(props: {
  readonly label: string;
  readonly value: number;
  readonly testId: string;
  readonly tone?: 'vowel' | 'consonant' | 'blank' | undefined;
}): JSX.Element {
  return (
    <div
      class={styles['bag-stat']}
      data-tone={props.tone}
      data-testid={props.testId}
    >
      <span class={styles['bag-stat-value']}>{props.value}</span>
      <span class={styles['bag-stat-label']}>{props.label}</span>
    </div>
  );
}

function BagStats(props: WordTileBagContentProps): JSX.Element {
  return (
    <div
      class={styles['bag-stats']}
      role="group"
      aria-label={t`Unseen tile breakdown`}
    >
      <StatPill
        label={t`In bag`}
        value={props.bagCount}
        testId={`${props.testId}-bag-in-bag`}
      />
      <StatPill
        label={props.viewerSeated ? t`Opponent racks` : t`On racks`}
        value={props.opponentRackCount}
        testId={`${props.testId}-bag-on-racks`}
      />
      <StatPill
        label={t`Vowels`}
        value={props.vowels}
        tone="vowel"
        testId={`${props.testId}-bag-vowels`}
      />
      <StatPill
        label={t`Consonants`}
        value={props.consonants}
        tone="consonant"
        testId={`${props.testId}-bag-consonants`}
      />
      <StatPill
        label={t`Blanks`}
        value={props.blanks}
        tone="blank"
        testId={`${props.testId}-bag-blanks`}
      />
    </div>
  );
}

function BagLetterGrid(props: {
  readonly testId: string;
  readonly letters: readonly TileBagLetter[];
}): JSX.Element {
  return (
    <div
      class={styles['bag-grid']}
      role="list"
      aria-label={t`Remaining unseen letters`}
    >
      <For each={props.letters}>
        {(entry) => (
          <div
            role="listitem"
            class={styles['bag-tile']}
            data-depleted={entry.remaining === 0 ? 'true' : 'false'}
            data-kind={entry.kind}
            data-testid={`${props.testId}-bag-letter-${entry.symbol === '?' ? 'blank' : entry.symbol}`}
            aria-label={
              entry.symbol === '?'
                ? t`Blank, ${entry.remaining} of ${entry.total} unseen`
                : t`${entry.symbol}, ${entry.points} points, ${entry.remaining} of ${entry.total} unseen`
            }
          >
            <span class={styles['bag-tile-face']} aria-hidden="true">
              <span class={styles['bag-tile-letter']}>
                {entry.symbol === '?' ? '★' : entry.symbol}
              </span>
              <span class={styles['bag-tile-points']}>{entry.points}</span>
            </span>
            <span class={styles['bag-tile-count']} aria-hidden="true">
              ×{entry.remaining}
            </span>
          </div>
        )}
      </For>
    </div>
  );
}

function BagWordsSection(props: {
  readonly testId: string;
  readonly words: readonly TileBagWord[];
}): JSX.Element {
  return (
    <div
      class={styles['bag-words']}
      data-testid={`${props.testId}-board-words`}
    >
      <div class={styles['bag-section-title']}>
        {t`Words on board (${props.words.length})`}
      </div>
      <Show
        when={props.words.length > 0}
        fallback={<p class={styles['bag-empty']}>{t`No words played yet.`}</p>}
      >
        <div class={styles['bag-word-list']} role="list">
          <For each={props.words}>
            {(entry) => (
              <div role="listitem" class={styles['bag-word-chip']}>
                <span class={styles['bag-word-text']}>{entry.word}</span>
                <span class={styles['bag-word-meta']}>
                  {entry.start} {entry.direction === 'across' ? '→' : '↓'}
                </span>
              </div>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

export function WordTileBagContent(
  props: WordTileBagContentProps
): JSX.Element {
  return (
    <div
      class={styles['bag-panel']}
      data-testid={`${props.testId}-tile-bag-panel`}
      {...dataAttrs({ component: 'WordTileBagContent' })}
    >
      <BagStats {...props} />
      <BagLetterGrid testId={props.testId} letters={props.letters} />
      <BagWordsSection testId={props.testId} words={props.words} />
    </div>
  );
}
