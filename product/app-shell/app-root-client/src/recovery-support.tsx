import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Details,
  Diagnostic,
} from '@platform/ui-semantic-client/semantic-content';
import { Region, Section } from '@platform/ui-semantic-client/semantic-section';
import type { JSX } from '@solidjs/web';

export function ReportBugAction(props: {
  readonly onReportBug: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Action
      purpose="support"
      label={t`Send feedback`}
      task="report"
      run={props.onReportBug}
    />
  );
}

/** Technical messages stay behind a disclosure so the recovery steps come first. */
export function ErrorDetails(props: { readonly message: string }): JSX.Element {
  const { t } = useLingui();
  return (
    <Details purpose="diagnostics" title={t`Error details`}>
      <Section purpose="diagnostics">
        <Region purpose="diagnostics" name={t`Error message`}>
          <Diagnostic context="details">{props.message}</Diagnostic>
        </Region>
      </Section>
    </Details>
  );
}
