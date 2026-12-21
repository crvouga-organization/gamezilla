import { PRODUCT_NAME } from '@libs/product-identity-shared-ts/product-identity';
import { Trans, useLingui } from '@pkgs/lingui-solid-client-ts/macro';
import { Action } from '@pkgs/ui-semantic-client-ts/semantic-action';
import {
  Details,
  Diagnostic,
  Narrative,
} from '@pkgs/ui-semantic-client-ts/semantic-content';
import {
  Region,
  Section,
  Supplementary,
} from '@pkgs/ui-semantic-client-ts/semantic-section';
import { Failure } from '@pkgs/ui-semantic-client-ts/semantic-state';
import { Change } from '@pkgs/ui-semantic-client-ts/semantic-surface';

import type { JSX } from '@solidjs/web';
import { createSignal, Match, Show, Switch } from 'solid-js';

export type LocalDatabaseBootErrorKind = 'stuck' | 'otherTab' | 'failed';

export type LocalDatabaseBootErrorScreenViewProps = {
  readonly kind: LocalDatabaseBootErrorKind;
  /** The open error's message, kept behind Error details when `kind` is `failed`. */
  readonly message: string;
  readonly onReload: () => void;
  readonly onReset: () => Promise<void>;
  /** Open a bug report; it runs apart from the app that failed to start. */
  readonly onReportBug: () => void;
};

function BootErrorTitle(props: {
  readonly kind: LocalDatabaseBootErrorKind;
}): JSX.Element {
  const productName = PRODUCT_NAME;
  return (
    <Switch fallback={<Trans>Couldn’t open your saved data</Trans>}>
      <Match when={props.kind === 'otherTab'}>
        <Trans>{productName} is open in another tab</Trans>
      </Match>
      <Match when={props.kind === 'stuck'}>
        <Trans>{productName} didn’t start</Trans>
      </Match>
    </Switch>
  );
}

function BootErrorBody(
  props: Pick<LocalDatabaseBootErrorScreenViewProps, 'kind'>
): JSX.Element {
  const productName = PRODUCT_NAME;
  return (
    <Switch
      fallback={
        <Trans>
          Reload to try again. Everything saved on this device is kept.
        </Trans>
      }
    >
      <Match when={props.kind === 'stuck'}>
        <Trans>
          Close any other tabs running {productName}, then reload. Everything
          saved on this device is kept.
        </Trans>
      </Match>
      <Match when={props.kind === 'otherTab'}>
        <Trans>
          Close the other tabs, then reload this one. Everything saved on this
          device is kept.
        </Trans>
      </Match>
    </Switch>
  );
}

function canReset(kind: LocalDatabaseBootErrorKind): boolean {
  return kind === 'otherTab' || kind === 'failed';
}

function ResetAsLastResort(props: { readonly onAsk: () => void }): JSX.Element {
  const { t } = useLingui();
  return (
    <Details purpose="alternatives" title={t`Reloading didn’t help?`}>
      <Section purpose="description">
        <Narrative purpose="explanation">
          <Trans>
            As a last resort you can reset the data on this device and start
            fresh. Anything not yet synced to your account would be lost.
          </Trans>
        </Narrative>
        <Section purpose="responses">
          <Action
            purpose="request-removal"
            label={t`Reset data on this device`}
            run={() => props.onAsk()}
          />
        </Section>
      </Section>
    </Details>
  );
}

function BootErrorDetails(props: { readonly message: string }): JSX.Element {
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

function BootErrorHelp(props: {
  readonly failure: LocalDatabaseBootErrorScreenViewProps;
  readonly onAskReset: () => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <>
      <Section purpose="prompt">
        <Action
          purpose="support"
          label={t`Send feedback`}
          task="report"
          run={() => props.failure.onReportBug()}
        />
      </Section>
      <Show when={canReset(props.failure.kind)}>
        <Supplementary subject="evidence">
          <Section purpose="description">
            <ResetAsLastResort onAsk={props.onAskReset} />
            <Show when={props.failure.kind === 'failed'}>
              <BootErrorDetails message={props.failure.message} />
            </Show>
          </Section>
        </Supplementary>
      </Show>
    </>
  );
}

/**
 * Full-screen boot failure of this device's saved data, presentational:
 * what happened, that nothing saved is lost, and Reload app as the one next
 * step. Sending feedback sits under it. Resetting this device's data is a
 * last resort behind its own disclosure and a confirmation, offered when
 * another tab holds the data or opening it failed; the open error's message
 * waits behind Error details. `LocalDatabaseBootErrorScreen` classifies the
 * error and runs the recovery.
 */
export function LocalDatabaseBootErrorScreenView(
  props: LocalDatabaseBootErrorScreenViewProps
): JSX.Element {
  const { t } = useLingui();
  const [confirmReset, setConfirmReset] = createSignal(false);
  return (
    <Section purpose="recovery">
      <Failure
        scope="page"
        dataSet={{ component: 'LocalDatabaseBootErrorScreen' }}
        title={<BootErrorTitle kind={props.kind} />}
        body={<BootErrorBody kind={props.kind} />}
        retry={{
          label: t`Reload app`,
          onClick: () => props.onReload(),
        }}
        details={
          <BootErrorHelp
            failure={props}
            onAskReset={() => setConfirmReset(true)}
          />
        }
      />
      <Change
        consequence="destructive"
        visible={confirmReset()}
        onClose={() => setConfirmReset(false)}
        title={t`Reset data on this device?`}
        message={t`Changes that have not synced and progress saved only on this device will be permanently lost. Data already synced to your account stays available. Try closing other app tabs and reloading first.`}
        operation={() => props.onReset()}
        submitLabel={t`Reset and reload`}
        loadingLabel={t`Resetting data on this device…`}
        successTitle={t`Data on this device was reset`}
        successBody={t`Reload the app to continue.`}
        errorTitle={t`Couldn’t reset the data on this device`}
        errorBody={t`Close other tabs with this app open, then try again.`}
      />
    </Section>
  );
}
