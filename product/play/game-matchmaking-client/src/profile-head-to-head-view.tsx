import { plural } from '@lingui/core/macro';
import { listFormat } from '@platform/intl-format-client/intl-format';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  drawRegion,
  type QueryRegion,
} from '@platform/sync-engine-snapshots-client/query-region';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import type { HeadToHeadScore } from '@product/game-matchmaking-shared/profile-match-queries';
import { headToHeadTotal } from '@product/game-matchmaking-shared/profile-match-standings';
import { Summary } from '@product/ui-records-client/summary';
import type { JSX } from '@solidjs/web';
import { createMemo, Show } from 'solid-js';
import { HeadToHeadPending } from './profile-match-fallbacks';
import { SavedResultsCaption } from './saved-results-caption';

type SharedGameScore = HeadToHeadScore & { readonly game: string };
export type HeadToHeadState = QueryRegion<readonly SharedGameScore[]>;

const UNKNOWN = '—';

type Figure = {
  readonly label: JSX.Element;
  readonly value: string | number;
  readonly testId?: string;
};

function scored(score: HeadToHeadScore): boolean {
  return score.won + score.lost + score.drawn > 0;
}

function RecordFrame(props: {
  readonly figures: readonly Figure[];
  readonly line: JSX.Element;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Summary
        state="ready"
        label={t`Your record together`}
        testId="profile-head-to-head-record"
        figures={props.figures}
      />
      <Narrative
        purpose="byline"
        meaning="inactive"
        testId="profile-head-to-head-line"
      >
        {props.line}
      </Narrative>
    </>
  );
}

function GamesTogether(props: {
  readonly value: string | number;
  readonly line: JSX.Element;
}): JSX.Element {
  return (
    <RecordFrame
      figures={[{ label: <Trans>Games together</Trans>, value: props.value }]}
      line={props.line}
    />
  );
}

function useGamesLine(
  games: () => readonly SharedGameScore[],
  played: () => number
): () => string {
  const { i18n, t } = useLingui();
  return () => {
    const count = plural(played(), {
      one: '# game together',
      other: '# games together',
    });
    const each = [...games()]
      .sort((a, b) => b.played - a.played || (a.game < b.game ? -1 : 1))
      .map((score) =>
        scored(score) ? t`${score.game} ${score.won}–${score.lost}` : score.game
      );
    const list = listFormat(i18n().locale, { type: 'unit' }).format(each);
    return t`${count}: ${list}`;
  };
}

type ReadyRecord = Extract<HeadToHeadState, { kind: 'ready' }>;

function Played(props: {
  readonly state: ReadyRecord;
  readonly total: HeadToHeadScore;
}): JSX.Element {
  const games = useGamesLine(
    () => props.state.values,
    () => props.total.played
  );
  const line = () => (
    <Show when={props.state.notice} fallback={games()}>
      {(notice) => <SavedResultsCaption notice={notice()} />}
    </Show>
  );
  return (
    <Show
      when={scored(props.total)}
      fallback={<GamesTogether value={props.total.played} line={line()} />}
    >
      <RecordFrame
        figures={[
          {
            label: <Trans>You won</Trans>,
            value: props.total.won,
            testId: 'profile-head-to-head-won',
          },
          {
            label: <Trans>They won</Trans>,
            value: props.total.lost,
            testId: 'profile-head-to-head-lost',
          },
          {
            label: <Trans>Draws</Trans>,
            value: props.total.drawn,
            testId: 'profile-head-to-head-drawn',
          },
        ]}
        line={line()}
      />
    </Show>
  );
}

function Record(props: { readonly state: ReadyRecord }): JSX.Element {
  const { t } = useLingui();
  const total = createMemo(() => headToHeadTotal(props.state.values));
  return (
    <Show
      when={total().played > 0}
      fallback={
        <GamesTogether
          value={t`None yet`}
          line={<Trans>Your record starts with your first game.</Trans>}
        />
      }
    >
      <Played state={props.state} total={total()} />
    </Show>
  );
}

/** Everything the viewer and this person have played, as one score and one line of games. */
export function ProfileHeadToHeadView(props: {
  readonly state: HeadToHeadState;
}): JSX.Element {
  const unknown = (line: JSX.Element) => (
    <GamesTogether value={UNKNOWN} line={line} />
  );
  return (
    <>
      {drawRegion(props.state, {
        reading: () => <HeadToHeadPending />,
        notDownloaded: (sync) => {
          if (sync === 'offline')
            return unknown(<Trans>Reconnect to see your record.</Trans>);
          if (sync === 'failed')
            return unknown(
              <Trans>Couldn’t load your record. Trying again soon.</Trans>
            );
          return <HeadToHeadPending />;
        },
        denied: () =>
          unknown(
            <Trans>This account can’t see match results right now.</Trans>
          ),
        ready: (state) => <Record state={state} />,
      })}
    </>
  );
}
