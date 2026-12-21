import { GameTile, gameMotif } from '@pkgs/game-ui-client-ts/game-tile';
import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Badge } from '@pkgs/ui-root-client-ts/badge';
import { useStageReady } from '@pkgs/ui-root-client-ts/screen-slot';
import { Spinner } from '@pkgs/ui-root-client-ts/spinner';
import { StatusDot } from '@pkgs/ui-root-client-ts/status-dot';
import { SwapText } from '@pkgs/ui-root-client-ts/text';
import { useUiCue } from '@pkgs/ui-root-client-ts/theme-context';
import { useLayoutMode } from '@pkgs/ui-root-client-ts/use-layout-mode';
import { VisuallyHidden } from '@pkgs/ui-root-client-ts/visually-hidden';
import type { ComponentDataSet } from '@pkgs/ui-root-shared-ts/component-id';
import { dataAttrs } from '@pkgs/ui-root-shared-ts/component-id';
import { useSpaceSessionStatus } from '@pkgs/ui-semantic-client-ts/semantic-session';
import type { JSX } from '@solidjs/web';
import { Button as SdkButton } from '@ui-sdk/solid/button';
import { createMemo, For, Match, Show, Switch, untrack } from 'solid-js';
import {
  type SpaceGameFit,
  spaceGameFit,
  spaceGameFitDimmed,
  spaceGameFitWithBots,
} from '../space-game-fit';

import type { SpaceGame, SpaceViewerCan } from '../space-types';
import styles from './space-launcher.module.css';

export type SpaceLauncherAction = {
  readonly key: string;
  readonly gameKey: string;
  readonly screen: string;
  readonly title: string;
  readonly caption?: string | undefined;
  readonly testId?: string | undefined;
};

export type SpaceLauncherPerson = {
  readonly id: string;
  readonly name: string;
  readonly you?: boolean | undefined;
  readonly host?: boolean | undefined;
  readonly active: boolean;
};

export type SpaceLauncherProps = {
  /** The host already painted its navigation before mounting the launcher. */
  controlsPainted?: boolean;
  /** Who may choose picks; everyone else suggests or watches. */
  can: SpaceViewerCan;
  /** The host's name, in a guest's status line and the host's tile. */
  hostName: string;
  /** How many people are in the space, for each game's fit. */
  present: number;
  /** People currently in the space and whether each is active or idle. */
  people?: readonly SpaceLauncherPerson[] | undefined;
  /** Opens the full People sheet for the space. */
  onMembers?: (() => void) | undefined;
  /** Every game, one tile each, in the order given. */
  games: readonly SpaceLauncherGame[];
  /** A guest sees the tile the host is on (its `key`). */
  lookingAt?: string | undefined;
  /** Start preparing a requested game before the click commits. */
  onPrepare?: ((key: string) => void) | undefined;
  /** The host picked a game: open its setup. */
  onChoose?: ((key: string) => void) | undefined;
  /** Recommended one-click shortcuts into game modes, shown to the host. */
  quickActions?: readonly SpaceLauncherAction[] | undefined;
  /** The host picked a quick action: jump straight to that game screen. */
  onAction?: ((action: SpaceLauncherAction) => void) | undefined;
  /** The tile or shortcut tapped and on its way open (its `key`), marked busy. */
  opening?: string | undefined;
  /**
   * A guest suggested a game to the host. Unset where guests cannot
   * suggest: their tiles only show, and no line offers it.
   */
  onSuggest?: ((key: string) => void) | undefined;
  /** `data-testid`s for harness bindings. */
  testIds?:
    | {
        status?: string | undefined;
        presence?: string | undefined;
        quickActions?: string | undefined;
      }
    | undefined;
  dataSet?: ComponentDataSet | undefined;
};

function useCopy(props: SpaceLauncherProps) {
  const { t } = useLingui();
  const session = useSpaceSessionStatus();
  const host = () => props.can.chooseGame;
  const suggests = () => props.onSuggest !== undefined;
  const choosing = () =>
    props.hostName === ''
      ? t`The host is choosing a game`
      : t`${props.hostName} is choosing a game`;
  const picking = () => t`Pick a game`;
  const guestHint = () =>
    suggests()
      ? t`You'll join as soon as it starts. Tap a game to suggest it.`
      : t`You'll join as soon as it starts.`;
  const guestFoot = () =>
    suggests()
      ? t`Only the host starts a game. Dimmed games don't fit ${props.present} players.`
      : t`Only the host starts a game.`;
  return {
    status: () => {
      if (session?.paused) return t`Waiting to reconnect`;
      if (session?.following && host()) return t`Watching game selection`;
      return host() ? picking() : choosing();
    },
    hint: () => {
      if (host()) return undefined;
      if (session?.paused)
        return t`Game choices will update when the space reconnects.`;
      if (session?.following)
        return t`The game will appear here when it starts.`;
      return guestHint();
    },
    showPresence: () =>
      session?.paused !== true && (props.people?.length ?? 0) > 0,
    showActions: host,
    section: () => (host() || !suggests() ? t`Games` : t`Suggest a game`),
    quickActions: () => t`Quick actions`,
    foot: () => (host() ? '' : guestFoot()),
  };
}

function fitFor(
  addsBots: boolean
): (players: SpaceLauncherGame['players'], present: number) => SpaceGameFit {
  return addsBots ? spaceGameFitWithBots : spaceGameFit;
}

const FIT_ORDER: Readonly<Record<SpaceGameFit['kind'], number>> = {
  fits: 0,
  bots: 1,
  tooMany: 2,
  solo: 3,
  needs: 4,
};

function orderedGames(
  games: readonly SpaceLauncherGame[],
  present: number,
  addsBots: boolean
): SpaceLauncherGame[] {
  const rank = (game: SpaceLauncherGame): number =>
    FIT_ORDER[fitFor(addsBots)(game.players, present).kind];
  return [...games].sort((a, b) => rank(a) - rank(b));
}

/**
 * `SpaceLauncher` -- the stage while the host chooses a game: a status
 * line, then a responsive grid of game icons with centered labels.
 * It looks the same for every game, so it is not a template; modes,
 * variants and head counts live in each game's own setup.
 *
 * Tiles expose their fit to assistive technology (`Needs 4`, `Solo`); a game
 * too few people are here for is dimmed. With more people than a game
 * seats, the rest watch. `can` decides the rest:
 *
 * - `can.chooseGame`: tiles are selectable (`onChoose`); a guest's suggestion is
 *   marked on its tile (`ana suggested`); when bots can fill seats the tile
 *   says so (`4 · add 2 bots`).
 * - otherwise: tapping suggests (`onSuggest`); the tile the host is on
 *   (`lookingAt`) is ringed and says `bob is looking`; the guest's own
 *   suggestion reads `You suggested` and is pressed. Without `onSuggest`
 *   a guest's tiles only show.
 */
export function SpaceLauncher(props: SpaceLauncherProps): JSX.Element {
  const copy = useCopy(props);
  const artwork = useStageReady('after-controls');
  const Actions = () => (
    <Show when={copy.showActions()}>
      <SpaceLauncherActionSection
        artwork={artwork()}
        title={copy.quickActions()}
        actions={props.quickActions ?? []}
        opening={props.opening}
        onPrepare={props.onPrepare}
        onAction={props.onAction}
        testId={props.testIds?.quickActions}
      />
    </Show>
  );
  const mode = useLayoutMode();
  return (
    <div
      class={styles['stage']}
      data-layout={mode()}
      {...dataAttrs({ component: 'SpaceLauncher', ...props.dataSet })}
    >
      <section class={styles['status']}>
        <h2
          class={`text textTitle ${props.can.chooseGame ? '' : styles['namedTitle']}`}
          data-testid={props.testIds?.status}
        >
          <SwapText>{copy.status()}</SwapText>
        </h2>
        <Show when={copy.hint()} keyed>
          {(hint) => (
            <p class={`text textBody ${styles['muted']} ${styles['hint']}`}>
              <Show when={!props.can.chooseGame}>
                <Spinner size="sm" decorative />
              </Show>
              <span>{hint}</span>
            </p>
          )}
        </Show>
      </section>
      <Show when={copy.showPresence()}>
        <SpaceLauncherPresenceSection
          people={props.people ?? []}
          onMembers={props.onMembers}
          testId={props.testIds?.presence}
        />
      </Show>
      <Actions />
      <Show when={props.controlsPainted === true || artwork()}>
        <SpaceLauncherGamesSection
          launcher={props}
          artwork={artwork()}
          label={copy.section()}
          foot={copy.foot()}
        />
      </Show>
    </div>
  );
}

const MAX_VISIBLE_PEOPLE = 6;

function SpaceLauncherPresenceChips(props: {
  readonly people: readonly SpaceLauncherPerson[];
}): JSX.Element {
  const { t } = useLingui();
  const visible = () => props.people.slice(0, MAX_VISIBLE_PEOPLE);
  const extra = () => Math.max(0, props.people.length - MAX_VISIBLE_PEOPLE);
  const labelOf = (person: SpaceLauncherPerson): string => {
    if (person.you === true) return t`You`;
    const trimmed = person.name.trim();
    return trimmed === '' ? t`Guest` : trimmed;
  };
  return (
    <>
      <For each={visible()}>
        {(person) => (
          <span
            class={styles['personChip']}
            data-member={person.id}
            data-activity={person.active ? 'active' : 'idle'}
          >
            <StatusDot
              status={person.active ? 'online' : 'warning'}
              size="sm"
            />
            <span class={`text textLabel ${styles['personName']}`}>
              {labelOf(person)}
            </span>
            <span class={`text textCaption ${styles['personState']}`}>
              {person.active ? t`Active` : t`Idle`}
            </span>
          </span>
        )}
      </For>
      <Show when={extra() > 0}>
        {(() => {
          const count = extra();
          return (
            <span class={`text textCaption ${styles['personOverflow']}`}>
              {t`+${count} more`}
            </span>
          );
        })()}
      </Show>
    </>
  );
}

function SpaceLauncherPresenceSection(props: {
  readonly people: readonly SpaceLauncherPerson[];
  readonly onMembers?: (() => void) | undefined;
  readonly testId?: string | undefined;
}): JSX.Element {
  const { t } = useLingui();
  const cue = useUiCue();
  return (
    <section
      class={styles['presenceSection']}
      aria-label={t`In this space`}
      data-testid={props.testId}
    >
      <Show
        when={props.onMembers}
        keyed
        fallback={
          <div class={styles['presenceList']}>
            <SpaceLauncherPresenceChips people={props.people} />
          </div>
        }
      >
        {(openMembers) => (
          <SdkButton
            type="button"
            class={styles['presenceButton']}
            onClick={() => {
              cue('press-secondary');
              openMembers();
            }}
          >
            <VisuallyHidden>{`${t`In this space`}: `}</VisuallyHidden>
            <SpaceLauncherPresenceChips people={props.people} />
          </SdkButton>
        )}
      </Show>
    </section>
  );
}

function ActionCard(props: {
  readonly artwork: boolean;
  readonly action: SpaceLauncherAction;
  readonly opening: boolean;
  readonly onPrepare?: ((key: string) => void) | undefined;
  readonly onAction?: ((action: SpaceLauncherAction) => void) | undefined;
}): JSX.Element {
  const cue = useUiCue();
  return (
    <SdkButton
      type="button"
      class={styles['actionCard']}
      data-testid={props.action.testId}
      onPointerDown={() => props.onPrepare?.(props.action.gameKey)}
      onFocus={() => props.onPrepare?.(props.action.gameKey)}
      aria-disabled={props.onAction === undefined ? 'true' : undefined}
      aria-busy={props.opening ? 'true' : undefined}
      onClick={() => {
        if (props.onAction === undefined) return;
        cue('press');
        props.onAction(props.action);
      }}
    >
      <span class={styles['actionArt']}>
        <Show when={props.artwork}>
          <GameTile motif={gameMotif(props.action.gameKey)} size="cover" />
        </Show>
      </span>
      <span class={styles['actionWords']}>
        <span class={`text textLabel ${styles['actionTitle']}`}>
          {props.action.title}
        </span>
        <Show when={props.action.caption}>
          {(caption) => (
            <span class={`text textCaption ${styles['actionCaption']}`}>
              {caption()}
            </span>
          )}
        </Show>
      </span>
    </SdkButton>
  );
}

function holdPlaces<T extends { readonly key: string }>(
  previous: readonly T[],
  next: readonly T[]
): readonly T[] {
  const slots = new Map(previous.map((item, index) => [item.key, index]));
  const held = new Map<number, T>();
  const free: T[] = [];
  for (const item of next) {
    const slot = slots.get(item.key);
    if (slot === undefined || slot >= next.length) free.push(item);
    else held.set(slot, item);
  }
  const newcomers = free.values();
  return next.map(
    (item, index) => held.get(index) ?? newcomers.next().value ?? item
  );
}

function SpaceLauncherActionSection(props: {
  readonly artwork: boolean;
  readonly title: string;
  readonly actions: readonly SpaceLauncherAction[];
  readonly opening: string | undefined;
  readonly onPrepare?: ((key: string) => void) | undefined;
  readonly onAction?: ((action: SpaceLauncherAction) => void) | undefined;
  readonly testId?: string | undefined;
}): JSX.Element {
  const actions = createMemo((previous: readonly SpaceLauncherAction[] = []) =>
    holdPlaces(previous, props.actions)
  );
  return (
    <Show when={props.actions.length > 0}>
      <section
        class={styles['actionsSection']}
        aria-label={props.title}
        data-testid={props.testId}
      >
        <h3 class={`text textSectionLabel ${styles['actionsHeader']}`}>
          {props.title}
        </h3>
        <div class={styles['actionsGrid']}>
          <For each={actions()} keyed={(action) => action.key}>
            {(action) => (
              <ActionCard
                action={action()}
                artwork={props.artwork}
                opening={props.opening === action().key}
                onPrepare={props.onPrepare}
                onAction={props.onAction}
              />
            )}
          </For>
        </div>
      </section>
    </Show>
  );
}

function viewerAddsBots(
  can: SpaceViewerCan,
  onSuggest: SpaceLauncherProps['onSuggest']
): boolean {
  return can.chooseGame || can.setUpGame || onSuggest === undefined;
}

function SpaceLauncherGamesSection(props: {
  readonly launcher: SpaceLauncherProps;
  readonly artwork: boolean;
  readonly label: string;
  readonly foot: string;
}): JSX.Element {
  const press = (key: string): (() => void) | undefined => {
    const pressed = props.launcher.can.chooseGame
      ? props.launcher.onChoose
      : props.launcher.onSuggest;
    return pressed === undefined ? undefined : () => pressed(key);
  };
  const shelf = untrack(() =>
    orderedGames(
      props.launcher.games,
      props.launcher.present,
      viewerAddsBots(props.launcher.can, props.launcher.onSuggest)
    ).map((game) => game.key)
  );
  const placeOf = (game: SpaceLauncherGame): number => {
    const place = shelf.indexOf(game.key);
    return place === -1 ? shelf.length : place;
  };
  const games = createMemo(() =>
    [...props.launcher.games].sort((a, b) => placeOf(a) - placeOf(b))
  );
  return (
    <section class={styles['games']} aria-label={props.label}>
      <h3 class={`text textHeading ${styles['actionsHeader']}`}>
        {props.label}
      </h3>
      <div class={styles['grid']}>
        <For each={games()}>
          {(game) => (
            <SpaceLauncherTile
              game={game}
              artwork={props.artwork}
              can={props.launcher.can}
              present={props.launcher.present}
              hostName={props.launcher.hostName}
              looking={
                !props.launcher.can.chooseGame &&
                props.launcher.lookingAt === game.key
              }
              opening={props.launcher.opening === game.key}
              onPrepare={props.launcher.onPrepare}
              onPress={press(game.key)}
            />
          )}
        </For>
      </div>
      <Show when={props.launcher.games.length > 0 && props.foot !== ''}>
        <p class={`text textCaption ${styles['foot']}`}>
          <SwapText>{props.foot}</SwapText>
        </p>
      </Show>
    </section>
  );
}

export type SpaceLauncherGame = Pick<SpaceGame, 'key' | 'name' | 'players'> & {
  suggestedBy?: { name: string; you?: boolean | undefined } | undefined;
  testId?: string | undefined;
};

export function useFitWords(): (
  fit: SpaceGameFit,
  present?: number,
  guest?: boolean
) => string {
  const { t } = useLingui();
  const counts = (values: readonly number[]): string => {
    const first = values[0] ?? 1;
    const last = values.at(-1) ?? first;
    if (values.length === 1) {
      return first === 1 ? t`Solo` : t`${first} players`;
    }
    if (last - first === values.length - 1) return t`${first}–${last} players`;
    if (values.length === 2) return t`${first} or ${last}`;
    return t`${values.join(', ')} players`;
  };
  const playersAndBots = (present: number, bots: number): string => {
    if (present === 1)
      return bots === 1 ? t`1 player + 1 bot` : t`1 player + ${bots} bots`;
    return bots === 1
      ? t`${present} players + 1 bot`
      : t`${present} players + ${bots} bots`;
  };
  const watch = (n: number): string => t`${n} watching`;
  return (fit, present, guest) => {
    if (fit.kind === 'fits') return counts(fit.counts);
    if (fit.kind === 'solo')
      return present === undefined || present < 2
        ? t`Solo`
        : t`Solo · ${watch(present - 1)}`;
    if (fit.kind === 'tooMany')
      return present === undefined
        ? t`Up to ${fit.max}`
        : t`${fit.max} players · ${watch(present - fit.max)}`;
    if (fit.kind === 'needs') return t`Needs ${fit.target}`;
    if (guest === true || present === undefined)
      return t`${fit.target} players`;
    return playersAndBots(present, fit.bots);
  };
}

function TileMark(props: {
  game: SpaceLauncherGame;
  fit: SpaceGameFit;
  present: number;
  guest: boolean;
  looking: boolean;
  hostName: string;
}): JSX.Element {
  const { t } = useLingui();
  const fitWords = useFitWords();
  return (
    <Switch
      fallback={
        <span class={`text textCaption ${styles['fit']}`}>
          {fitWords(props.fit, props.present, props.guest)}
        </span>
      }
    >
      <Match when={props.looking}>
        <span class={`text textLabel ${styles['looking']}`}>
          {t`${props.hostName} is looking`}
        </span>
      </Match>
      <Match when={props.game.suggestedBy}>
        {(by) => (
          <Badge
            size="sm"
            intent="brand"
            tone="subtle"
            label={
              by().you === true ? t`You suggested` : t`${by().name} suggested`
            }
          />
        )}
      </Match>
    </Switch>
  );
}

function useCuedPress(press: () => (() => void) | undefined): () => void {
  const cue = useUiCue();
  return () => {
    const run = press();
    if (run === undefined) return;
    cue('press');
    run();
  };
}

type SpaceLauncherTileProps = {
  artwork?: boolean;
  game: SpaceLauncherGame;
  can: SpaceViewerCan;
  present: number;
  hostName: string;
  /** The host is on this tile (shown to a guest). */
  looking: boolean;
  /** Tapped and on its way open: marked busy until the screen shows. */
  opening: boolean;
  onPrepare?: ((key: string) => void) | undefined;
  /** Pressing does something for this viewer: unset, the tile only shows. */
  onPress: (() => void) | undefined;
};

/**
 * One launcher card: the game's board as its face, then its name and one
 * line under it (its fit with the room, a suggestion, or where the host
 * is). A game too few people are here for is dimmed and says why. The host
 * can still pick it (its own choices find or invite the players); a guest
 * cannot suggest it.
 */
export function SpaceLauncherTile(props: SpaceLauncherTileProps): JSX.Element {
  const watching = () => !props.can.chooseGame && props.onPress === undefined;
  const fit = () =>
    fitFor(viewerAddsBots(props.can, props.onPress))(
      props.game.players,
      props.present
    );
  const dimmed = () => !watching() && spaceGameFitDimmed(fit());
  const pressed = () =>
    props.game.suggestedBy?.you === true ? 'true' : 'false';
  const press = () => {
    if (!props.can.chooseGame && dimmed()) return undefined;
    return props.onPress;
  };
  const onClick = useCuedPress(press);
  return (
    <SdkButton
      type="button"
      class={styles['tile']}
      data-game={props.game.key}
      data-testid={props.game.testId}
      data-dimmed={String(dimmed())}
      data-looking={String(props.looking)}
      aria-disabled={press() === undefined ? 'true' : undefined}
      aria-busy={props.opening ? 'true' : undefined}
      aria-pressed={props.can.chooseGame ? undefined : pressed()}
      onPointerDown={() => props.onPrepare?.(props.game.key)}
      onFocus={() => props.onPrepare?.(props.game.key)}
      onClick={onClick}
    >
      <span class={styles['art']}>
        <Show when={props.artwork !== false}>
          <GameTile motif={gameMotif(props.game.key)} size="cover" />
        </Show>
      </span>
      <span class={styles['words']}>
        <span class={`text textLabel ${styles['name']}`}>
          {props.game.name}
        </span>
        <span class={styles['mark']}>
          <TileMark
            game={props.game}
            fit={fit()}
            present={props.present}
            guest={!props.can.chooseGame && !watching()}
            looking={props.looking}
            hostName={props.hostName}
          />
        </span>
      </span>
    </SdkButton>
  );
}
