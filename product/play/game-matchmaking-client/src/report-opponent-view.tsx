import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  explained,
  Narrative,
  Phrase,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import type { MultiplayerOutcome } from '@product/game-matchmaking-shared/game-state';
import type { JSX } from '@solidjs/web';
import {
  createContext,
  createMemo,
  createSignal,
  createUniqueId,
  Show,
  untrack,
  useContext,
} from 'solid-js';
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
  readonly promptId: string;
  readonly chosen: string | null;
  readonly onChoose: (userId: string) => void;
}): JSX.Element {
  return (
    <Choice<string>
      purpose="classification"
      label={
        <Phrase purpose="instruction" id={props.promptId}>
          <Trans>Choose a player to report.</Trans>
        </Phrase>
      }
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

function useReportTarget(props: ReportOpponentProps) {
  const { t } = useLingui();
  const [asked, setAsked] = createSignal<string | null>(null);
  const soleOpponent = () =>
    props.opponents.length === 1 ? props.opponents[0]?.id : undefined;
  const atOpen = createMemo(() =>
    props.visible ? untrack(soleOpponent) : undefined
  );
  const chosen = () =>
    props.opponents.find(({ id }) => id === (asked() ?? atOpen()));
  const choosing = () =>
    props.opponents.length > 1 || asked() !== null || !chosen();
  const close = () => {
    setAsked(null);
    props.onClose();
  };
  const send = async () => {
    const userId = chosen()?.id;
    if (!userId) throw explained(t`Choose a player to report.`);
    if (!props.online) throw explained(t`Reconnect to report this match.`);
    await props.onReport(userId);
  };
  return { choosing, chosen, choose: setAsked, close, send };
}

export function ReportOpponentView(props: ReportOpponentProps): JSX.Element {
  const explanation = useReportExplanation();
  const target = useReportTarget(props);
  const promptId = createUniqueId();
  const reconnectId = createUniqueId();
  const describedBy = () => {
    if (!props.online) return reconnectId;
    return target.chosen() ? undefined : promptId;
  };
  return (
    <Change
      consequence="change"
      visible={props.visible}
      title={
        <Show when={target.chosen()} fallback={<Trans>Report a player?</Trans>}>
          {(opponent) => <Trans>Report {opponent().name}?</Trans>}
        </Show>
      }
      submitLabel={<Trans>Send report</Trans>}
      submitDisabled={!target.chosen() || !props.online}
      submitDescribedBy={describedBy()}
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
      operation={target.send}
      onClose={target.close}
    >
      <Section purpose="form">
        <Show when={!props.online}>
          <Narrative purpose="instruction" update="event" id={reconnectId}>
            <Trans>Reconnect to report this match.</Trans>
          </Narrative>
        </Show>
        <Narrative purpose="explanation">{explanation()}</Narrative>
        <Show when={target.choosing()}>
          <WhoToReport
            opponents={props.opponents}
            promptId={promptId}
            chosen={target.chosen()?.id ?? null}
            onChoose={target.choose}
          />
        </Show>
      </Section>
    </Change>
  );
}
