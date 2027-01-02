import { collator } from '@platform/intl-format-client/intl-format';
import { useLingui } from '@platform/lingui-solid-client/macro';
import { SdkButton } from '@platform/ui-client/button-parts';
import { OutlineHeading } from '@platform/ui-client/heading';
import { ChevronRightIcon } from '@platform/ui-client/icons';
import { useStageReady } from '@platform/ui-client/screen-slot';
import { Select } from '@platform/ui-client/select';
import { Spinner } from '@platform/ui-client/spinner';
import { SwapText } from '@platform/ui-client/text';
import { useUiCue } from '@platform/ui-client/theme-context';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import { useSpaceSessionStatus } from '@platform/ui-semantic-client/semantic-session';
import {
  type StateSubject,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { SelectOption } from '@platform/ui-shared/select-types';
import { GamePicture } from '@product/game-ui-client/game-tile';
import type { JSX } from '@solidjs/web';
import { createMemo, For, Show, untrack } from 'solid-js';
import type { SpaceViewerCan } from '../space-types';
import styles from './space-launcher.module.css';

const BASE_SENSITIVITY: Intl.CollatorOptions = { sensitivity: 'base' };

type SpaceLauncherModeGroup = 'play' | 'puzzles' | 'support';

export type SpaceLauncherMode = {
  readonly key: string;
  readonly group: SpaceLauncherModeGroup;
  readonly subject: StateSubject;
  readonly title: string;
  readonly caption?: string | undefined;
  readonly status?: JSX.Element | undefined;
  readonly disabled?: boolean | undefined;
  readonly testId?: string | undefined;
};

export type SpaceLauncherProps = {
  controlsPainted?: boolean;
  can: SpaceViewerCan;
  hostName: string;
  modes: readonly SpaceLauncherMode[];
  onPrepare?: ((key: string) => void) | undefined;
  onChoose?: ((key: string) => void) | undefined;
  opening?: string | undefined;
  testIds?:
    | {
        status?: string | undefined;
        modes?: string | undefined;
      }
    | undefined;
  dataSet?: ComponentDataSet | undefined;
};

const GROUP_ORDER: readonly SpaceLauncherModeGroup[] = [
  'play',
  'puzzles',
  'support',
];

function useCopy(props: SpaceLauncherProps) {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const host = () => props.can.chooseGame;
  const choosing = () =>
    props.hostName === ''
      ? t`The host is choosing a mode`
      : t`${props.hostName} is choosing a mode`;
  return {
    hideTitle: () => host() && !session?.paused && !session?.following,
    status: () => {
      if (session?.connecting) return t`Connecting to the space…`;
      if (session?.paused) return t`Waiting to reconnect`;
      if (session?.following && host()) return t`Watching mode selection`;
      return host() ? t`Choose a mode` : choosing();
    },
    hint: () => {
      if (host()) return undefined;
      if (session?.connecting) return t`This usually takes a moment.`;
      if (session?.paused)
        return t`Mode choices will update when the space reconnects.`;
      if (session?.following)
        return t`The game will appear here when it starts.`;
      return t`You'll join as soon as it starts.`;
    },
    note: () => (host() ? '' : t`Only the host starts a game.`),
    groupLabel: (group: SpaceLauncherModeGroup): string =>
      ({
        play: t`Play`,
        puzzles: t`Puzzles`,
        support: t`More`,
      })[group],
  };
}

function LauncherStatus(props: {
  readonly launcher: SpaceLauncherProps;
  readonly copy: ReturnType<typeof useCopy>;
}): JSX.Element {
  return (
    <section
      class={props.copy.hideTitle() ? 'sr-only' : styles['status']}
      data-chooses={String(props.launcher.can.chooseGame)}
    >
      <h2
        class={`text textTitle ${props.launcher.can.chooseGame ? '' : styles['namedTitle']}`}
        data-testid={props.launcher.testIds?.status}
      >
        <SwapText>{props.copy.status()}</SwapText>
      </h2>
      <Show when={props.copy.hint()} keyed>
        {(hint) => (
          <p class={`text textBody ${styles['muted']} ${styles['hint']}`}>
            <Show when={!props.launcher.can.chooseGame}>
              <Spinner size="sm" decorative />
            </Show>
            <span>{hint}</span>
          </p>
        )}
      </Show>
    </section>
  );
}

function ModeTileContent(props: {
  readonly mode: SpaceLauncherMode;
  readonly opening: boolean;
}): JSX.Element {
  return (
    <>
      <Subject subject={props.mode.subject} use="destination" />
      <span class={styles['words']}>
        <span
          class={
            props.mode.group === 'support'
              ? 'text textLabel'
              : 'text textHeading'
          }
        >
          {props.mode.title}
        </span>
        <Show when={props.mode.status ?? props.mode.caption}>
          {(detail) => (
            <span class={`text textCaption ${styles['caption']}`}>
              {detail()}
            </span>
          )}
        </Show>
      </span>
      <span class={styles['trailing']} aria-hidden="true">
        <Show when={props.opening} fallback={<ChevronRightIcon size="md" />}>
          <Spinner size="sm" dialOnly decorative />
        </Show>
      </span>
    </>
  );
}

function ModeTile(props: {
  readonly mode: () => SpaceLauncherMode | undefined;
  readonly opening: boolean;
  readonly watching: boolean;
  readonly onPrepare?: ((key: string) => void) | undefined;
  readonly onPress?: (() => void) | undefined;
}): JSX.Element {
  const cue = useUiCue();
  return (
    <Show when={props.mode()}>
      {(current) => (
        <li class={styles['item']}>
          <SdkButton
            type="button"
            class={styles['tile']}
            data-mode={current().key}
            data-group={current().group}
            data-testid={current().testId}
            aria-disabled={props.onPress === undefined ? 'true' : undefined}
            aria-busy={props.opening ? 'true' : undefined}
            tabindex={props.watching ? -1 : undefined}
            onPointerDown={() => props.onPrepare?.(current().key)}
            onFocus={() => props.onPrepare?.(current().key)}
            onClick={() => {
              if (props.onPress === undefined) return;
              cue('forward');
              props.onPress();
            }}
          >
            <ModeTileContent mode={current()} opening={props.opening} />
          </SdkButton>
        </li>
      )}
    </Show>
  );
}

function ModeSection(props: {
  readonly group: SpaceLauncherModeGroup;
  readonly label: string;
  readonly note: string;
  readonly keys: readonly string[];
  readonly byKey: ReadonlyMap<string, SpaceLauncherMode>;
  readonly launcher: SpaceLauncherProps;
}): JSX.Element {
  const isDisabled = (key: string): boolean =>
    props.launcher.onChoose === undefined ||
    props.byKey.get(key)?.disabled === true;
  const press = (key: string): (() => void) | undefined => {
    const choose = props.launcher.onChoose;
    return choose === undefined || isDisabled(key)
      ? undefined
      : () => choose(key);
  };
  return (
    <Show when={props.keys.length > 0}>
      <section class={styles['section']} aria-label={props.label}>
        <div class={styles['sectionHead']}>
          <OutlineHeading
            class={`text textSectionLabel ${styles['sectionTitle']}`}
          >
            {props.label}
          </OutlineHeading>
          <Show when={props.note !== ''}>
            <p class={`text textCaption ${styles['note']}`}>
              <SwapText>{props.note}</SwapText>
            </p>
          </Show>
        </div>
        <ul class={styles['list']} data-group={props.group}>
          <For each={props.keys}>
            {(key) => (
              <ModeTile
                mode={() => props.byKey.get(key)}
                opening={props.launcher.opening === key}
                watching={isDisabled(key)}
                onPrepare={props.launcher.onPrepare}
                onPress={press(key)}
              />
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}

function ModeSectionTurn(props: {
  readonly first: boolean;
  readonly children: JSX.Element;
}): JSX.Element {
  const ready = useStageReady(
    untrack(() => props.first) ? 'immediate' : 'after-controls'
  );
  return <Show when={ready()}>{props.children}</Show>;
}

function SpaceLauncherModesSection(props: {
  readonly launcher: SpaceLauncherProps;
  readonly copy: ReturnType<typeof useCopy>;
}): JSX.Element {
  const indexed = createMemo(() => {
    const byKey = new Map<string, SpaceLauncherMode>();
    const keysByGroup: Record<SpaceLauncherModeGroup, string[]> = {
      play: [],
      puzzles: [],
      support: [],
    };
    for (const mode of props.launcher.modes) {
      byKey.set(mode.key, mode);
      keysByGroup[mode.group].push(mode.key);
    }
    const firstGroup = GROUP_ORDER.find(
      (group) => keysByGroup[group].length > 0
    );
    return { byKey, keysByGroup, firstGroup };
  });

  return (
    <div class={styles['modes']} data-testid={props.launcher.testIds?.modes}>
      <For each={GROUP_ORDER}>
        {(group) => (
          <ModeSectionTurn first={group === indexed().firstGroup}>
            <ModeSection
              group={group}
              label={props.copy.groupLabel(group)}
              note={indexed().firstGroup === group ? props.copy.note() : ''}
              keys={indexed().keysByGroup[group]}
              byKey={indexed().byKey}
              launcher={props.launcher}
            />
          </ModeSectionTurn>
        )}
      </For>
    </div>
  );
}

/**
 * `SpaceLauncher` -- the mode-first root screen of a space: a status line,
 * then grouped mode choices (`Play`, `Puzzles`, `More`). Selecting a mode
 * opens that mode directly, where the game itself is chosen as a parameter.
 */
export function SpaceLauncher(props: SpaceLauncherProps): JSX.Element {
  const copy = useCopy(props);
  const controlsReady = useStageReady('after-controls');
  const mode = useLayoutMode();
  return (
    <div
      class={styles['stage']}
      data-layout={mode()}
      {...dataAttrs({ component: 'SpaceLauncher', ...props.dataSet })}
    >
      <LauncherStatus launcher={props} copy={copy} />
      <Show when={props.controlsPainted === true || controlsReady()}>
        <SpaceLauncherModesSection launcher={props} copy={copy} />
      </Show>
    </div>
  );
}

export type GamePickerOption = {
  readonly id: string;
  readonly family: string;
  readonly label: string;
  readonly caption?: string | undefined;
  readonly testId?: string | undefined;
};

type GamePickerProps = {
  readonly label: JSX.Element;
  readonly question?: JSX.Element | undefined;
  readonly help?: JSX.Element | undefined;
  readonly value: string;
  readonly options: readonly GamePickerOption[];
  readonly disabled?: boolean | undefined;
  readonly onOpen?: (() => void) | undefined;
  readonly onChange: (family: string) => void;
  readonly triggerDataSet?: ComponentDataSet | undefined;
};

function GameOptionFace(props: {
  readonly label: string;
  readonly caption?: string | undefined;
}): JSX.Element {
  return (
    <span class={styles['pickerWords']}>
      <span class={`${styles['pickerName']} text textHeading`}>
        {props.label}
      </span>
      <Show when={props.caption}>
        {(caption) => (
          <span class={`${styles['pickerCaption']} text textCaption`}>
            {caption()}
          </span>
        )}
      </Show>
    </span>
  );
}

function toSelectOption(option: GamePickerOption): SelectOption {
  return {
    value: option.family,
    searchText: option.caption
      ? `${option.label} ${option.caption}`
      : option.label,
    get preview() {
      return (
        <span class={styles['pickerArt']}>
          <GamePicture game={option.id} size="lg" />
        </span>
      );
    },
    get label() {
      return <GameOptionFace label={option.label} caption={option.caption} />;
    },
    dataSet:
      option.testId === undefined ? undefined : { testid: option.testId },
  };
}

function comparePickerOptions(
  a: GamePickerOption,
  b: GamePickerOption
): number {
  const byLabel = collator(undefined, BASE_SENSITIVITY).compare(
    a.label,
    b.label
  );
  return byLabel !== 0
    ? byLabel
    : collator(undefined, BASE_SENSITIVITY).compare(a.id, b.id);
}

function orderedPickerOptions(
  options: readonly GamePickerOption[]
): readonly GamePickerOption[] {
  if (options.length <= 1) return options;
  for (let i = 1; i < options.length; i++) {
    const prev = options[i - 1];
    const curr = options[i];
    if (
      prev !== undefined &&
      curr !== undefined &&
      comparePickerOptions(prev, curr) > 0
    ) {
      return options.toSorted(comparePickerOptions);
    }
  }
  return options;
}

/** Illustrated game selector showing each eligible game's emblem, name, and tagline. */
export function GamePicker(props: GamePickerProps): JSX.Element {
  const layout = useLayoutMode();
  const options = createMemo(() =>
    orderedPickerOptions(props.options).map(toSelectOption)
  );
  return (
    <div class={styles['picker']}>
      <Select
        size="lg"
        label={props.label}
        help={props.help}
        surfaceTitle={props.question}
        surfacePresentation={layout() === 'wide' ? 'dropdown' : 'responsive'}
        options={options()}
        value={props.value}
        onValueChange={props.onChange}
        onOpen={props.onOpen}
        disabled={props.disabled}
        triggerDataSet={props.triggerDataSet}
      />
    </div>
  );
}
