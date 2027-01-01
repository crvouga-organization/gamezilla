import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  explained,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import type { MultiplayerOutcome } from '@product/game-matchmaking-shared/game-state';
import type { JSX } from '@solidjs/web';
import { createContext, createSignal, Show, useContext } from 'solid-js';
import type { ReportableOpponent } from './multiplayer-game-view';

type ReportOpponentProps = {
  readonly visible: boolean;
  readonly opponents: readonly ReportableOpponent[];
  readonly online: boolean;
  readonly onReport: (userId: string) => Promise<void>;
  readonly onClose: () => void;
};

type SeatReport = Pick<
  ReportOpponentProps,
  'opponents' | 'online' | 'onReport'
> & {
  readonly devicePending: boolean;
};

export const SeatReportContext = createContext<() => SeatReport | null>(
  () => null
);

function useReportExplanation() {
  const { t } = useLingui();
  return () =>
    t`Your report includes this match. A person reviews it for possible computer assistance. Until then nothing changes for the player, and they aren't told about your report.`;
}

export function useSeatReport() {
  const { t } = useLingui();
  const source = useContext(SeatReportContext);
  const explanation = useReportExplanation();
  return (
    userId: string,
    participant: boolean,
    outcome: MultiplayerOutcome
  ) => {
    if (!participant)
      return {
        explanation: t`Only players in this match can report unfair play.`,
      };
    if (outcome === 'ongoing')
      return {
        explanation: t`Once this match has a result, choose Report on the Game over screen to send the match for review.`,
      };
    if (outcome === 'aborted')
      return {
        explanation: t`This match was aborted. There is no result to report.`,
      };
    const match = source();
    if (!match?.opponents.some((opponent) => opponent.id === userId))
      return { explanation: t`You can’t report this player for this match.` };
    if (!match.online)
      return { explanation: t`Reconnect to report this match.` };
    if (match.devicePending)
      return {
        explanation: t`This device needs control of the space to report this match.`,
      };
    return { explanation: explanation(), send: match.onReport };
  };
}

function WhoToReport(props: {
  readonly opponents: readonly ReportableOpponent[];
  readonly chosen: string | null;
  readonly onChoose: (userId: string) => void;
}): JSX.Element {
  return (
    <Choice<string>
      purpose="classification"
      label={<Trans>Player</Trans>}
      options={props.opponents.map(({ id, side, name }) => ({
        key: id,
        label: name,
        testid: `multiplayer-report-${side}`,
      }))}
      value={props.chosen ?? ''}
      change={props.onChoose}
    />
  );
}

/** Choose an opponent and a reason to report them after a match. */
export function ReportOpponentView(props: ReportOpponentProps): JSX.Element {
  const { t } = useLingui();
  const explanation = useReportExplanation();
  const [asked, setAsked] = createSignal<string | null>(null);
  const only = () =>
    props.opponents.length === 1 ? props.opponents[0] : undefined;
  const chosen = () =>
    only()?.id ?? props.opponents.find(({ id }) => id === asked())?.id ?? null;
  const close = () => {
    setAsked(null);
    props.onClose();
  };
  const send = async () => {
    const userId = chosen();
    if (!userId) throw explained(t`Choose a player to report.`);
    if (!props.online) throw explained(t`Reconnect to report this match.`);
    await props.onReport(userId);
  };
  return (
    <Change
      consequence="change"
      visible={props.visible}
      title={
        <Show when={only()} fallback={<Trans>Report a player?</Trans>}>
          {(opponent) => <Trans>Report {opponent().name}?</Trans>}
        </Show>
      }
      submitLabel={<Trans>Send report</Trans>}
      submitDisabled={chosen() === null || !props.online}
      loadingLabel={<Trans>Sending…</Trans>}
      successTitle={<Trans>Report sent</Trans>}
      successBody={<Trans>Thank you. A person will look at this match.</Trans>}
      errorTitle={<Trans>Couldn't send the report</Trans>}
      errorBody={<Trans>Check your connection and try again.</Trans>}
      submitDataSet={{ testid: 'multiplayer-report-send' }}
      cancelDataSet={{ testid: 'multiplayer-report-cancel' }}
      successDataSet={{ testid: 'multiplayer-report-sent' }}
      dismissDataSet={{ testid: 'multiplayer-report-done' }}
      errorDataSet={{ testid: 'multiplayer-report-error' }}
      operation={send}
      onClose={close}
    >
      <Section purpose="form">
        <Narrative purpose="explanation">{explanation()}</Narrative>
        <Show when={props.opponents.length > 1}>
          <WhoToReport
            opponents={props.opponents}
            chosen={chosen()}
            onChoose={setAsked}
          />
        </Show>
      </Section>
    </Change>
  );
}
