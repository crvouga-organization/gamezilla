import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { defineContext } from '@platform/solid-context-client/define-context';
import {
  dailyNumberOf,
  FIRST_DAILY_DAY,
} from '@platform/turn-game-shared/daily-puzzles';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Collection } from '@platform/ui-semantic-client/semantic-collection';
import { Phrase } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Alert } from '@platform/ui-semantic-client/semantic-state';
import type { DailyStanding } from '@product/game-puzzle-daily-shared/daily-results';
import type { PackIndex } from '@product/game-puzzle-shared/puzzle-pack-progress';
import { useContentText } from '@product/moderation-client/use-content-text';
import { useContentGame } from '@product/puzzle-draft-client/game-context';
import { usePuzzlePacksLibraryState } from '@product/puzzle-draft-client/puzzle-packs-library-context';
import { Publication } from '@product/ui-records-client/library';
import type { JSX } from '@solidjs/web';
import { createMemo, Match, Show, Switch } from 'solid-js';
import {
  DailyPuzzleProblem,
  type DailyPuzzleSource,
  useDailyPuzzleLoading,
} from './daily-puzzle-loading';
import { dailyScoreText, dailyStreakText } from './daily-result-text';
import {
  dailyTriesFrom,
  type PuzzlePackDaily,
  puzzlePackDailyPick,
  puzzlePackDailyResumes,
} from './puzzle-pack-daily';
import {
  PuzzlePackPracticeRow,
  usePackPractice,
} from './puzzle-pack-practice-view';
import type { PuzzlePacksHomeScreenViewProps } from './puzzle-packs-home-screen-view';
import type { ContentPlay } from './use-content-play';
import { useDailyRules } from './use-daily-rules';
import { useDailyCountdown } from './use-visible-utc-day';

export type PuzzlePackDailyActions = {
  readonly source?: DailyPuzzleSource;
  readonly standing: (day: number) => DailyStanding;
  readonly share: (standing: DailyStanding) => void;
  readonly openArchive: () => void;
};
type Player = ContentPlay & {
  readonly packIndex: () => PackIndex;
  readonly daily: PuzzlePackDailyActions;
};
const LibraryPlayer = defineContext<Player>('LibraryPlayer');
export const LibraryPlayerProvider = LibraryPlayer.Provider;

type Preview = Pick<PuzzlePacksHomeScreenViewProps, 'renderPreview'>;

type DailySlot = {
  readonly day: number;
  readonly pick: PuzzlePackDaily | null;
};

function DailyRulesFailed(props: {
  readonly onRetry: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Alert severity="error">
        <Trans>
          Daily puzzle unavailable. The game could not finish loading.
        </Trans>
      </Alert>
      <Action
        scope="item"
        purpose="alternative"
        label={t`Retry`}
        run={props.onRetry}
      />
    </>
  );
}

function usePracticeDay(player: Player) {
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const { day, minutesLeft } = useDailyCountdown();
  const rules = useDailyRules(() => day() !== null && player.allowed());
  const readyDay = createMemo(() =>
    player.allowed() && rules.status() === 'ready' ? day() : null
  );
  const daily = createMemo((): DailySlot | null => {
    const today = readyDay();
    if (today === null || game.content.daily === undefined) return null;
    if (dailyNumberOf(today) < 1) return null;
    return {
      day: today,
      pick: puzzlePackDailyPick(data.content(), game.id, game.content, today),
    };
  });
  return { day, minutesLeft, rules, readyDay, daily };
}

export function PuzzlePackDailyView(props: Preview): JSX.Element {
  const player = LibraryPlayer.use();
  const data = usePuzzlePacksLibraryState();
  const { day, minutesLeft, rules, daily } = usePracticeDay(player);
  const reservedDaily = createMemo((): DailySlot | null => {
    if (!player.allowed()) return null;
    const today = day();
    if (today !== null && dailyNumberOf(today) < 1) return null;
    return daily() ?? { day: today ?? FIRST_DAILY_DAY, pick: null };
  });
  const loading =
    player.daily.source &&
    useDailyPuzzleLoading(
      player.daily.source,
      () => (reservedDaily()?.pick === null ? day() : null),
      () =>
        data.isLoading() || data.isFetching() || rules.status() === 'loading'
    );
  return (
    <Switch
      fallback={
        <Alert severity="info">
          <Trans>Daily puzzle unavailable.</Trans>
        </Alert>
      }
    >
      <Match when={rules.status() === 'failed'}>
        <DailyRulesFailed onRetry={rules.retry} />
      </Match>
      <Match when={loading?.issue()} keyed>
        {(issue) => (
          <DailyPuzzleProblem
            issue={issue}
            onRetry={() => {
              if (rules.status() !== 'ready') rules.retry();
              loading?.retry();
            }}
            onArchive={player.daily.openArchive}
          />
        )}
      </Match>
      <Match when={reservedDaily()}>
        {(slot) => (
          <Collection scope="sequence">
            <DailyCard
              slot={slot()}
              minutesLeft={minutesLeft()}
              player={player}
              renderPreview={props.renderPreview}
            />
          </Collection>
        )}
      </Match>
    </Switch>
  );
}

export function PuzzlePackPracticeChoices(
  props: Preview & { children?: JSX.Element }
): JSX.Element {
  const player = LibraryPlayer.useOptional();
  if (!player) return props.children;
  const { readyDay, daily } = usePracticeDay(player);
  const practice = usePackPractice({
    player,
    get day() {
      return readyDay();
    },
    get dailyId() {
      return daily()?.pick?.puzzle.id;
    },
  });
  return (
    <>
      {props.children}
      <Show when={practice()}>
        {(review) => (
          <Collection
            scope="sequence"
            dataSet={{ testid: 'puzzle-pack-practice-choices' }}
          >
            <PuzzlePackPracticeRow
              review={review()}
              player={player}
              renderPreview={props.renderPreview}
            />
          </Collection>
        )}
      </Show>
    </>
  );
}

type DailyCardProps = Preview & {
  readonly slot: DailySlot;
  readonly minutesLeft: number | null;
  readonly player: Player;
};

function useNextPuzzleLabel() {
  const { t } = useLingui();
  return (minutesLeft: number | null): string | null => {
    if (minutesLeft === null) return null;
    const hours = Math.floor(minutesLeft / 60);
    const minutes = minutesLeft % 60;
    if (minutesLeft === 1) return t`Next puzzle within 1 min · 00:00 UTC`;
    if (!hours) return t`Next puzzle in ${minutes} min · 00:00 UTC`;
    if (!minutes) return t`Next puzzle in ${hours} h · 00:00 UTC`;
    return t`Next puzzle in ${hours} h ${minutes} min · 00:00 UTC`;
  };
}

type DailyState = {
  readonly standing: DailyStanding;
  readonly resumes: boolean;
};

function DailyProgress(props: {
  readonly pick: PuzzlePackDaily | null;
  readonly state: DailyState;
}) {
  const { t } = useLingui();
  const text = useContentText();
  const status = () => {
    if (props.pick === null) return t`Getting today's puzzle…`;
    const { standing, resumes } = props.state;
    const title = text.title(props.pick.puzzle);
    if (standing.score !== null)
      return `${title} · ${dailyScoreText(standing.score)}`;
    return resumes ? t`${title} · In progress` : t`${title} · Not played yet`;
  };
  return (
    <Phrase
      purpose="metadata"
      meaning={props.state.standing.score?.solved ? 'success' : undefined}
      update="event"
    >
      {status()}
    </Phrase>
  );
}

function DailyActions(props: {
  readonly slot: DailySlot;
  readonly state: DailyState;
  readonly player: Player;
}): JSX.Element {
  const { t } = useLingui();
  const label = () => {
    const { standing, resumes } = props.state;
    if (standing.score !== null)
      return resumes ? t`Continue practice` : t`Play again`;
    return resumes ? t`Continue daily puzzle` : t`Play daily puzzle`;
  };
  const play = () => {
    const pick = props.slot.pick;
    if (pick !== null)
      props.player.play(pick.puzzle.id, pick.pack.id, dailyTriesFrom(pick.day));
  };
  return (
    <Section purpose="tools">
      <Action
        scope="step"
        purpose="primary"
        task="play"
        disabled={props.slot.pick === null || props.player.starting() !== null}
        label={label()}
        run={play}
        dataSet={{ testid: 'puzzle-pack-daily-play' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Share result`}
        disabled={props.state.standing.score === null}
        run={() => props.player.daily.share(props.state.standing)}
        dataSet={{ testid: 'puzzle-pack-daily-share' }}
      />
      <Action
        scope="item"
        purpose="alternative"
        label={t`Daily Puzzle Archive`}
        run={() => props.player.daily.openArchive()}
        dataSet={{ testid: 'puzzle-pack-daily-archive' }}
      />
    </Section>
  );
}

function DailyCard(props: DailyCardProps): JSX.Element {
  const text = useContentText();
  const game = useContentGame();
  const data = usePuzzlePacksLibraryState();
  const nextPuzzle = useNextPuzzleLabel();
  const state = createMemo((): DailyState => {
    const { day, pick } = props.slot;
    return {
      standing: props.player.daily.standing(day),
      resumes:
        pick !== null &&
        puzzlePackDailyResumes(pick, data.content(), data.play(), game.content),
    };
  });
  const details = () =>
    [
      props.slot.pick && text.title(props.slot.pick.pack),
      props.slot.pick?.puzzle.difficulty,
      nextPuzzle(props.minutesLeft),
    ]
      .filter(Boolean)
      .join(' · ');
  return (
    <Section purpose="preview" dataSet={{ testid: 'puzzle-pack-daily' }}>
      <Section purpose="record">
        <Publication
          kind="puzzle"
          purpose="candidate"
          preview={props.slot.pick?.puzzle.definition}
          renderPreview={props.renderPreview}
        />
        <Section purpose="details">
          <Section purpose="heading">
            <Phrase purpose="listing">
              <Trans>Daily Puzzle No. {state().standing.number}</Trans>
            </Phrase>
            <DailyProgress pick={props.slot.pick} state={state()} />
          </Section>
          <Phrase purpose="metadata" testId="puzzle-pack-daily-details">
            {details() || '\u00a0'}
          </Phrase>
          <Phrase purpose="metadata" testId="puzzle-pack-daily-streak">
            {dailyStreakText(state().standing.game)}
          </Phrase>
        </Section>
      </Section>
      <DailyActions slot={props.slot} state={state()} player={props.player} />
    </Section>
  );
}
