import { plural } from '@lingui/core/macro';
import {
  afterPaint,
  useOptionalFramePort,
  useOptionalTimers,
} from '@platform/clock-client/solid';
import { Preferences } from '@platform/design-system-client/preferences';
import { Trans, useLingui } from '@platform/lingui-solid-client/macro';
import { useLingui as useRuntime } from '@platform/lingui-solid-client/runtime';
import type { CompanionDownload } from '@platform/tts-client/companion-download';
import {
  Collection,
  Entry,
} from '@platform/ui-semantic-client/semantic-collection';
import {
  Details,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import type { Href } from '@platform/ui-semantic-client/semantic-navigation';
import { Page } from '@platform/ui-semantic-client/semantic-page';
import { PreferenceToggle } from '@platform/ui-semantic-client/semantic-selection';
import type { Availability } from '@platform/ui-semantic-client/semantic-status';
import { ValueExplanation } from '@platform/ui-semantic-client/semantic-status';
import { useAccessContent } from '@product/permissions-client/access-content';
import { Handles } from '@product/test-ids-shared/handles';
import type { JSX } from '@solidjs/web';
import {
  children,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
} from 'solid-js';
import { useConnectivityStatusLabel } from './connection-copy';
import { LanguageSetting } from './language-setting';

export type SettingsScreenViewProps = {
  readonly connectivity: Availability;
  readonly offlinePlay?: 'ready' | 'preparing' | 'unavailable' | undefined;
  readonly install?: 'share' | (() => void) | undefined;
  readonly offline: boolean;
  readonly companion?: CompanionDownload | null | undefined;
  readonly repairCompanion?: (() => void) | undefined;
  /** Optional device notices. Late arrivals must not move existing controls. */
  readonly notices?: JSX.Element;
  readonly canViewBilling: boolean;
  readonly version: string;
  readonly bugReportsWaiting: number;
  readonly onReportBug: () => void;
  readonly onOfflineChange: (offline: boolean) => void;
  readonly onNavigate: (href: Href) => void;
};

function AccountSection(props: {
  readonly settings: Pick<
    SettingsScreenViewProps,
    'onNavigate' | 'canViewBilling'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const copy = useAccessContent();
  return (
    <Collection
      scope="topic"
      title={t`Your account`}
      summary={t`Sign-in, billing, usage`}
    >
      <Entry
        behavior="visit"
        title={t`Account`}
        description={t`Sign-in, devices and privacy`}
        topic="account"
        href="/more/account"
        navigate={props.settings.onNavigate}
        dataSet={{ testid: Handles.settingsAccount }}
      />
      <Entry
        behavior="visit"
        title={t`Billing`}
        description={
          props.settings.canViewBilling
            ? copy.billingDescription()
            : t`Unavailable right now`
        }
        topic="billing"
        href="/more/billing"
        disabled={!props.settings.canViewBilling}
        navigate={props.settings.onNavigate}
        dataSet={{
          testid: Handles.settingsBilling,
          'billing-available': String(props.settings.canViewBilling),
        }}
      />
      <Entry
        behavior="visit"
        title={t`Usage`}
        description={t`Games, puzzles and spaces`}
        topic="usage"
        href="/more/usage"
        navigate={props.settings.onNavigate}
        dataSet={{ testid: 'settings-usage' }}
      />
    </Collection>
  );
}

function SavedCount(props: {
  readonly progress: CompanionDownload;
}): JSX.Element {
  const { t } = useLingui();
  const { i18n } = useRuntime();
  return (
    <ValueExplanation
      possibilities={['saved', 'total'] as const}
      current="saved"
      describe={(count: 'saved' | 'total') =>
        t`${i18n().number(props.progress[count])} of ${i18n().number(props.progress.total)}`
      }
    />
  );
}

function PreferencesSection(props: {
  readonly settings: Pick<
    SettingsScreenViewProps,
    'companion' | 'repairCompanion'
  >;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <Preferences scope="device">
      <Show when={props.settings.companion}>
        {(progress) => (
          <Entry
            behavior="perform"
            topic="audio"
            title={t`Offline companion audio`}
            description={
              progress().busy
                ? t`Checking recordings…`
                : progress().saved === progress().total
                  ? t`Ready offline. Tap to check again.`
                  : t`Connect and tap to retry missing recordings.`
            }
            valueKind="progress"
            value={
              progress().total > 0 ? (
                <SavedCount progress={progress()} />
              ) : undefined
            }
            disabled={progress().busy}
            whenAvailable={props.settings.repairCompanion}
          />
        )}
      </Show>
    </Preferences>
  );
}

function OfflinePlaySection(
  props: Pick<SettingsScreenViewProps, 'offlinePlay' | 'install'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.offlinePlay}>
      <Collection scope="topic" title={t`Without a connection`}>
        <Entry
          behavior="read"
          topic="devices"
          title={t`Games on this device`}
          valueKind="progress"
          description={
            props.offlinePlay === 'ready'
              ? t`Ready to play. Your bots and starter puzzles are saved here.`
              : props.offlinePlay === 'preparing'
                ? t`Saving games on this device. Keep the app open until ready.`
                : t`Games haven’t been saved for reopening. Reopen online with local storage available to try again.`
          }
        />
        <InstallInvitation
          offlinePlay={props.offlinePlay}
          install={props.install}
        />
      </Collection>
    </Show>
  );
}
function ConnectionHelp(): JSX.Element {
  const { t } = useLingui();
  return (
    <Details
      purpose="help"
      title={t`Without a connection`}
      toggleTestId="settings-connection-help"
    >
      <Narrative purpose="body">
        <Trans>
          Your spaces, solo games and preferences keep working on this device.
          Changes sync when you reconnect.
        </Trans>
      </Narrative>
      <Narrative purpose="body">
        <Trans>
          Signing in, finding people and playing with others need a connection.
        </Trans>
      </Narrative>
    </Details>
  );
}

function InstallInvitation(
  props: Pick<SettingsScreenViewProps, 'offlinePlay' | 'install'>
): JSX.Element {
  const { t } = useLingui();
  return (
    <Show when={props.offlinePlay === 'ready' && props.install}>
      {(install) => (
        <Show
          when={install() === 'share'}
          fallback={
            <Entry
              behavior="open"
              topic="install"
              title={t`Install app`}
              description={t`Open your saved games in their own window, even offline.`}
              run={() => {
                const action = install();
                if (typeof action === 'function') action();
              }}
            />
          }
        >
          <Entry
            behavior="read"
            topic="install"
            title={t`Add to Home Screen`}
            description={t`In Safari, tap Share, then Add to Home Screen to open your games offline.`}
          />
        </Show>
      )}
    </Show>
  );
}

function ConnectionSection(props: {
  readonly settings: Pick<
    SettingsScreenViewProps,
    'connectivity' | 'onNavigate' | 'offline' | 'onOfflineChange'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const status = useConnectivityStatusLabel();
  return (
    <Collection
      scope="topic"
      title={t`Connection`}
      summary={t`Online play and sync`}
      help={<ConnectionHelp />}
    >
      <Entry
        behavior="visit"
        title={t`Connection status`}
        value={
          <ValueExplanation
            possibilities={['online', 'offline', 'pending', 'warning'] as const}
            current={props.settings.connectivity}
            describe={status}
          />
        }
        topic="connectivity"
        href="/more/troubleshooting"
        navigate={props.settings.onNavigate}
        dataSet={{ testid: Handles.settingsConnection }}
      />
      <PreferenceToggle
        title={t`Work offline`}
        description={
          props.settings.offline
            ? t`Sync and multiplayer are paused`
            : t`Pause sync and multiplayer on this device`
        }
        topic={props.settings.offline ? 'disconnected' : 'connected'}
        value={props.settings.offline}
        change={props.settings.onOfflineChange}
        switchDataSet={{ testid: Handles.settingsWorkOfflineSwitch }}
        dataSet={{ testid: Handles.settingsWorkOffline }}
      />
    </Collection>
  );
}

function HelpSection(props: {
  readonly settings: Pick<
    SettingsScreenViewProps,
    'bugReportsWaiting' | 'onReportBug' | 'version' | 'onNavigate'
  >;
}): JSX.Element {
  const { t } = useLingui();
  const waiting = (): string => {
    const count = props.settings.bugReportsWaiting;
    return t`${plural(count, { one: '# piece of feedback is waiting to be sent', other: '# pieces of feedback are waiting to be sent' })}`;
  };
  return (
    <Collection
      scope="topic"
      title={t`Help and about`}
      summary={t`Feedback and app version`}
    >
      <Entry
        behavior="open"
        title={t`Send feedback`}
        description={
          props.settings.bugReportsWaiting > 0
            ? waiting()
            : t`A bug or an idea, sent with a screenshot and debug info`
        }
        topic="feedback"
        run={props.settings.onReportBug}
        dataSet={{ testid: Handles.settingsReportBug }}
      />
      <Entry
        behavior="visit"
        title={t`About`}
        value={props.settings.version}
        topic="about"
        href="/more/about"
        navigate={props.settings.onNavigate}
        dataSet={{ testid: Handles.settingsAbout }}
      />
    </Collection>
  );
}

/** Keep alerts ahead of device controls unless they arrive after the controls appear. */
function DeviceSettings(props: {
  readonly settings: SettingsScreenViewProps;
  readonly ready: boolean;
}): JSX.Element {
  const notices = children(() => props.settings.notices);
  const alertsFirst = createMemo(
    () => props.ready && untrack(() => notices.toArray().some(Boolean))
  );
  return (
    <Show when={props.ready}>
      {alertsFirst() && notices()}
      <LanguageSetting />
      <OfflinePlaySection
        offlinePlay={props.settings.offlinePlay}
        install={props.settings.install}
      />
      <PreferencesSection settings={props.settings} />
      {!alertsFirst() && notices()}
    </Show>
  );
}

function useStagedSettingsMount(): () => number {
  const frame = useOptionalFramePort();
  const timers = useOptionalTimers();
  if (!frame?.synchronizedWithPaint || timers === undefined) return () => 2;
  const [stage, setStage] = createSignal(0);
  let stop = (): void => undefined;
  stop = afterPaint(frame, timers, () => {
    setStage(1);
    stop = afterPaint(frame, timers, () => {
      setStage(2);
    });
  });
  onCleanup(() => stop());
  return stage;
}

/** Keep destinations above device controls, even when all sound channels are expanded. */
export function SettingsScreenView(
  props: SettingsScreenViewProps
): JSX.Element {
  const stage = useStagedSettingsMount();
  return (
    <Page
      purpose="settings"
      route="more"
      trail={[
        { name: <Trans>Profile</Trans>, href: '/profile' },
        { name: <Trans>Settings</Trans> },
      ]}
    >
      <AccountSection settings={props} />
      <Show when={stage() >= 1}>
        <ConnectionSection settings={props} />
        <HelpSection settings={props} />
        <DeviceSettings settings={props} ready={stage() >= 2} />
      </Show>
    </Page>
  );
}
