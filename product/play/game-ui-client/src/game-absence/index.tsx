import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { Supplement } from '@platform/ui-semantic-client/semantic-status';
import { createMemo, Show } from 'solid-js';
import { GameCountdown } from '../game-countdown';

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
