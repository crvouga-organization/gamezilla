import { useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Details,
  Diagnostic,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import { Region, Section } from '@pkgs/ui-semantic-client-ts/semantic-section';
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
