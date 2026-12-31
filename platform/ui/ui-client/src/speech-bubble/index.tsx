import {
  createSteadyEffect,
  createSteadySignal,
} from '@platform/clock-client/steady';
import { useLingui } from '@platform/lingui-solid-client/macro';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, Show } from 'solid-js';
import { SdkButton } from '../button-parts/index';
import { ChevronDownIcon, ChevronUpIcon } from '../icons';
import {
  cancelFrameBatch,
  ELEMENT_LAYOUT_EVENT,
  scheduleFrameBatch,
} from '../measure';
import { observeElementResize } from '../observe-element-resize';
import { createScreenSlot } from '../screen-slot';
import { useUiCue } from '../theme-context/index';
import { TypingDots } from '../typing-dots/index';
import styles from './speech-bubble.module.css';

const BUBBLE_LINE_HEIGHT = 24;
const DEFAULT_NUMBER_OF_LINES = 2;

export type SpeechBubbleProps = {
  text: string;
  /** Verbatim recording. Context stays available even if the board moves on. */
  caption?: string | null | undefined;
  /** Whether the companion is actively speaking this bubble right now. */
  speaking?: boolean | undefined;
  /**
   * Optional strip rendered above the message body. Use null to keep the
   * strip empty, so the words stay put when a header arrives later.
   */
  header?: JSX.Element | undefined;
  /**
   * Minimum number of lines reserved in the bubble. Longer text expands it.
   * Defaults to `2`.
   */
  numberOfLines?: number | undefined;
  /**
   * The bubble never grows past `numberOfLines`, so what sits under it (a
   * board) never moves when the words change. Longer words are cut short
   * on screen. The expand control shows the full text over the board.
   * A second press or a new message collapses it.
   */
  fixedHeight?: boolean | undefined;
  /** When `true` and no text is available, renders the typing dots. Defaults to `false`. */
  loading?: boolean | undefined;
};

function createWordsCut(args: {
  readonly words: Accessor<HTMLElement | undefined>;
  readonly text: Accessor<string>;
  readonly room: Accessor<number | null>;
}): Accessor<boolean> {
  const [cut, setCut] = createSignal(false);
  let scheduleRead: (() => void) | undefined;
  createSteadyEffect(
    () => ({ words: args.words(), room: args.room() }),
    ({ words, room }) => {
      if (words === undefined || room === null) {
        scheduleRead = undefined;
        setCut(false);
        return undefined;
      }
      const area = words.closest<HTMLElement>('[data-speech-room]');
      const view = words.ownerDocument.defaultView;
      const read = (): void => {
        const measured = area?.clientHeight ?? 0;
        setCut(words.scrollHeight > (measured > 0 ? measured : room) + 1);
      };
      const runRead = (): void => {
        if (words.isConnected) read();
      };
      const schedule = (): void => {
        if (view === null) {
          read();
          return;
        }
        scheduleFrameBatch(view, runRead, 'read');
      };
      scheduleRead = schedule;
      if (typeof ResizeObserver === 'undefined') read();
      words.addEventListener(ELEMENT_LAYOUT_EVENT, read);
      const stop = observeElementResize(words, read);
      return () => {
        if (scheduleRead === schedule) scheduleRead = undefined;
        if (view !== null) cancelFrameBatch(view, runRead);
        words.removeEventListener(ELEMENT_LAYOUT_EVENT, read);
        stop();
      };
    }
  );
  createSteadyEffect(
    () => args.text(),
    () => {
      scheduleRead?.();
    }
  );
  return cut;
}

function WholeMessageToggle(props: {
  readonly cut: boolean;
  readonly open: boolean;
  readonly onToggle: () => void;
}): JSX.Element {
  const { t } = useLingui();
  const cue = useUiCue();
  return (
    <>
      <div
        class={
          props.cut
            ? 'box w-6 self-stretch items-center justify-center'
            : undefined
        }
        aria-hidden="true"
        style={{ display: props.cut ? undefined : 'none' }}
      >
        <Show
          when={props.open}
          fallback={<ChevronDownIcon size="sm" tone="secondary" />}
        >
          <ChevronUpIcon size="sm" tone="secondary" />
        </Show>
      </div>
      <SdkButton
        class={
          props.open
            ? 'clickable absolute inset-0 min-h-6 rounded-b-card'
            : 'clickable absolute -inset-x-3 top-0 bottom-0 min-h-6 rounded-b-card'
        }
        type="button"
        style={{ display: props.cut ? undefined : 'none' }}
        onClick={() => {
          cue(props.open ? 'collapse' : 'expand');
          props.onToggle();
        }}
        aria-expanded={props.open ? 'true' : 'false'}
        aria-label={
          props.open ? t`Show less of the message` : t`Show the whole message`
        }
      />
    </>
  );
}

function BubbleWords(
  props: Pick<SpeechBubbleProps, 'text' | 'caption'>
): JSX.Element {
  return (
    <Show when={props.caption} fallback={props.text}>
      {(words) => (
        <span class={styles['caption']} data-speech-caption>
          {words()}
        </span>
      )}
    </Show>
  );
}

function wordsRowClass(open: boolean, fixed: boolean): string {
  if (open)
    return 'box absolute -inset-x-3 top-0 z-1 flex-row items-start gap-2 rounded-b-card border border-t-0 border-border bg-surface-elevated px-3 pb-3 shadow-float';
  return fixed
    ? 'box h-full flex-row items-start gap-2'
    : 'box flex-row items-center gap-2';
}

type SpeechBubbleCut = Parameters<typeof WholeMessageToggle>[0]['cut'];

function SpeechBubbleText(props: {
  text: string;
  caption: string | null;
  loading: boolean;
  lines: number;
  fixed: boolean;
  open: boolean;
  cut: SpeechBubbleCut;
  setWords: (element: HTMLElement) => void;
  onToggle: () => void;
}): JSX.Element {
  return (
    <Show
      when={props.loading && !props.caption && props.text.trim().length === 0}
      fallback={
        <div class={wordsRowClass(props.open, props.fixed)}>
          <p
            ref={props.setWords}
            role="status"
            aria-live="polite"
            aria-atomic="true"
            class="text text-text min-w-0 flex-1"
            style={{
              'line-height': `var(--speech-leading, ${BUBBLE_LINE_HEIGHT}px)`,
              'overflow-wrap': 'anywhere',
              ...(props.fixed && !props.open
                ? {
                    display: '-webkit-box',
                    '-webkit-box-orient': 'vertical',
                    '-webkit-line-clamp': `var(--speech-lines, ${props.lines})`,
                    overflow: 'hidden',
                  }
                : {}),
            }}
          >
            <BubbleWords text={props.text} caption={props.caption} />
          </p>
          <Show when={props.fixed}>
            <WholeMessageToggle
              cut={props.cut}
              open={props.open}
              onToggle={props.onToggle}
            />
          </Show>
        </div>
      }
    >
      <TypingDots color="textSecondary" height={BUBBLE_LINE_HEIGHT} />
    </Show>
  );
}

function SpeechBubbleHeader(props: {
  readonly content: JSX.Element;
}): JSX.Element {
  return (
    <div
      class="box justify-center"
      data-speech-heading
      style={{ 'min-height': 'var(--speech-heading, 2.25rem)' }}
    >
      {props.content}
    </div>
  );
}

function SpeechBubbleTail(): JSX.Element {
  return (
    <div
      class={[
        'box relative z-1 size-4 -me-2 rotate-45 rounded-sm bg-surface-elevated border-b border-l border-border',
        styles['tail'],
      ]}
      data-speech-tail
      aria-hidden="true"
    />
  );
}

/** What someone says, as an elevated speech bubble adapting to the active theme.
 *
 * Words stay readable while speech loads. The live region remains mounted
 * as messages change; its minimum height reserves space without truncating
 * words, and words start on its first line, so a message that gains or loses
 * a line never moves the lines already shown. */
export function SpeechBubble(props: SpeechBubbleProps): JSX.Element {
  const lines = () => props.numberOfLines ?? DEFAULT_NUMBER_OF_LINES;
  const fixed = () => props.fixedHeight === true;
  const [words, setWords] = createSignal<HTMLElement | undefined>();
  const cut = createWordsCut({
    words,
    text: () => props.caption ?? props.text,
    room: () => (fixed() ? lines() * BUBBLE_LINE_HEIGHT : null),
  });
  const [opened, setOpened] = createSteadySignal(
    () => props.text,
    () => false
  );
  const header = createScreenSlot(() => props.header);
  const roomStyle = () => ({
    [fixed() ? 'height' : 'min-height']:
      `calc(var(--speech-lines, ${lines()}) * var(--speech-leading, ${BUBBLE_LINE_HEIGHT}px))`,
  });
  return (
    <div
      class="box flex-1 flex-row items-center min-w-0"
      data-component="SpeechBubble"
      data-has-heading={header.present() ? 'true' : undefined}
      data-speaking={props.speaking || props.caption ? 'true' : undefined}
      style={{ filter: 'var(--ui-drop-piece)' }}
    >
      <SpeechBubbleTail />
      <div
        class={[
          'box flex-1 min-w-0 rounded-card border border-border bg-surface-elevated px-3 py-2',
          styles['card'],
        ]}
        data-speech-card
      >
        <Show when={props.header !== undefined}>
          <SpeechBubbleHeader content={header.content()} />
        </Show>
        <div
          data-speech-room
          class={['box shrink-0 justify-start', styles['room']]}
          style={roomStyle()}
        >
          <SpeechBubbleText
            text={props.text}
            caption={props.caption ?? null}
            loading={props.loading === true}
            lines={lines()}
            fixed={fixed()}
            open={fixed() && cut() && opened()}
            cut={cut()}
            setWords={setWords}
            onToggle={() => setOpened((now) => !now)}
          />
        </div>
      </div>
    </div>
  );
}
