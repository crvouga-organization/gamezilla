import { settleBeforePaint } from '@pkgs/ui-root-client-ts/observe-element-resize';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import {
  createMemo,
  createSignal,
  flush,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { type Participant, Side } from '../game-seat-swatch/index';
import glance from '../game-session-layout/game-session-layout.module.css';
import styles from '../game-ui.module.css';

export function markTight(line: HTMLElement): void {
  if (line.hasAttribute('data-tight')) line.removeAttribute('data-tight');
  if (line.scrollHeight > line.clientHeight + 1)
    line.setAttribute('data-tight', '');
}

function needsTight(line: HTMLElement): boolean {
  const had = line.hasAttribute('data-tight');
  if (had) line.removeAttribute('data-tight');
  const tight = line.scrollHeight > line.clientHeight + 1;
  if (had) line.setAttribute('data-tight', '');
  return tight;
}

function lineWidthOf(target: HTMLElement, entry?: ResizeObserverEntry): number {
  const observed = entry?.borderBoxSize[0]?.inlineSize;
  if (observed !== undefined && observed > 0) return Math.round(observed);
  const measured = Math.round(target.getBoundingClientRect().width);
  return measured > 0 ? measured : target.clientWidth;
}

function createLineObserver(
  line: HTMLElement,
  measure: (target: HTMLElement, entry?: ResizeObserverEntry) => void
): () => void {
  const observer = new ResizeObserver((entries) => {
    for (const entry of entries) {
      if (entry.target instanceof HTMLElement) measure(entry.target, entry);
    }
  });
  observer.observe(line);
  return () => observer.disconnect();
}

type LineFitState = {
  readonly widths: WeakMap<Element, number>;
  initialPass: boolean;
  readonly onTightFlip: (tight: boolean, width: number) => void;
};

function measureLine(
  state: LineFitState,
  target: HTMLElement,
  entry?: ResizeObserverEntry
): number | undefined {
  const width = lineWidthOf(target, entry);
  if (width <= 0) {
    state.initialPass = false;
    return undefined;
  }
  const previous = state.widths.get(target);
  if (previous === width) return width;
  state.widths.set(target, width);
  if (
    previous !== undefined &&
    width < previous &&
    target.hasAttribute('data-tight')
  )
    return width;
  const prePaint = entry === undefined && state.initialPass;
  state.initialPass = false;
  if (prePaint) {
    markTight(target);
    return width;
  }
  const wasTight = target.hasAttribute('data-tight');
  const nextTight = needsTight(target);
  if (nextTight !== wasTight) state.onTightFlip(nextTight, width);
  return width;
}

function createLineFit(
  onTightFlip: (tight: boolean, width: number) => void
): (line: HTMLElement, seededWidth?: number) => void {
  if (typeof ResizeObserver === 'undefined') return () => undefined;
  const state: LineFitState = {
    widths: new WeakMap<Element, number>(),
    initialPass: true,
    onTightFlip,
  };
  let cancelSettle: (() => void) | undefined;
  let stopObserve: (() => void) | undefined;
  const measure = (target: HTMLElement, entry?: ResizeObserverEntry) =>
    measureLine(state, target, entry);
  const disconnect = (): void => {
    cancelSettle?.();
    cancelSettle = undefined;
    stopObserve?.();
    stopObserve = undefined;
  };
  onCleanup(disconnect);
  return (line, seededWidth) => {
    disconnect();
    if (seededWidth !== undefined) {
      state.widths.set(line, seededWidth);
      state.initialPass = false;
    } else {
      state.initialPass = true;
      const view = line.ownerDocument.defaultView;
      if (view !== null) {
        cancelSettle = settleBeforePaint(view, () => measure(line), {
          passes: 1,
          after: true,
        });
      }
    }
    stopObserve = createLineObserver(line, measure);
  };
}

type GameTurnPillTone = 'neutral' | 'success' | 'warning';

type GameTurnPillEmphasis = 'yours' | 'thinking' | 'neutral';

export type GameTurnPillProps = {
  title: JSX.Element;
  /** One quiet clause after the headline: the reason, a rating change. */
  detail?: JSX.Element;
  /** Defaults to `neutral`. `yours` is the viewer's own turn. */
  emphasis?: GameTurnPillEmphasis | undefined;
  /** Defaults to `neutral`: no mark. */
  tone?: GameTurnPillTone | undefined;
  /**
   * In place of the tone's dot: a mark that says whose the words are (a
   * seat's swatch). Decoration; the words say it too.
   */
  mark?: JSX.Element;
  /** Under the words, and not announced: a countdown. */
  note?: JSX.Element;
  /** Far edge of the line, outside the pill: game facts. */
  trailing?: JSX.Element;
  /** Announce the words when they change. */
  live?: boolean;
  /**
   * The seats already show the turn (the active `GamePlayerBar` carries a
   * `turnLabel`): the words stay a status for a listener and take no room.
   * `trailing` and `note` still show.
   */
  spokenOnly?: boolean | undefined;
  /**
   * `pill` (default): the words in a round well. `plain`: the words as a
   * quiet line of hint text with no well, for a game in real time whose
   * line only says how play goes on (`Keep the ball in play.`), so it never
   * reads as a button under the court. A tone still shows its mark.
   */
  look?: 'pill' | 'plain' | undefined;
  /** `data-*` for the words, the element that carries the status role. */
  dataSet?: ComponentDataSet;
  /**
   * The headline as text, for words that change in place under a player
   * (live play: a hint, a player reconnecting). A new wording is drawn as a
   * new line, so centred words are never pushed sideways.
   */
  wording?: string | undefined;
  /**
   * The detail line as text, for words that change in place under the
   * headline (rating changes, rematch offers). A new wording is drawn as a
   * new span, so centred words are never pushed sideways.
   */
  detailWording?: string | undefined;
};

function said(words: {
  readonly title: JSX.Element;
  readonly thinking?: boolean | undefined;
}): JSX.Element {
  const title = words.title;
  return words.thinking === true ? [<ThinkingMark />, title] : title;
}

type TitleWords = {
  readonly said: JSX.Element;
  readonly title: JSX.Element;
  readonly wording: string | undefined;
  readonly thinking: boolean | undefined;
};

type DetailWords = {
  readonly detail: JSX.Element;
  readonly wording: string | undefined;
};

function createTitleWords(
  props: GameTurnPillProps & { thinking?: boolean }
): () => TitleWords {
  return createMemo<TitleWords>((previous) => {
    const wording = props.wording;
    const thinking = props.thinking;
    if (
      wording !== undefined &&
      previous?.wording === wording &&
      previous.thinking === thinking
    ) {
      return previous;
    }
    const title = props.title;
    if (
      wording === undefined &&
      previous !== undefined &&
      previous.wording === undefined &&
      previous.thinking === thinking &&
      previous.title === title
    ) {
      return previous;
    }
    return { said: said({ title, thinking }), title, wording, thinking };
  });
}

function createDetailWords(props: GameTurnPillProps): () => DetailWords {
  return createMemo<DetailWords>((previous) => {
    const wording = props.detailWording;
    if (wording !== undefined && previous?.wording === wording) {
      return previous;
    }
    const detail = props.detail;
    if (
      wording === undefined &&
      previous !== undefined &&
      previous.wording === undefined &&
      previous.detail === detail
    ) {
      return previous;
    }
    return { detail, wording };
  });
}

type TitleLineEntry = {
  readonly shown: TitleWords;
  readonly epoch: number;
  readonly tight: boolean;
  readonly seededWidth: number | undefined;
};

type TightFlip = {
  readonly forWords: TitleWords;
  readonly epoch: number;
  readonly tight: boolean;
  readonly width: number;
};

function TitleLine(props: {
  readonly entry: TitleLineEntry;
  readonly source: GameTurnPillProps & { yours: boolean; thinking?: boolean };
  readonly plain: boolean;
  readonly fit: (line: HTMLElement, seededWidth?: number) => void;
}): JSX.Element {
  return (
    <div
      ref={(line) => props.fit(line, props.entry.seededWidth)}
      data-turn-pill-line="title"
      data-tight={props.entry.tight ? '' : undefined}
      class={[
        'text',
        {
          textLabel: !props.plain,
          textCaption: props.plain,
          'text-text-secondary': props.plain && !props.source.yours,
          'text-on-primary-soft': props.source.yours,
        },
      ]}
    >
      <span>
        {props.entry.epoch === 0
          ? props.entry.shown.said
          : untrack(() =>
              said({
                title: props.source.title,
                thinking: props.entry.shown.thinking,
              })
            )}
      </span>
    </div>
  );
}

function createTitleLine(words: () => TitleWords) {
  const [tightFlip, setTightFlip] = createSignal<TightFlip | null>(null);
  const titleLine = createMemo<TitleLineEntry>(() => {
    const shown = words();
    const flip = tightFlip();
    if (flip?.forWords === shown) {
      return {
        shown,
        epoch: flip.epoch,
        tight: flip.tight,
        seededWidth: flip.width,
      };
    }
    return { shown, epoch: 0, tight: false, seededWidth: undefined };
  });
  const fit = createLineFit((tight, width) => {
    const current = untrack(words);
    setTightFlip((previous) => ({
      forWords: current,
      epoch: (previous?.epoch ?? 0) + 1,
      tight,
      width,
    }));
    flush();
  });
  return { titleLine, fit };
}

function PillWords(
  props: GameTurnPillProps & { yours: boolean; thinking?: boolean }
): JSX.Element {
  const plain = (): boolean => props.look === 'plain';
  const words = createTitleWords(props);
  const detailWords = createDetailWords(props);
  const { titleLine, fit } = createTitleLine(words);
  return (
    <div
      class={`${styles['turnWords']} box min-w-0`}
      role={props.live === true ? 'status' : undefined}
      aria-live={props.live === true ? 'polite' : undefined}
      aria-atomic={props.live === true ? 'true' : undefined}
      data-turn-pill-words=""
      {...dataAttrs({ component: 'GameTurnPillWords', ...props.dataSet })}
    >
      <Show when={titleLine()} keyed>
        {(entry) => (
          <TitleLine entry={entry} source={props} plain={plain()} fit={fit} />
        )}
      </Show>
      <Show when={props.detail}>
        <div
          data-turn-pill-line="detail"
          class={['text textCaption', { 'text-on-primary-soft': props.yours }]}
        >
          <Show when={detailWords()} keyed>
            {(shown) => <span>{shown.detail}</span>}
          </Show>
        </div>
      </Show>
    </div>
  );
}

/**
 * `GameTurnPill` -- the one line that says where the game stands: whose
 * turn, or how it ended. One per game, between the board and the person's
 * own strip. The words sit in a round pill: the soft tint (`tintSubtle` under
 * `onPrimarySoft`, ringed in the tint) when it is the viewer's turn
 * (`emphasis="yours"`), the sunken well otherwise; `look="plain"` drops the
 * well for a quiet line of hint text, but never the viewer's pill, so "your
 * turn" has a shape as well as words on every screen. A small mark carries
 * an outcome's tone; the words carry the meaning.
 *
 * With `spokenOnly` the seats carry the turn and the words are for a
 * listener only.
 *
 * With `live`, the words are a polite status: a listener hears them when
 * they change. Text a listener needs but the eye already has from the seats
 * goes in a `VisuallyHidden` inside `title`. `note` and `trailing` are
 * outside that region, so a ticking countdown there never re-reads the line.
 *
 * @example
 * ```tsx
 * <GameTurnPill live emphasis="yours" title="Your turn." />
 * <GameTurnPill live tone="success" title="Erin wins." trailing={<Badge … />} />
 * ```
 */
export function GameTurnPill(props: GameTurnPillProps): JSX.Element {
  return (
    <>
      <Show when={props.spokenOnly === true}>
        <SpokenPill {...props} />
      </Show>
      <Show when={props.spokenOnly !== true}>
        <ShownPill {...props} />
      </Show>
    </>
  );
}

function SpokenPill(props: GameTurnPillProps): JSX.Element {
  const words = (): JSX.Element => (
    <PillWords {...props} yours={props.emphasis === 'yours'} />
  );
  const attrs = () => ({
    'data-tone': props.tone ?? 'neutral',
    'data-emphasis': props.emphasis === 'yours' ? 'yours' : 'neutral',
    'data-spoken-only': 'true',
    'data-turn-pill': '',
    ...dataAttrs({ component: 'GameTurnPill' }),
  });
  return (
    <Show
      when={props.trailing !== undefined || props.note !== undefined}
      fallback={
        <div class="sr-only" {...attrs()}>
          {words()}
        </div>
      }
    >
      <div
        class="box flex-row flex-wrap items-center justify-end gap-2 min-w-0"
        {...attrs()}
      >
        <div class="sr-only">{words()}</div>
        <Show when={props.note}>{props.note}</Show>
        <Show when={props.trailing}>
          <div class={styles['playerTrailing']} data-turn-pill-trailing="">
            {props.trailing}
          </div>
        </Show>
      </div>
    </Show>
  );
}

function ThinkingMark(): JSX.Element {
  return (
    <span
      class={styles['thinking']}
      aria-hidden="true"
      {...dataAttrs({ component: 'GameTurnThinking' })}
    >
      <span data-activity-motion="" />
      <span data-activity-motion="" />
      <span data-activity-motion="" />
    </span>
  );
}

function ShownPill(props: GameTurnPillProps): JSX.Element {
  const yours = (): boolean => props.emphasis === 'yours';
  const plain = (): boolean => props.look === 'plain';
  const tone = (): GameTurnPillTone => props.tone ?? 'neutral';
  return (
    <div
      class={`${styles['turn']} box flex-row flex-wrap items-center justify-between gap-2 min-w-0`}
      data-tone={tone()}
      data-emphasis={props.emphasis ?? 'neutral'}
      data-look={plain() ? 'plain' : 'pill'}
      data-spoken-only="false"
      data-turn-pill=""
      {...dataAttrs({ component: 'GameTurnPill' })}
    >
      <div
        data-turn-pill-surface=""
        class={[
          `${styles['turnPill']} rounded-full`,
          yours() ? glance['yours'] : undefined,
          {
            'bg-tint-subtle': yours(),
            'bg-surface-muted': !yours() && !plain(),
          },
        ]}
      >
        <Show
          when={props.mark}
          fallback={
            <Show when={tone() !== 'neutral'}>
              <span class={styles['turnMark']} aria-hidden="true" />
            </Show>
          }
        >
          <span class="box shrink-0" aria-hidden="true">
            {props.mark}
          </span>
        </Show>
        <div
          class={`${styles['turnBody']} box shrink min-w-0 gap-1`}
          data-turn-pill-body=""
          {...dataAttrs({ component: 'GameTurnPillBody' })}
        >
          <PillWords
            {...props}
            yours={yours()}
            thinking={props.emphasis === 'thinking' && tone() === 'neutral'}
          />
          <Show when={props.note}>{props.note}</Show>
        </div>
      </div>
      <Show when={props.trailing}>
        <div class={styles['playerTrailing']} data-turn-pill-trailing="">
          {props.trailing}
        </div>
      </Show>
    </div>
  );
}

export type NextActor = 'viewer' | 'opponent' | 'none';

type TurnFacts =
  | {
      event: 'session';
      actor: NextActor;
      ready: boolean;
      pending: boolean;
      hasDescription: boolean;
      routine: boolean;
      context: 'overview' | 'play' | 'real-time' | 'already-reported';
    }
  | { event: 'offer'; answerRequired: boolean }
  | { event: 'condition'; warning?: boolean | undefined }
  | { event: 'review'; historical: boolean }
  | {
      event: 'match';
      actor: NextActor;
      answerRequired: boolean;
      lowTime: boolean;
    };

type Treatment = {
  tone: GameTurnPillTone;
  emphasis: GameTurnPillEmphasis;
  look: 'plain' | 'pill';
  spokenOnly: boolean;
};

const actorSignal = {
  viewer: 'yours',
  opponent: 'thinking',
  none: 'neutral',
} as const satisfies Record<NextActor, GameTurnPillEmphasis>;

export function turnPlan(facts: TurnFacts): Treatment {
  switch (facts.event) {
    case 'offer':
      return {
        tone: 'neutral',
        emphasis: facts.answerRequired ? 'yours' : 'neutral',
        look: 'pill',
        spokenOnly: false,
      };
    case 'condition':
      return {
        tone: facts.warning ? 'warning' : 'neutral',
        emphasis: 'neutral',
        look: 'plain',
        spokenOnly: false,
      };
    case 'review':
      return {
        tone: facts.historical ? 'warning' : 'neutral',
        emphasis: 'neutral',
        look: 'pill',
        spokenOnly: false,
      };
    case 'match':
      return matchUpdate(facts);
    case 'session':
      return sessionUpdate(facts);
  }
}

function matchUpdate(facts: Extract<TurnFacts, { event: 'match' }>): Treatment {
  const tone = facts.lowTime ? 'warning' : 'neutral';
  return {
    tone,
    emphasis: facts.answerRequired ? 'yours' : actorSignal[facts.actor],
    look: tone === 'neutral' && !facts.answerRequired ? 'plain' : 'pill',
    spokenOnly: false,
  };
}

type SessionUpdate = Extract<TurnFacts, { event: 'session' }>;

function redundantUpdate(facts: SessionUpdate) {
  if (facts.context === 'already-reported') return true;
  if (facts.pending) return false;
  if (!facts.hasDescription) return true;
  return facts.context === 'real-time' && facts.routine && !facts.ready;
}

function sessionUpdate(facts: SessionUpdate): Treatment {
  const active = facts.context === 'play' || facts.context === 'real-time';
  return {
    tone: facts.ready ? 'success' : 'neutral',
    emphasis: actorSignal[facts.actor],
    look: active && !facts.pending && !facts.ready ? 'plain' : 'pill',
    spokenOnly: redundantUpdate(facts),
  };
}

type Update = {
  title: JSX.Element;
  testId: string;
  wording?: string | undefined;
} & (
  | Extract<TurnFacts, { event: 'session' | 'offer' | 'condition' }>
  | (Extract<TurnFacts, { event: 'match' }> & {
      detail: JSX.Element;
      detailWording?: string | undefined;
      deadline: JSX.Element;
      countdownOnly?: boolean;
    })
  | (Extract<TurnFacts, { event: 'review' }> & {
      mover: Participant | undefined;
    })
);

/** Announces a turn, an answer due, or a position being reviewed. */
export function TurnUpdate(props: Update): JSX.Element {
  const plan = createMemo(() => turnPlan(props));
  return (
    <GameTurnPill
      live
      title={props.title}
      dataSet={{ testid: props.testId }}
      wording={props.wording}
      tone={plan().tone}
      emphasis={plan().emphasis}
      look={plan().look}
      spokenOnly={
        plan().spokenOnly ||
        (props.event === 'match' && props.countdownOnly === true)
      }
      detail={props.event === 'match' ? props.detail : undefined}
      detailWording={props.event === 'match' ? props.detailWording : undefined}
      note={props.event === 'match' ? props.deadline : undefined}
      mark={
        props.event === 'review' && props.mover !== undefined ? (
          <Side player={props.mover} />
        ) : undefined
      }
    />
  );
}
