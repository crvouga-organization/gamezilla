import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import {
  explained,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Choice } from '@platform/ui-semantic-client/semantic-selection';
import { Change } from '@platform/ui-semantic-client/semantic-surface';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import type { ReportableOpponent } from './multiplayer-game-view';

type ReportOpponentProps = {
  readonly visible: boolean;
  readonly opponents: readonly ReportableOpponent[];
  readonly online: boolean;
  readonly onReport: (userId: string) => Promise<void>;
  readonly onClose: () => void;
};

function WhatHappensNext(): JSX.Element {
  return (
    <Narrative purpose="explanation">
      <Trans>
        Report somebody you think had help from a computer. A person looks at
        the match and decides. Until then nothing changes for the player, and
        they aren't told about your report.
      </Trans>
    </Narrative>
  );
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

export function ReportOpponentView(props: ReportOpponentProps): JSX.Element {
  const { t } = useLingui();
  const [asked, setAsked] = createSignal<string | null>(null);
  const only = () =>
    props.opponents.length === 1 ? props.opponents[0] : undefined;
  const chosen = () => only()?.id ?? asked();
  const close = () => {
    setAsked(null);
    props.onClose();
  };
  const send = async () => {
    const userId = chosen();
    if (userId === null) throw explained(t`Choose a player to report.`);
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
        <WhatHappensNext />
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
