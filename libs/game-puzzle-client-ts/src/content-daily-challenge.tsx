import type { PackIndex } from '@libs/game-puzzle-shared-ts/pack-progress';
import { useContentText } from '@libs/moderation-client-ts/use-content-text';
import { useContentGame } from '@libs/puzzle-draft-client-ts/game-context';
import { useContentLibraryState } from '@libs/puzzle-draft-client-ts/library-context';
import { useHasSpaceRoomSession } from '@libs/spaces-client-ts/space-room-context';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { defineContext } from '@pkgs/solid-context-client-ts/define-context';
import { useTurnGames } from '@pkgs/turn-game-client-ts/turn-games-context';
import { isTurnRules } from '@pkgs/turn-game-shared-ts/game-rules';
import { Publication } from '@pkgs/ui-records-client-ts/library';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import { Collection } from '@pkgs/ui-semantic-client-ts/semantic-collection';
import { Phrase } from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Failure, Loading } from '@pkgs/ui-semantic-client-ts/semantic-state';
import type { JSX } from '@solidjs/web';
import {
  createEffect,
  createMemo,
  createSignal,
  Show,
  untrack,
} from 'solid-js';
import {
  DAY_MS,
  type DailyPuzzle,
  dailyPackProgress,
  dailyPackPuzzle,
} from './content-daily-puzzle';
import {
  ContentPackPracticeRow,
  type PackPracticeReview,
  usePackPractice,
} from './content-pack-practice-view';
import type { PuzzlePacksHomeScreenViewProps } from './puzzle-packs-home-screen-view';
import type { ContentPlay } from './use-content-play';
import { useDailyCountdown } from './use-visible-utc-day';

const LibraryPlayer = defineContext<
  ContentPlay & { packIndex: () => PackIndex }
>('LibraryPlayer');
export const LibraryPlayerProvider = LibraryPlayer.Provider;

type Preview = Pick<PuzzlePacksHomeScreenViewProps, 'renderPreview'>;

function useDailyRules(allowed: () => boolean) {
  const game = useContentGame();
  const games = useHasSpaceRoomSession() ? useTurnGames() : undefined;
  const prepare = createMemo(() => {
    if (!allowed()) return undefined;
    const rules = games?.games.find(
      (entry) => entry.rules.id === game.id
    )?.rules;
    return rules && isTurnRules(rules) ? rules.prepare : undefined;
  });
  const [attempt, retry] = createSignal(0);
  const [status, setStatus] = createSignal<'loading' | 'ready' | 'failed'>(
    'loading'
  );
  createEffect(
    () => [prepare(), attempt()] as const,
    ([load]) => {
      if (!load) return;
      let active = true;
      setStatus('loading');
      void load().then(
        () => {
          if (active) setStatus('ready');
        },
        () => {
          if (active) setStatus('failed');
        }
      );
      return () => {
        active = false;
      };
    }
  );
  return {
    status: () => (prepare() ? status() : 'ready'),
    retry: () => retry((n) => n + 1),
  };
}

function ChallengeRows(
  props: Preview & {
    readonly daily: DailyPuzzle | null;
    readonly practice: PackPracticeReview | null;
    readonly minutesLeft: number | null;
    readonly player: ContentPlay;
  }
): JSX.Element {
  return (
    <Show when={props.daily !== null || props.practice !== null}>
      <Collection
        scope="sequence"
        dataSet={{ testid: 'content-pack-challenges' }}
      >
        <Show when={props.daily}>
          {(pick) => (
            <DailyCard
              pick={pick()}
              minutesLeft={props.minutesLeft}
              player={props.player}
              renderPreview={props.renderPreview}
            />
          )}
        </Show>
        <Show when={props.practice}>
          {(review) => (
            <ContentPackPracticeRow
              review={review()}
              player={props.player}
              renderPreview={props.renderPreview}
            />
          )}
        </Show>
      </Collection>
    </Show>
  );
}

function ContentPackChallengesReady(
  props: Preview & {
    readonly player: ContentPlay & { packIndex: () => PackIndex };
    children?: JSX.Element;
    packs?: JSX.Element;
  }
): JSX.Element {
  const { t } = useLingui();
  const game = useContentGame();
  const data = useContentLibraryState();
  const { day, minutesLeft } = useDailyCountdown();
  const player = untrack(() => props.player);
  const rules = useDailyRules(() => day() !== null && player.allowed());
  const readyDay = createMemo(() =>
    player.allowed() && rules.status() === 'ready' ? day() : null
  );
  const daily = createMemo(() => {
    const today = readyDay();
    return today !== null
      ? dailyPackPuzzle(data.content(), game.id, game.content, today * DAY_MS)
      : null;
  });
  const practice = usePackPractice({
    player,
    get day() {
      return readyDay();
    },
    get dailyId() {
      return daily()?.puzzle.id;
    },
  });
  return (
    <Show
      when={rules.status() !== 'loading'}
      fallback={<Loading scope="section" />}
    >
      {props.children}
      <Show when={rules.status() === 'failed'}>
        <Failure
          scope="section"
          title={t`Daily challenge unavailable`}
          body={t`The game could not finish loading. Try again.`}
          retry={{ onClick: rules.retry }}
        />
      </Show>
      <ChallengeRows
        daily={daily()}
        practice={practice()}
        minutesLeft={minutesLeft()}
        player={player}
        renderPreview={props.renderPreview}
      />
      {props.packs}
    </Show>
  );
}

export function ContentPackChallenges(
  props: Preview & { children?: JSX.Element; packs?: JSX.Element }
): JSX.Element {
  const player = LibraryPlayer.useOptional();
  return (
    <Show
      when={player}
      keyed
      fallback={
        <>
          {props.children}
          {props.packs}
        </>
      }
    >
      {(activePlayer) => (
        <ContentPackChallengesReady
          player={activePlayer}
          renderPreview={props.renderPreview}
          packs={props.packs}
        >
          {props.children}
        </ContentPackChallengesReady>
      )}
    </Show>
  );
}

type DailyCardProps = Preview & {
  readonly pick: DailyPuzzle;
  readonly minutesLeft: number | null;
  readonly player: ContentPlay;
};

function useNextChallengeLabel() {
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

function DailyProgress(props: {
  readonly title: string;
  readonly progress: ReturnType<typeof dailyPackProgress>;
}) {
  const { t } = useLingui();
  const status = () => {
    const { solved, resume } = props.progress;
    if (solved && resume) return t`Solved · Replay in progress`;
    if (solved) return t`Solved`;
    return resume ? t`In progress` : t`Not started`;
  };
  return (
    <Phrase
      purpose="metadata"
      meaning={props.progress.solved ? 'success' : undefined}
      update="event"
    >
      {props.title} · {status()}
    </Phrase>
  );
}

function DailyCard(props: DailyCardProps): JSX.Element {
  const { t } = useLingui();
  const text = useContentText();
  const game = useContentGame();
  const data = useContentLibraryState();
  const nextChallenge = useNextChallengeLabel();
  const progress = createMemo(() =>
    dailyPackProgress(props.pick, data.content(), data.play(), game.content)
  );
  const details = () =>
    [
      text.title(props.pick.pack),
      props.pick.puzzle.difficulty,
      nextChallenge(props.minutesLeft),
    ]
      .filter(Boolean)
      .join(' · ');
  const label = () => {
    const state = progress();
    if (state.resume) return t`Continue daily challenge`;
    return state.solved ? t`Play again` : t`Play daily challenge`;
  };
  return (
    <Section purpose="preview" dataSet={{ testid: 'content-daily-challenge' }}>
      <Section purpose="setting">
        <Section purpose="record">
          <Publication
            kind="puzzle"
            purpose="candidate"
            preview={props.pick.puzzle.definition}
            renderPreview={props.renderPreview}
          />
          <Section purpose="details">
            <Section purpose="heading">
              <Phrase purpose="listing">
                <Trans>Daily challenge</Trans>
              </Phrase>
              <DailyProgress
                title={text.title(props.pick.puzzle)}
                progress={progress()}
              />
            </Section>
            <Phrase purpose="metadata">{details()}</Phrase>
          </Section>
        </Section>
        <Action
          scope="item"
          purpose="alternative"
          task="play"
          disabled={props.player.starting() !== null}
          label={label()}
          run={() =>
            props.player.play(props.pick.puzzle.id, props.pick.pack.id)
          }
          dataSet={{ testid: 'content-daily-play' }}
        />
      </Section>
    </Section>
  );
}
