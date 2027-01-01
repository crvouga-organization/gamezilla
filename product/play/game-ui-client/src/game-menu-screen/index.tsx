import { present } from '@platform/assert-shared/present';
import { createSteadyEffect } from '@platform/clock-client/steady';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { SdkButton } from '@platform/ui-client/button-parts';
import { ChevronRightIcon } from '@platform/ui-client/icons';
import type { MainMenuItem } from '@platform/ui-client/main-menu-item-row';
import { createFrameResizeObserver } from '@platform/ui-client/observe-element-resize';
import { useContainedPortalHost } from '@platform/ui-client/overlay-portal';
import { useConfirmNavigation } from '@platform/ui-client/pending-navigation';
import { useScreenActive } from '@platform/ui-client/screen-focus';
import { useUiCue } from '@platform/ui-client/theme-context';
import { Details } from '@platform/ui-semantic-client/semantic-content';
import {
  type StateSubject,
  Subject,
} from '@platform/ui-semantic-client/semantic-state';
import { Status } from '@platform/ui-semantic-client/semantic-status';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import { spacing } from '@platform/ui-shared/scale';
import styles from '@product/game-ui-client/game-menu-screen/game-menu-screen.module.css';
import type { JSX } from '@solidjs/web';
import { type Accessor, createMemo, createSignal, For, Show } from 'solid-js';
import { GameLobbyScreen, GameModeCard } from '../game-lobby/index';

export { FinalPosition, ResultAction } from '../game-result/index';

const destinations = {
  puzzles: { subject: 'puzzle', activity: 'play' },
  puzzleModes: { subject: 'fire', activity: 'play' },
  puzzlePacks: { subject: 'archive', activity: 'play' },
  dailyPuzzle: { subject: 'calendar', activity: 'play' },
  puzzleSprint: { subject: 'time-control', activity: 'play' },
  puzzleSurvival: { subject: 'survival', activity: 'play' },
  statistics: { subject: 'stats', activity: 'support' },
  study: { subject: 'study', activity: 'support' },
  tournaments: { subject: 'tournaments', activity: 'play' },
  history: { subject: 'history', activity: 'support' },
  sharedPlay: { subject: 'friends', activity: 'play' },
  practiceBot: { subject: 'automation', activity: 'play' },
  matchmaking: { subject: 'matchmaking', activity: 'play' },
  settings: { subject: 'settings', activity: 'support' },
  instructions: { subject: 'rules', activity: 'support' },
  play: { subject: 'play', activity: 'play' },
  findPlayers: { subject: 'findPlayers', activity: 'play' },
  buildPuzzle: { subject: 'create', activity: 'support' },
} as const satisfies Record<
  string,
  { subject: StateSubject; activity: 'play' | 'support' }
>;

export type GameMenuChoice = Pick<
  MainMenuItem,
  'key' | 'title' | 'caption' | 'dataSet'
> & {
  destination: keyof typeof destinations;
  presets?:
    | readonly {
        readonly key: string;
        readonly label: string;
        readonly action: string;
        readonly last: boolean;
        readonly start: () => void;
      }[]
    | undefined;
  status?: JSX.Element | undefined;
  opens?: 'dialog';
  onClick: () => void;
};

export type GameMenuScreenProps = {
  /** Stable screen identifier rendered as `data-screen`. */
  screenId: string;
  /** The game's name. */
  title: JSX.Element;
  gameId: string;
  /** Optional help button beside the game name. */
  help?: JSX.Element;
  /**
   * Destinations in display order. Play spans the menu, while supporting
   * activities share a row when space allows.
   * A choice's `status` says what is happening behind it right now
   * ("Searching for an opponent…", "2 of 13 lessons complete") under its
   * title; it is left out while nothing is, never a standing description.
   */
  choices: readonly GameMenuChoice[];
  chooser?:
    | {
        title: string;
        visible: boolean;
        close: () => void;
        choices: readonly GameMenuChoice[];
      }
    | undefined;
  /** The `key` of the choice on its way open, marked busy until it shows. */
  opening?: string | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function ChoiceTile(props: {
  choice: Accessor<GameMenuChoice | undefined>;
  opening: boolean;
}): JSX.Element {
  const confirmNavigation = useConfirmNavigation();
  const cue = useUiCue();
  const caption = () =>
    props.choice()?.opens ? props.choice()?.caption : props.choice()?.status;
  return (
    <SdkButton
      type="button"
      class={`${styles['tile']} clickable clickableTint`}
      aria-busy={props.opening ? 'true' : undefined}
      aria-haspopup={props.choice()?.opens}
      onClick={() => {
        const current = props.choice();
        if (current === undefined) return;
        if (current.opens) return current.onClick();
        cue('forward');
        confirmNavigation(current.onClick);
      }}
      {...dataAttrs({
        component: 'GameMenuChoice',
        ...props.choice()?.dataSet,
      })}
    >
      <Show when={props.choice()?.destination}>
        {(destination) => (
          <Subject
            subject={destinations[destination()].subject}
            use="destination"
          />
        )}
      </Show>
      <span class={styles['words']}>
        <span class="text textHeading">{props.choice()?.title}</span>
        <span class={props.choice()?.opens ? undefined : styles['statusSlot']}>
          <Show when={caption()}>
            {(status) => (
              <span class={`${styles['status']} text textCaption`}>
                {status()}
              </span>
            )}
          </Show>
        </span>
      </span>
      <Show when={props.choice()?.presets?.length}>
        <span class="text textLabel">
          <Trans>Custom</Trans>
        </span>
      </Show>
      <span class={styles['chevron']} aria-hidden="true">
        <ChevronRightIcon size="md" />
      </span>
    </SdkButton>
  );
}

function PresetButtons(props: {
  presets: NonNullable<GameMenuChoice['presets']>;
  opening: boolean;
}) {
  const confirmNavigation = useConfirmNavigation();
  const cue = useUiCue();
  const { t } = useLingui();
  return (
    <div
      class={styles['presets']}
      role="group"
      aria-label={t`Start a game against bots`}
    >
      <For keyed={false} each={props.presets}>
        {(item) => (
          <SdkButton
            type="button"
            class={`${styles['preset']} clickable clickableTint`}
            data-testid={`bot-preset-${item().key}`}
            data-last={String(item().last)}
            aria-label={
              item().last
                ? t`${item().label} Last played · ${item().action}`
                : t`${item().label} · ${item().action}`
            }
            disabled={props.opening}
            onClick={() => {
              cue('forward');
              confirmNavigation(item().start);
            }}
          >
            <span class="text textLabel">{item().label}</span>
            <Show when={item().last}>
              <span class="text textCaption">
                <Trans>Last played</Trans>
              </span>
            </Show>
          </SdkButton>
        )}
      </For>
    </div>
  );
}

function GameMenuChoices(props: {
  choices: readonly GameMenuChoice[];
  opening?: string | undefined;
}): JSX.Element {
  const menuList = useMenuReturnSpace();
  const choiceByKey = createMemo(
    () => new Map(props.choices.map((choice) => [choice.key, choice]))
  );
  const activityByKey = createMemo(
    () =>
      new Map(
        props.choices.map((choice) => [
          choice.key,
          destinations[choice.destination].activity,
        ])
      )
  );
  const choiceKeys = createMemo(
    () => props.choices.map((choice) => choice.key),
    {
      equals: (prev, next) =>
        prev.length === next.length &&
        prev.every((key, index) => key === next[index]),
    }
  );
  return (
    <ul ref={menuList} class={styles['grid']}>
      <For each={choiceKeys()}>
        {(key) => {
          const choice = () => choiceByKey().get(key);
          return (
            <li
              class={styles['item']}
              data-activity={present(
                activityByKey().get(key),
                `game menu activity for ${key}`
              )}
            >
              <ChoiceTile choice={choice} opening={props.opening === key} />
              <Show when={choice()?.presets}>
                {(presets) => (
                  <PresetButtons
                    presets={presets()}
                    opening={props.opening === key}
                  />
                )}
              </Show>
            </li>
          );
        }}
      </For>
    </ul>
  );
}

/** A centered game identity followed by every destination in the game's order. */
export function GameMenuScreen(props: GameMenuScreenProps): JSX.Element {
  return (
    <GameLobbyScreen
      screenId={props.screenId}
      dataSet={{ component: 'GameMenuScreen', ...props.dataSet }}
    >
      <GameModeCard
        gameId={props.gameId}
        title={props.title}
        help={props.help}
        eyebrow={undefined}
      />
      <GameMenuChoices choices={props.choices} opening={props.opening} />
      <Show when={props.chooser}>
        {(chooser) => (
          <Surface
            purpose="commands"
            visible={chooser().visible}
            title={chooser().title}
            onClose={chooser().close}
          >
            <GameMenuChoices
              choices={chooser().choices}
              opening={props.opening}
            />
          </Surface>
        )}
      </Show>
    </GameLobbyScreen>
  );
}

export function PuzzleThemes(props: {
  selected: number;
  children: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Details
      purpose="alternatives"
      toggleTestId="puzzle-theme-settings"
      closeTestId="puzzle-theme-settings-close"
      title={t`Themes`}
      summary={
        <Show when={props.selected > 0} fallback={<Trans>Any theme</Trans>}>
          <Trans>{props.selected} chosen</Trans>
        </Show>
      }
    >
      {props.children}
    </Details>
  );
}

/** A tournament before its first game: the one form that opens it, then who has joined. */
export function TournamentSetup(props: {
  gameId: string;
  title: string;
  format: JSX.Element;
  help: JSX.Element;
  /** The command that opens or starts it: a `PreparationStep`. */
  next: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <GameLobbyScreen screenId="game-history" dock={props.next}>
      <GameModeCard
        gameId={props.gameId}
        title={props.title}
        eyebrow={props.format}
        help={props.help}
      />
      {props.children}
    </GameLobbyScreen>
  );
}

function RegistrationCount(props: {
  players: number;
  limit: number;
  closed: boolean;
}): JSX.Element {
  return (
    <span class={styles['registration']} role="status">
      <span class="text textLabel">
        <Show when={props.closed} fallback={<Trans>Registration open</Trans>}>
          <Trans>Registration closed</Trans>
        </Show>
      </span>
      <span class="text textCaption textNumeral">
        <Trans>
          {props.players}/{props.limit} players
        </Trans>
      </span>
    </span>
  );
}

export function TournamentRoster(props: {
  players: readonly string[];
  limit: number;
  me: string;
  /** Nobody can join any more. */
  closed: boolean;
  avatar: (id: string) => JSX.Element;
  name: (id: string) => JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <table
      class={styles['roster']}
      data-testid="tournament-registration"
      aria-label={t`Registered players`}
    >
      <caption>
        <RegistrationCount
          players={props.players.length}
          limit={props.limit}
          closed={props.closed}
        />
      </caption>
      <tbody>
        <For each={props.players}>
          {(id, index) => (
            <tr>
              <td class={styles['ordinal']}>
                <span class="text textCaption textNumeral">{index() + 1}</span>
              </td>
              <th scope="row">
                <div class={styles['entrant']}>
                  <span aria-hidden="true" class="flex shrink-0">
                    {props.avatar(id)}
                  </span>
                  <bdi class={styles['entrantName']}>{props.name(id)}</bdi>
                  <Show when={id === props.me}>
                    <span class={styles['self']}>
                      <Status
                        subject="participant"
                        meaning="info"
                        label={<Trans>You</Trans>}
                      />
                    </span>
                  </Show>
                </div>
              </th>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

export { Preparation, PreparationStep } from '../game-lobby/index';

/** Keep seat tags visible and allow only the name to shrink. */
export function SetupSeatIdentity(props: {
  name: JSX.Element;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div class={styles['seatIdentity']}>
      <span class={styles['seatName']}>{props.name}</span>
      {props.children}
    </div>
  );
}

/** Seat, clock and readiness share the second line below the player's name. */
export function SetupSeatDetails(props: {
  side: JSX.Element;
  label: string;
  children: JSX.Element;
}): JSX.Element {
  return (
    <div class={styles['seatDetails']}>
      {props.side}
      <span class={styles['slotLabel']}>{props.label}</span>
      {props.children}
    </div>
  );
}

function watchReturnSpace(list: HTMLElement, portals: HTMLElement) {
  const scroll = list.closest<HTMLElement>('[data-lobby-scroll]');
  const menu = scroll?.parentElement;
  const view = list.ownerDocument.defaultView;
  if (!scroll || !menu || !view) return;

  let stack: Element | null = null;
  const measure = () => {
    const card = stack?.getBoundingClientRect();
    const room = menu.getBoundingClientRect();
    const overlap =
      card &&
      card.left < room.right &&
      card.right > room.left &&
      card.bottom > room.top
        ? Math.ceil(room.bottom - card.top)
        : 0;
    scroll.style.marginBlockEnd =
      overlap > 0 ? `${overlap + spacing[2]}px` : '';
    const focused = list.ownerDocument.activeElement;
    if (overlap > 0 && focused && list.contains(focused))
      focused.scrollIntoView({ block: 'nearest' });
  };
  const resize = createFrameResizeObserver(view, measure);
  const connect = () => {
    const host = portals.querySelector(':scope > [data-toast-host="bottom"]');
    if (host) changes.observe(host, { childList: true, subtree: true });
    const next = host?.querySelector('[data-kind="space-return"]') ?? null;
    if (next === stack) return;
    stack = next;
    resize?.disconnect();
    if (host && stack) {
      resize?.observe(menu);
      resize?.observe(host);
      resize?.observe(stack);
      resize?.observe(portals);
    }
    measure();
  };
  const changes = new MutationObserver(connect);
  changes.observe(portals, { childList: true });
  connect();
  return () => {
    changes.disconnect();
    resize?.disconnect();
    scroll.style.marginBlockEnd = '';
  };
}

function useMenuReturnSpace() {
  const active = useScreenActive();
  const portal = useContainedPortalHost();
  const [list, setList] = createSignal<HTMLUListElement>();
  createSteadyEffect(
    () => ({ list: active() ? list() : undefined, portal: portal() }),
    ({ list, portal }) =>
      list && watchReturnSpace(list, portal ?? list.ownerDocument.body)
  );
  return setList;
}
