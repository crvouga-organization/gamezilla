import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Badge } from '@platform/ui-client/badge';
import { Button } from '@platform/ui-client/button';
import { ChipGroup } from '@platform/ui-client/chip-group';
import { IconButton } from '@platform/ui-client/icon-button';
import {
  EllipsisIcon,
  PlayIcon,
  SlidersHorizontalIcon,
} from '@platform/ui-client/icons';
import { ScreenKeyContext } from '@platform/ui-client/scroll';
import { P } from '@platform/ui-client/text';
import { useLayoutMode } from '@platform/ui-client/use-layout-mode';
import type { Topic } from '@platform/ui-semantic-client/semantic-section';
import { Alerts } from '@platform/ui-semantic-client/semantic-state';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { componentId } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { createMemo, createUniqueId, Show } from 'solid-js';
import { GameCountdown } from '../game-countdown';

export type GameReturnScope = 'application' | 'space' | 'matchmaking';
type Rival = {
  name: string;
  profile: JSX.Element;
  myTurn: boolean;
  game: string;
  clock:
    | { pace: 'daily'; lastMove: string | null; figures: string | null }
    | { pace: 'live'; timeControl: string };
};
type ReturnRequest = {
  scope: GameReturnScope;
  required: boolean;
  onReturn: () => void;
  testId?: string;
} & ({ kind: 'custom'; rival?: never } | { kind: 'matched'; rival?: Rival });

function useResumeMessage(props: ReturnRequest) {
  const { t } = useLingui();
  const title = () => {
    const rival = props.rival;
    if (rival)
      return rival.name ? t`${rival.game} with ${rival.name}` : rival.game;
    if (props.required)
      return props.kind === 'custom'
        ? t`Finish your game first`
        : t`Finish your matched game first`;
    return props.kind === 'custom'
      ? t`Your game is under way`
      : t`Your matched game is waiting for you`;
  };
  const turn = () => {
    const rival = props.rival;
    if (!rival) return '';
    if (rival.myTurn) return t`Your move`;
    return rival.name ? t`Waiting for ${rival.name}` : '';
  };
  const description = () => {
    const rival = props.rival;
    if (!rival) return '';
    const clock = rival.clock;
    return [
      clock.pace === 'daily' ? clock.figures : clock.timeControl,
      clock.pace === 'daily' &&
        clock.lastMove &&
        t`Last move: ${clock.lastMove}`,
      props.required && t`Finish your matched game first`,
    ]
      .filter(Boolean)
      .join(' · ');
  };
  return {
    title,
    turn,
    description,
    action: (compact = false) => {
      if (props.kind === 'custom') return t`Return to your game`;
      return compact && props.scope === 'matchmaking'
        ? t`Return to your match`
        : t`Return to your matched game`;
    },
  };
}

/** Resume the active game with the opponent, clock and available return action. */
export function ResumeGame(props: ReturnRequest): JSX.Element {
  const offer = () => resumeOffer(props);
  return (
    <Show when={props.scope === 'space'} fallback={offer()}>
      <Alerts scope="turn" lifetime="event">
        {offer()}
      </Alerts>
    </Show>
  );
}

function commandDataSet(
  testId: string | undefined
): ComponentDataSet | undefined {
  return testId === undefined ? undefined : { testid: `${testId}-go` };
}

function resumeOffer(props: ReturnRequest): JSX.Element {
  const words = useResumeMessage(props);
  const mode = useLayoutMode();
  const inline = (): boolean => props.scope !== 'application';
  const row = (): boolean => !inline() && mode() === 'wide';
  const command = (): JSX.Element => (
    <Button
      title={words.action(mode() === 'compact')}
      aria-label={words.action()}
      onClick={() => props.onReturn()}
      startIcon={<PlayIcon size="sm" />}
      intent="primary"
      variant="solid"
      size={row() ? 'sm' : inline() ? 'lg' : 'md'}
      fullWidth={!row()}
      dataSet={commandDataSet(props.testId)}
    />
  );
  return (
    <div
      class={[
        'box w-full self-stretch bg-surface border border-border gap-ui-md p-ui-md',
        {
          'flex-row items-center min-h-18': row(),
          'flex-col items-stretch': !row(),
          'rounded-card': inline() || mode() === 'wide',
          'rounded-none': !inline() && mode() !== 'wide',
        },
      ]}
      role="region"
      aria-label={words.title()}
      aria-live="polite"
      data-testid={props.testId}
      data-kind={props.kind}
      data-scope={props.scope}
      data-placement={inline() ? 'inline' : 'dock'}
      data-layout={mode()}
      data-component={componentId('ReturnToGame')}
    >
      <div class="box flex-row items-center gap-ui-md grow shrink min-w-0">
        {props.rival?.profile}
        <div class="box flex-col grow shrink min-w-0">
          <Show when={words.turn()}>
            {(turn) => <Badge size="sm" intent="neutral" label={turn()} />}
          </Show>
          <P variant="label" lines={2}>
            {words.title()}
          </P>
          <Show when={words.description()}>
            {(caption) => (
              <P variant="caption" tone="secondary">
                {caption()}
              </P>
            )}
          </Show>
        </div>
      </div>
      {command()}
    </div>
  );
}

/** Mount once above list/detail switches. Fresh visits and other games start at the top. */
export function GameListVisit(props: {
  gameId: string;
  children: JSX.Element;
}): JSX.Element {
  const visit = createUniqueId();
  return (
    <ScreenKeyContext value={() => JSON.stringify([visit, props.gameId])}>
      {props.children}
    </ScreenKeyContext>
  );
}

/** Opens the separate list of destinations. The label names the icon and its tooltip. */
export function GameListMenu(props: {
  label: string;
  open: () => void;
  testId: string;
}): JSX.Element {
  return (
    <IconButton
      label={props.label}
      onClick={props.open}
      dataSet={{ testid: props.testId }}
    >
      <EllipsisIcon size="md" />
    </IconButton>
  );
}

/** Keep optional filtering next to the search field, above lists of any length. */
export function GameListSearch(props: {
  children: JSX.Element;
  available: boolean;
  expanded: boolean;
  active: boolean;
  label: string;
  toggle: () => void;
  testId: string;
}): JSX.Element {
  return (
    <div class="box flex-row items-end gap-ui-sm">
      <div class="box grow shrink min-w-0">{props.children}</div>
      <Show when={props.available}>
        <div class="box self-end shrink-0">
          <IconButton
            label={props.label}
            size="lg"
            aria-expanded={props.expanded}
            onClick={props.toggle}
            background={props.active || props.expanded ? 'surface' : undefined}
            dataSet={{ testid: props.testId }}
          >
            <SlidersHorizontalIcon size="md" />
          </IconButton>
        </div>
      </Show>
    </div>
  );
}

/** Controlled single-choice filter chips. The parent retains the choice across navigation. */
export function GameListFilter<K extends string>(props: {
  label: string;
  testId: string;
  topics: readonly Topic<K>[];
  additional?: JSX.Element;
  current: K;
  choose: (value: K) => void;
  children: (value: K) => JSX.Element;
}): JSX.Element {
  return (
    <>
      <div class="box flex-row flex-wrap items-center gap-ui-sm pb-ui-sm">
        <ChipGroup<K>
          aria-label={props.label}
          dataSet={{ testid: props.testId }}
          options={props.topics.map(({ value, label, badge, testId }) => ({
            key: value,
            label: badge === undefined ? label : label + ' ' + String(badge),
            testid: testId,
          }))}
          selected={props.current}
          onSelect={props.choose}
        />
        {props.additional}
      </div>
      {props.children(props.current)}
    </>
  );
}

export type Absence = {
  readonly who: 'opponent' | 'viewer';
  readonly brings: 'win' | 'draw' | 'either' | 'forfeit';
  readonly name: string;
};

type AbsenceWords = { readonly waiting: string; readonly due: string };

function useAbsenceWords(): (absence: Absence) => AbsenceWords {
  const { t } = useLingui();
  const ofViewer = (name: string): Record<Absence['brings'], AbsenceWords> => ({
    win: {
      waiting: t`Offline. ${name} may claim the win in`,
      due: t`Offline. ${name} may claim the win now.`,
    },
    draw: {
      waiting: t`Offline. ${name} may claim a draw in`,
      due: t`Offline. ${name} may claim a draw now.`,
    },
    either: {
      waiting: t`Offline. ${name} may claim the win or a draw in`,
      due: t`Offline. ${name} may claim the win or a draw now.`,
    },
    forfeit: { waiting: t`Offline. ${name} wins in`, due: t`Checking result…` },
  });
  const ofOpponent = (
    name: string
  ): Record<Absence['brings'], AbsenceWords> => ({
    win: {
      waiting: t`${name} is away. You may claim the win in`,
      due: t`${name} is away. You may claim the win.`,
    },
    draw: {
      waiting: t`${name} is away. You may claim a draw in`,
      due: t`${name} is away. You may claim a draw.`,
    },
    either: {
      waiting: t`${name} is away. You may claim the win or a draw in`,
      due: t`${name} is away. You may claim the win or a draw.`,
    },
    forfeit: {
      waiting: t`${name} is away. You win in`,
      due: t`Checking result…`,
    },
  });
  return ({ who, brings, name }) =>
    (who === 'viewer' ? ofViewer(name) : ofOpponent(name))[brings];
}

/** Count down to what an absence brings, in one line that keeps its size. */
export function AbsenceWait(props: {
  absence: Absence;
  deadline: number;
  pausedAt?: number | null;
}) {
  const wordsFor = useAbsenceWords();
  const words = createMemo(() => wordsFor(props.absence));
  return (
    <GameCountdown
      unit="clock"
      deadline={props.deadline}
      pausedAt={props.pausedAt ?? null}
      label={words().waiting}
      expiredLabel={words().due}
      labelRoom={[words().waiting, words().due]}
      dataSet={{ testid: 'game-absence-countdown' }}
    />
  );
}

/** The same absence for a listener, said once and again when the wait ends. */
export function AbsenceNews(props: { absence: Absence; due: boolean }) {
  const wordsFor = useAbsenceWords();
  return (
    <Supplement purpose="description">
      <Show
        when={props.due}
        fallback={
          <Trans>
            {wordsFor(props.absence).waiting} a minute or less, when the
            countdown ends.
          </Trans>
        }
      >
        {wordsFor(props.absence).due}
      </Show>
    </Supplement>
  );
}
