import { createSteadyEffect } from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { observeElementResize } from '@platform/ui-client/observe-element-resize';
import { ScrollView } from '@platform/ui-client/scroll-view';
import { componentId } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { PointerHandlers } from '../board-fit/index';
import styles from './move-strip.module.css';

export type MoveStripProps = {
  /** The moves. Unset renders the empty row at its full height. */
  children?: JSX.Element | undefined;
  /** Controls before the moves (jump to start, step back). */
  leading?: JSX.Element | undefined;
  /** Controls after the moves (step forward, jump to end). */
  trailing?: JSX.Element | undefined;
  pointer?: PointerHandlers | undefined;
  /**
   * `fill` (default): the moves take the row between the controls, which
   * stay at its ends. `content`: the row is as wide as its moves, centred,
   * so a short line keeps its step controls right beside its moves instead
   * of across an empty gap; it still scrolls once the moves fill the row.
   */
  fit?: 'fill' | 'content' | undefined;
  /**
   * `scroll` (default): one row that scrolls sideways once the moves fill
   * it. `wrap`: the moves wrap onto further rows instead, every move whole
   * and in view, for a short line (a puzzle's) where no move may be cut at
   * the strip's edge; the row still keeps its height with no moves.
   */
  overflow?: 'scroll' | 'wrap' | undefined;
  /** Rendered as `data-testid`. */
  testId?: string | undefined;
};

function revealMove(strip: HTMLElement, move: Element | null) {
  if (!move) return;
  const frame = strip.getBoundingClientRect();
  const box = move.getBoundingClientRect();
  if (box.right > frame.right)
    strip.scrollLeft += Math.ceil(box.right - frame.right);
  else if (box.left < frame.left)
    strip.scrollLeft -= Math.ceil(frame.left - box.left);
}

function ScrollableMoves(props: MoveStripProps): JSX.Element {
  const [view, setView] = createSignal<HTMLDivElement>();
  createSteadyEffect(view, (strip) => {
    if (!strip) return undefined;
    const keyboardMove = () =>
      strip.querySelector('button[aria-pressed]:focus-visible');
    const revealFocus = () => revealMove(strip, keyboardMove());
    const reveal = () =>
      revealMove(
        strip,
        keyboardMove() ?? strip.querySelector('button[aria-pressed="true"]')
      );
    const restoreSelection = (event: FocusEvent) => {
      if (
        event.relatedTarget instanceof Node &&
        strip.contains(event.relatedTarget)
      )
        return;
      reveal();
    };
    strip.addEventListener('focusin', revealFocus);
    strip.addEventListener('focusout', restoreSelection);
    const changes = new MutationObserver(reveal);
    changes.observe(strip, {
      subtree: true,
      childList: true,
      attributeFilter: ['aria-pressed'],
    });
    const stopResize = observeElementResize(strip, reveal);
    reveal();
    return () => {
      changes.disconnect();
      stopResize();
      strip.removeEventListener('focusin', revealFocus);
      strip.removeEventListener('focusout', restoreSelection);
    };
  });
  return (
    <ScrollView
      ref={setView}
      grow={props.fit !== 'content'}
      align="center"
      paddingX="md"
      gap="sm"
      horizontal
      hideScrollbar
    >
      {props.children}
    </ScrollView>
  );
}

/**
 * `MoveStrip` -- a game's move list as one control-height (44px) row under
 * the board: `leading` and `trailing` controls (jump, step) at the ends,
 * spaced so each is its own target, and the moves between them, scrolling
 * sideways with no scrollbar when they do not fit. The row keeps
 * its height with no moves at all, so the board above never resizes when
 * the first move lands. `pointer` receives the raw press events over the
 * whole row, for a swipe recognizer.
 *
 * @example
 * ```tsx
 * <MoveStrip
 *   leading={<IconButton … />}
 *   trailing={<IconButton … />}
 *   pointer={swipe}
 * >
 *   <For each={plies()}>{(ply) => <PlyChip ply={ply} />}</For>
 * </MoveStrip>
 * ```
 */
export function MoveStrip(props: MoveStripProps): JSX.Element {
  return (
    <div
      class={[
        'box flex-row items-center justify-center self-stretch shrink-0 min-w-0',
        styles['strip'],
        {
          'h-ui-control-md': props.overflow !== 'wrap',
          'min-h-ui-control-md': props.overflow === 'wrap',
        },
      ]}
      data-testid={props.testId}
      data-component={componentId('MoveStrip')}
      data-move-strip=""
      data-fit={props.fit ?? 'fill'}
      data-overflow={props.overflow ?? 'scroll'}
      onPointerDown={(event) => props.pointer?.onPointerDown?.(event)}
      onPointerUp={(event) => props.pointer?.onPointerUp?.(event)}
      onPointerCancel={() => props.pointer?.onPointerCancel?.()}
    >
      <div class="box flex-row items-center gap-1 shrink-0">
        {props.leading}
      </div>
      <Show
        when={props.overflow === 'wrap'}
        fallback={
          <ScrollableMoves fit={props.fit}>{props.children}</ScrollableMoves>
        }
      >
        <div class="box flex-row flex-wrap items-center gap-2 grow shrink min-w-0">
          {props.children}
        </div>
      </Show>
      <div class="box flex-row items-center gap-1 shrink-0">
        {props.trailing}
      </div>
    </div>
  );
}

/**
 * `MoveStripSlot` -- the move still to come, after the last move in a
 * `MoveStrip`: a dashed empty chip naming whose it is (`Your move`), so a
 * line of one move reads as a line in progress rather than unfinished.
 */
export function MoveStripSlot(props: {
  label: string;
  testId?: string | undefined;
}): JSX.Element {
  return (
    <span
      class={styles['slot']}
      data-testid={props.testId}
      data-component={componentId('MoveStripSlot')}
    >
      {props.label}
    </span>
  );
}

const GLYPHS = {
  brilliant: { letter: '!!' },
  great: { letter: '!' },
  inaccuracy: { letter: '?!' },
  mistake: { letter: '?' },
  blunder: { letter: '??' },
  best: {
    path: 'M12 4.6l2.2 4.8 5.2.6-3.9 3.5 1.1 5.1L12 16l-4.6 2.6 1.1-5.1L4.6 10l5.2-.6z',
  },
  excellent: { path: 'M5.8 12.6l4.1 4.1 8.3-9' },
  good: { path: 'M5.8 12.6l4.1 4.1 8.3-9' },
  book: {
    path: 'M12 8.2c-1.8-1.5-4-1.9-6.4-1.8v9.8c2.4-.1 4.6.3 6.4 1.8 1.8-1.5 4-1.9 6.4-1.8V6.4c-2.4-.1-4.6.3-6.4 1.8zm0 0V18',
  },
  forced: { path: 'M6 12h11.4M12.8 7.2l4.8 4.8-4.8 4.8' },
  miss: { path: 'M7.2 7.2l9.6 9.6M16.8 7.2l-9.6 9.6' },
};
export type MoveGrade = keyof typeof GLYPHS;

function gradeSymbol(grade: MoveGrade) {
  const glyph = GLYPHS[grade];
  return 'letter' in glyph ? (
    <text x="12" y="17" text-anchor="middle">
      {glyph.letter}
    </text>
  ) : (
    <path d={glyph.path} data-filled={String(grade === 'best')} />
  );
}

export function useMoveGradeLabel(): (grade: MoveGrade) => string {
  const { t } = useLingui();
  return (grade) => {
    const labels: Readonly<Record<MoveGrade, string>> = {
      brilliant: t`Brilliant`,
      great: t`Great`,
      best: t`Best`,
      excellent: t`Excellent`,
      good: t`Good`,
      book: t`Book`,
      forced: t`Forced`,
      inaccuracy: t`Inaccuracy`,
      mistake: t`Mistake`,
      miss: t`Miss`,
      blunder: t`Blunder`,
    };
    return labels[grade];
  };
}

/** The round mark a reviewed move wears; its word always stands beside it. */
export function MoveGradeMark(props: {
  readonly grade: MoveGrade;
  /** `sm` sits inside a move in a list. Defaults to `md`. */
  readonly size?: 'sm' | 'md' | undefined;
}): JSX.Element {
  return (
    <svg
      class={styles['mark']}
      data-grade={props.grade}
      data-size={props.size ?? 'md'}
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="12" />
      {gradeSymbol(props.grade)}
    </svg>
  );
}
