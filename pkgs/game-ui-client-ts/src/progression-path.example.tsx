import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Button } from '@pkgs/ui-root-client-ts/button';
import { iconPixels } from '@pkgs/ui-root-client-ts/create-icon';
import { ChevronDownIcon, ListIcon } from '@pkgs/ui-root-client-ts/icons';
import { AutomationArt } from '@pkgs/ui-root-client-ts/illustration-nav';
import { SpeechBubble } from '@pkgs/ui-root-client-ts/speech-bubble';
import { P } from '@pkgs/ui-root-client-ts/text';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import type { JSX } from '@solidjs/web';
import { createUniqueId, For, onSettled, Show } from 'solid-js';
import type { ProgressionGlyph } from '../storybook/progression-path/progression-glyphs';
import { ProgressionGlyphArt } from '../storybook/progression-path/progression-glyphs';
import styles from '../storybook/progression-path/progression-path.module.css';
import tileStyles from '../storybook/progression-path/progression-tile.module.css';

export type ProgressionMark =
  | 'done'
  | 'current'
  | 'ahead'
  | 'locked'
  | 'missed';

export type { ProgressionGlyph };

export type ProgressionNode = {
  id: string;
  label: string;
  mark: ProgressionMark;
  glyph?: ProgressionGlyph;
  callout?: string;
};

export type ProgressionTheme =
  | 'grove'
  | 'stone'
  | 'keys'
  | 'frost'
  | 'coral'
  | 'laurel'
  | 'study'
  | 'mist';

export type ProgressionStretch = {
  id: string;
  theme: ProgressionTheme;
  nodes: readonly ProgressionNode[];
  veiled?: boolean;
  intro?: { eyebrow: string; title: string };
};

export type ProgressionFocus = 'start' | 'end' | 'current';

export type ProgressionPathProps = {
  kind: 'puzzles' | 'lessons';
  title: string;
  message: string;
  mood?: 'curious' | 'kind';
  stretches: readonly ProgressionStretch[];
  action: string;
  onAction: () => void;
  onOpenList: () => void;
  caption?: { eyebrow?: string; title: string };
  focus?: ProgressionFocus;
};

const PUZZLE_TRAIL = [
  74, 60, 44, 28, 24, 36, 52, 68, 78, 66, 48, 30, 22, 34, 50, 66, 76, 62, 44,
  30,
];
const LESSON_TRAIL = [26, 70, 20, 76, 32, 68, 24, 74];
const CLOUDS = ['0', '1', '2', '3', '4', '5'] as const;

function trail(kind: ProgressionPathProps['kind'], index: number): number {
  const table = kind === 'lessons' ? LESSON_TRAIL : PUZZLE_TRAIL;
  return table[index % table.length] ?? 50;
}

function topStretch(
  stretches: readonly ProgressionStretch[]
): ProgressionStretch | undefined {
  return stretches[stretches.length - 1];
}

function scrollFocusTarget(
  root: HTMLDivElement | undefined,
  mode: ProgressionFocus | undefined
): void {
  if (mode === undefined || root === undefined) return;
  const nodes = root.querySelectorAll('button[data-mark]');
  const target =
    mode === 'start'
      ? nodes[0]
      : mode === 'end'
        ? nodes[nodes.length - 1]
        : root.querySelector('[data-mark="current"]');
  target?.scrollIntoView({
    block: mode === 'start' ? 'end' : 'center',
  });
}

function PuzzleMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d={
          'M8.2 2.2h2.4a1.7 1.7 0 0 1 3.3 0H16a2 2 0 0 1 2 2v2.1' +
          'a1.7 1.7 0 0 1 0 3.3V14a2 2 0 0 1-2 2h-2.1a1.7 1.7 0 0 0' +
          '-3.3 0H8.2a2 2 0 0 1-2-2V9.6a1.7 1.7 0 0 0 0-3.3V4.2a2' +
          ' 2 0 0 1 2-2z'
        }
      />
    </svg>
  );
}

function CapMark(): JSX.Element {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M2 9.2 12 4.2l10 5-10 5z" />
      <path
        fill="currentColor"
        d="M6.2 11.2v4.2c1.6 1.6 9.8 1.6 11.6 0v-4.2l-5.8 2.8z"
      />
      <path fill="currentColor" d="M20.2 9.6v5.2h1.4V9.6z" />
    </svg>
  );
}

function StretchBackdrop(): JSX.Element {
  const id = createUniqueId();
  return (
    <svg
      class={styles['backdrop']}
      aria-hidden="true"
      preserveAspectRatio="none"
    >
      <defs>
        <pattern
          id={id}
          width="56"
          height="56"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <rect
            width="28"
            height="28"
            fill="var(--stretch-check)"
            fill-opacity="0.34"
          />
          <rect
            x="28"
            y="28"
            width="28"
            height="28"
            fill="var(--stretch-check)"
            fill-opacity="0.34"
          />
        </pattern>
      </defs>
      <rect width="100%" height="100%" fill={`url(#${id})`} />
    </svg>
  );
}

function CloudVeil(): JSX.Element {
  return (
    <svg viewBox="0 0 220 110" aria-hidden="true">
      <g fill="var(--ui-color-game-word-tiles-two)" fill-opacity="0.85">
        <circle cx="56" cy="64" r="30" />
        <circle cx="106" cy="54" r="38" />
        <circle cx="158" cy="66" r="28" />
        <ellipse cx="108" cy="78" rx="68" ry="22" />
      </g>
      <g fill="currentColor">
        <circle cx="58" cy="58" r="28" />
        <circle cx="106" cy="46" r="36" />
        <circle cx="156" cy="60" r="26" />
        <ellipse cx="108" cy="72" rx="64" ry="20" />
      </g>
    </svg>
  );
}

function GroveScenery(): JSX.Element {
  return (
    <div class={styles['grove']} aria-hidden="true">
      <span class={styles['tree']} data-place="left" />
      <span class={styles['tree']} data-place="mid" />
      <span class={styles['tree']} data-place="far" />
      <span class={styles['pond']} />
      <span class={styles['cabin']} />
    </div>
  );
}

function CompanionGreeting(props: { message: string }): JSX.Element {
  const { t } = useLingui();
  return (
    <div class={styles['companion']}>
      <div class={styles['companionRow']}>
        <div class={styles['companionPortrait']}>
          <div class={styles['companionAvatar']}>
            <AutomationArt size={iconPixels(44)} />
          </div>
          <P variant="caption">{t`Companion`}</P>
        </div>
        <SpeechBubble text={props.message} numberOfLines={3} />
      </div>
    </div>
  );
}

function Step(props: {
  kind: ProgressionPathProps['kind'];
  theme: ProgressionTheme;
  node: ProgressionNode;
  index: number;
}): JSX.Element {
  const { t } = useLingui();
  const closed = (): boolean => props.node.mark === 'locked';
  const name = (): string => {
    const callout = props.node.callout;
    const label =
      props.kind === 'puzzles'
        ? t`Puzzle ${props.node.label}`
        : props.node.label;
    return callout === undefined ? label : `${label}, ${callout}`;
  };
  return (
    <button
      type="button"
      class={tileStyles['node']}
      data-kind={props.kind}
      data-theme={props.theme}
      data-mark={props.node.mark}
      data-testid={`progression-node-${props.node.id}`}
      aria-current={props.node.mark === 'current' ? 'step' : undefined}
      aria-label={name()}
      disabled={closed()}
      style={{ '--trail': String(trail(props.kind, props.index)) }}
    >
      <Show when={props.node.callout}>
        {(callout) => <span class={tileStyles['callout']}>{callout()}</span>}
      </Show>
      <span class={tileStyles['tile']} data-glyph={props.node.glyph}>
        <span class={tileStyles['face']}>
          <Show when={props.node.glyph} fallback={props.node.label} keyed>
            {(glyph) => <ProgressionGlyphArt glyph={glyph} />}
          </Show>
        </span>
      </span>
    </button>
  );
}

function StretchSection(props: {
  kind: ProgressionPathProps['kind'];
  stretch: ProgressionStretch;
}): JSX.Element {
  return (
    <section
      class={styles['stretch']}
      data-theme={props.stretch.theme}
      data-veiled={props.stretch.veiled === true ? 'true' : undefined}
      aria-label={props.stretch.intro?.title}
    >
      <StretchBackdrop />
      <Show when={props.stretch.intro}>
        {(intro) => (
          <div class={styles['intro']}>
            <p class={styles['eyebrow']}>{intro().eyebrow}</p>
            <p class={styles['introTitle']}>{intro().title}</p>
          </div>
        )}
      </Show>
      <For each={props.stretch.nodes}>
        {(node, index) => (
          <Step
            kind={props.kind}
            theme={props.stretch.theme}
            node={node}
            index={index()}
          />
        )}
      </For>
      <Show when={props.stretch.theme === 'grove'}>
        <GroveScenery />
      </Show>
      <Show
        when={props.stretch.veiled === true || props.stretch.theme === 'mist'}
      >
        <For each={CLOUDS}>
          {(cloud) => (
            <span class={styles['veil']} data-cloud={cloud}>
              <CloudVeil />
            </span>
          )}
        </For>
      </Show>
    </section>
  );
}

function PathFooter(props: {
  caption: ProgressionPathProps['caption'];
  action: string;
  onAction: () => void;
  onOpenList: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Show when={props.caption}>
        {(caption) => (
          <div class={styles['caption']}>
            <Show when={caption().eyebrow}>
              {(eyebrow) => <p class={styles['eyebrow']}>{eyebrow()}</p>}
            </Show>
            <p class={styles['captionTitle']}>{caption().title}</p>
          </div>
        )}
      </Show>
      <footer class={styles['dock']}>
        <button
          type="button"
          class={styles['index']}
          data-testid="progression-index"
          aria-label={t`Open the list`}
          onClick={() => props.onOpenList()}
        >
          <ListIcon size="md" />
        </button>
        <div class={styles['action']} data-testid="progression-action">
          <Button
            title={props.action}
            intent="primary"
            fullWidth
            onClick={() => props.onAction()}
          />
        </div>
      </footer>
    </>
  );
}

export function ProgressionPath(props: ProgressionPathProps): JSX.Element {
  const { t } = useLingui();
  let scroller: HTMLDivElement | undefined;
  const showGreeting = (): boolean => {
    const top = topStretch(props.stretches);
    return top !== undefined && top.veiled !== true && top.theme !== 'mist';
  };
  onSettled(() => {
    scrollFocusTarget(scroller, props.focus);
  });
  return (
    <section
      class={styles['screen']}
      data-kind={props.kind}
      {...dataAttrs({
        component: 'ProgressionPath',
        testid: 'progression-path',
      })}
    >
      <header class={styles['bar']}>
        <span class={styles['kind']}>
          <Show when={props.kind === 'lessons'} fallback={<PuzzleMark />}>
            <CapMark />
          </Show>
        </span>
        <h1>{props.title}</h1>
      </header>
      <div class={styles['path']} ref={scroller}>
        <Show when={showGreeting()}>
          <CompanionGreeting message={props.message} />
        </Show>
        <div class={styles['trail']}>
          <For each={props.stretches}>
            {(stretch) => (
              <StretchSection kind={props.kind} stretch={stretch} />
            )}
          </For>
        </div>
      </div>
      <button
        type="button"
        class={styles['jump']}
        aria-label={t`Jump to the start`}
        onClick={() => {
          scroller
            ?.querySelector('button[data-mark]')
            ?.scrollIntoView({ block: 'end', behavior: 'smooth' });
        }}
      >
        <ChevronDownIcon size="md" tone="inherit" />
      </button>
      <PathFooter
        caption={props.caption}
        action={props.action}
        onAction={props.onAction}
        onOpenList={props.onOpenList}
      />
    </section>
  );
}
