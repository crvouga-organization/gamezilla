import { createSteadyEffect } from '@platform/clock-client/steady';
import { Avatar } from '@platform/ui-client/avatar';
import { SdkButton } from '@platform/ui-client/button-parts';
import { observeElementResize } from '@platform/ui-client/observe-element-resize';
import { createScreenSlot } from '@platform/ui-client/screen-slot';
import { createScrollStop } from '@platform/ui-client/scroll-frame';
import { Text } from '@platform/ui-client/text';
import { useUiCue } from '@platform/ui-client/theme-context';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  children,
  createContext,
  createMemo,
  createSignal,
  createUniqueId,
  Show,
  useContext,
} from 'solid-js';
import {
  type GamePlayerState,
  GamePlayerStateBadge,
  type GameSeatStat,
  GameSeatStatInline,
} from '../game-player-parts/index';
import { type GameSeatLook, GameSeatSwatch } from '../game-seat-swatch/index';
import styles from './game-player-rail.module.css';

export const GAME_PLAYER_CHIP_AVATAR_SIZE = 'sm';

const TrailingSeats = createContext<() => () => void>(() => () => undefined);

export type GamePlayerRailProps = {
  /** Names the list of players (`Players`). */
  'aria-label': string;
  /** `GamePlayerChip`s, in seat order. */
  children: JSX.Element;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `GamePlayerRail` + `GamePlayerChip` -- everyone at the table, as one list
 * of equal seats: paired above the board on a phone, one
 * under another in the panel beside a wide board. The band's height follows
 * the table's size only, so the board never moves with a state of the game.
 * The name has its own line. The swatch, viewer badge, clock and facts
 * share the next line. Narrow timed seats make room by hiding avatars. The
 * facts line keeps, in order, the figure, the out / reconnecting word, then
 * the tags. Extra facts scroll horizontally within the seat.
 *
 * The active chip (the player to move) is the soft tint (`tintSubtle` fill,
 * `primaryStrong` border) and `aria-current="step"`. With `onPress` a chip is
 * a button named by its contents.
 *
 * @example
 * ```tsx
 * <GamePlayerRail aria-label="Players">
 *   <GamePlayerChip name="Erin" swatch={{ color: 'player2' }} active />
 *   <GamePlayerChip name="Sam" state={{ kind: 'out', label: 'Out' }} />
 * </GamePlayerRail>
 * ```
 */
export function GamePlayerRail(props: GamePlayerRailProps): JSX.Element {
  const [trailing, setTrailing] = createSignal(0);
  const addTrailing = (): (() => void) => {
    setTrailing((count) => count + 1);
    return () => setTrailing((count) => count - 1);
  };
  return (
    <TrailingSeats value={addTrailing}>
      <SeatList {...props} hasTrailing={trailing() > 0} />
    </TrailingSeats>
  );
}

function SeatList(
  props: GamePlayerRailProps & { readonly hasTrailing: boolean }
): JSX.Element {
  const items = children(() => props.children);
  const seatCount = createMemo(
    () =>
      items
        .toArray()
        .filter(
          (node) =>
            node instanceof Element &&
            (node.hasAttribute('data-seat-item') ||
              node.getAttribute('role') === 'listitem')
        ).length
  );
  return (
    <div
      class={styles['playerRail']}
      data-player-rail
      role="list"
      aria-label={props['aria-label']}
      data-has-trailing={props.hasTrailing ? 'true' : undefined}
      data-paired={seatCount() === 2 ? 'true' : undefined}
      data-seats-3plus={seatCount() >= 3 ? 'true' : undefined}
      data-seats-4plus={seatCount() >= 4 ? 'true' : undefined}
      {...dataAttrs({ ...props.dataSet, component: 'GamePlayerRail' })}
    >
      {items()}
    </div>
  );
}

export type GamePlayerChipProps = {
  /** The player's name; long names are truncated. */
  name: string;
  /**
   * The name as shown, when it reads richer than the plain `name` (a live
   * username, a reader's test id); `name` still titles it.
   */
  nameContent?: JSX.Element;
  /**
   * A short mark after the name that never gives way (`You`): the name is
   * cut short first, so who the person is reads on every chip however many
   * facts its second line drops.
   */
  nameTag?: JSX.Element;
  /** The player's `Avatar` (32px). Defaults to the person placeholder. */
  avatar?: JSX.Element;
  swatch?: GameSeatLook | undefined;
  /** What the swatch stands for (the side's name), when no word says it. */
  swatchLabel?: string | undefined;
  stat?: GameSeatStat | null | undefined;
  state?: GamePlayerState | null | undefined;
  /** Short facts about the player, each its own `Badge` (`Passed`, `5 cards`). */
  tags?: JSX.Element;
  /** At the chip's far edge: the player's `GameClock`. */
  trailing?: JSX.Element;
  /** This player is to move. */
  active?: boolean | undefined;
  /** Makes the chip a button (open the player). */
  onPress?: (() => void) | undefined;
  /**
   * Rendered as `data-testid` on the chip's place in the rail, around the
   * chip, for a reader that finds a seat by where it sits (the viewer's
   * own seat).
   */
  placeTestId?: string | undefined;
  /** DOM `data-*` identifiers (`data-component`, `data-src`, …). */
  dataSet?: ComponentDataSet | undefined;
};

/**
 * A player's name with their rating, for a chip's `nameContent`. A name that
 * does not fit is cut short, the rating never.
 */
export function GamePlayerRatedName(props: {
  readonly name: string;
  readonly rating: string;
  readonly testId?: string | undefined;
}): JSX.Element {
  const name = createMemo(() => props.name);
  const rating = createMemo(() => props.rating);
  const shown = createMemo(() => ({ name: name(), rating: rating() }));
  return (
    <span class={styles['ratedName']} data-testid={props.testId}>
      <Show keyed when={shown()}>
        {(player) => (
          <>
            <span>{player.name}</span>{' '}
            <Text variant="inherit" tone="secondary" numeral>
              ({player.rating})
            </Text>
          </>
        )}
      </Show>
    </span>
  );
}

function ChipAvatar(props: { avatar: JSX.Element; out: boolean }): JSX.Element {
  return (
    <span
      class={[
        `box shrink-0 ${styles['chipAvatar']}`,
        { 'opacity-disabled': props.out },
      ]}
      data-chip-avatar
      aria-hidden="true"
    >
      <Show
        when={props.avatar}
        fallback={<Avatar size={GAME_PLAYER_CHIP_AVATAR_SIZE} />}
      >
        {props.avatar}
      </Show>
    </span>
  );
}

type ChipSlots = {
  readonly tags: ReturnType<typeof createScreenSlot>;
  readonly nameTag: ReturnType<typeof createScreenSlot>;
  readonly trailing: ReturnType<typeof createScreenSlot>;
};

function createChipSlots(props: GamePlayerChipProps): ChipSlots {
  const tags = createScreenSlot(() => props.tags);
  const nameTag = createScreenSlot(() => props.nameTag);
  const trailing = createScreenSlot(() => props.trailing);
  return { tags, nameTag, trailing };
}

function swatchName(
  mark: string | undefined,
  label: string | undefined
): string | undefined {
  if (!mark || !/[\p{L}\p{N}]/u.test(mark) || label?.includes(mark))
    return label;
  return [label, mark].filter(Boolean).join(' ');
}

function ChipSwatch(props: {
  readonly chip: GamePlayerChipProps;
}): JSX.Element {
  return (
    <Show when={props.chip.swatch}>
      {(look) => (
        <GameSeatSwatch
          look={look()}
          label={swatchName(look().mark, props.chip.swatchLabel)}
        />
      )}
    </Show>
  );
}

function ChipNameLine(props: {
  readonly chip: GamePlayerChipProps;
  readonly slots: ChipSlots;
}): JSX.Element {
  return (
    <span
      data-chip-name-line=""
      class={`box flex-row items-center gap-1 min-w-0 max-w-full ${styles['chipNameLine']}`}
    >
      <ChipSwatch chip={props.chip} />
      <span
        class={[
          `text textLabel min-w-0 max-w-full ${styles['chipName']}`,
          { 'text-on-primary-soft': props.chip.active === true },
        ]}
        title={props.chip.name === '' ? undefined : props.chip.name}
        data-chip-name=""
      >
        {props.chip.nameContent ?? props.chip.name}
      </span>
      {props.slots.nameTag.content()}
    </span>
  );
}

function createLabelFit() {
  const [label, ref] = createSignal<HTMLElement>();
  const [fits, setFits] = createSignal(true);
  createSteadyEffect(label, (element) => {
    if (element === undefined) return undefined;
    const read = () => setFits(element.scrollWidth <= element.clientWidth + 1);
    read();
    return observeElementResize(element, read);
  });
  return { ref, fits };
}

function ChipStat(props: { readonly chip: GamePlayerChipProps }): JSX.Element {
  const label = createLabelFit();
  return (
    <Show when={props.chip.stat}>
      {(stat) => (
        <>
          {' '}
          <GameSeatStatInline
            stat={stat()}
            active={props.chip.active === true}
            labelRef={label.ref}
            labelHidden={!label.fits()}
          />
        </>
      )}
    </Show>
  );
}

function ChipFace(props: {
  readonly chip: GamePlayerChipProps;
  readonly slots: ChipSlots;
}): JSX.Element {
  const scroll = createScrollStop();
  const out = (): boolean => props.chip.state?.kind === 'out';
  return (
    <>
      <ChipAvatar avatar={props.chip.avatar} out={out()} />
      <span
        data-chip-lines=""
        class={`box flex-1 min-w-0 items-start ${styles['chipLines']}`}
      >
        <ChipNameLine chip={props.chip} slots={props.slots} />
        <span
          class={`box flex-row flex-wrap items-center gap-1 min-w-0 ${styles['chipFacts']}`}
          ref={scroll.ref}
          tabindex={scroll.tabIndex()}
          data-has-state={props.chip.state != null ? 'true' : undefined}
          data-has-facts={
            props.chip.stat != null ||
            props.chip.state != null ||
            props.slots.tags.present()
              ? 'true'
              : undefined
          }
        >
          <ChipStat chip={props.chip} />
          <Show when={props.chip.state}>
            {(state) => <GamePlayerStateBadge state={state()} />}
          </Show>
          {props.slots.tags.content()}
        </span>
      </span>
      <Show when={props.slots.trailing.present()}>
        <span class={`box shrink-0 ${styles['chipTrailing']}`}>
          {props.slots.trailing.content()}
        </span>
      </Show>
    </>
  );
}

const CHIP_FRAME =
  'flex-row items-center gap-2 rounded-control border px-2 py-1 min-h-11 w-full min-w-0 flex-1';

function ChipFaceSlot(props: {
  readonly chip: GamePlayerChipProps;
  readonly slots: ReturnType<typeof createChipSlots>;
  readonly look: Record<string, boolean>;
}): JSX.Element {
  const cue = useUiCue();
  const faceId = createUniqueId();
  return (
    <>
      <Show when={props.chip.onPress}>
        {(press) => (
          <SdkButton
            type="button"
            aria-labelledby={faceId}
            class={`clickable clickableTint rounded-control ${styles['chipAction']}`}
            onClick={() => {
              cue('press');
              press()();
            }}
          />
        )}
      </Show>
      <div
        id={faceId}
        data-chip-frame=""
        data-has-trailing={props.slots.trailing.present() ? 'true' : undefined}
        class={[`box ${CHIP_FRAME} ${styles['chipFrame']}`, props.look]}
      >
        <ChipFace chip={props.chip} slots={props.slots} />
      </div>
    </>
  );
}

export function GamePlayerChip(props: GamePlayerChipProps): JSX.Element {
  const slots = createChipSlots(props);
  const addTrailing = useContext(TrailingSeats);
  createSteadyEffect(
    () => slots.trailing.present(),
    (present) => (present ? addTrailing() : undefined)
  );
  const active = (): boolean => props.active === true;
  const look = () => ({
    'bg-surface border-border': !active(),
    'bg-tint-subtle border-primary-strong': active(),
  });
  const chip = (): JSX.Element => (
    <div
      class="box min-w-0 flex-1"
      role="listitem"
      data-seat-item=""
      aria-current={active() ? 'step' : undefined}
      data-active={active() ? 'true' : 'false'}
      data-state={props.state?.kind}
      {...dataAttrs({ component: 'GamePlayerChip', ...props.dataSet })}
    >
      <ChipFaceSlot chip={props} slots={slots} look={look()} />
    </div>
  );
  return (
    <Show when={props.placeTestId} fallback={chip()}>
      {(place) => (
        <div
          class="box min-w-0"
          data-seat-item=""
          role="presentation"
          data-testid={place()}
        >
          {chip()}
        </div>
      )}
    </Show>
  );
}
