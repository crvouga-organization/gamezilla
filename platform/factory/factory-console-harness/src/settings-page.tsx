import { ArrowRightFromSquare, Copy, Key, Sliders } from '@gravity-ui/icons';
import { Switch, Table } from '@heroui/react';
import {
  enabledSetting,
  type Overview,
  type Setting,
} from '@platform/factory-console-shared/overview';
import {
  REFRESH_CHOICES,
  type RefreshMs,
} from '@platform/factory-console-shared/view-state';
import type { ReactNode } from 'react';
import {
  ActionButton,
  type Choice,
  Choices,
  Empty,
  OpenLink,
  Panel,
} from './layout-parts';
import { useConsole } from './use-console';

function SettingRow({
  title,
  detail,
  children,
}: {
  readonly title: string;
  readonly detail: string;
  readonly children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-medium text-foreground">{title}</span>
        <span className="text-xs leading-relaxed text-muted">{detail}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">{children}</div>
    </div>
  );
}

function FactoryPanel({
  overview,
}: {
  readonly overview: Overview | undefined;
}) {
  const { actions } = useConsole();
  const setting = enabledSetting(overview);
  return (
    <Panel
      title="Factory"
      description="Turn the factory on or off. To stop for a while with a reason, use Pause."
      flush
    >
      <SettingRow
        title="Factory on"
        detail={
          setting
            ? `Stored in the ${setting.name} setting. When off, runs skip the work and merge steps.`
            : 'This factory does not expose an on/off setting.'
        }
      >
        <Switch
          aria-label="Factory on"
          isSelected={setting?.value !== 'false'}
          isDisabled={actions.busy || !setting}
          onChange={actions.setEnabled}
        >
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
        </Switch>
      </SettingRow>
    </Panel>
  );
}

function ValueRow({ setting }: { readonly setting: Setting }) {
  const { actions } = useConsole();
  return (
    <Table.Row id={setting.name}>
      <Table.Cell>
        <span className="whitespace-nowrap font-mono text-xs text-foreground">
          {setting.name}
        </span>
      </Table.Cell>
      <Table.Cell>
        <span className="break-all font-mono text-xs text-muted">
          {setting.value}
        </span>
      </Table.Cell>
      <Table.Cell>
        <div className="flex justify-end">
          <ActionButton
            icon={Copy}
            label="Copy"
            tone="ghost"
            onPress={() => actions.copy(setting.name, setting.value)}
          />
        </div>
      </Table.Cell>
    </Table.Row>
  );
}

function ValuesPanel({
  overview,
}: {
  readonly overview: Overview | undefined;
}) {
  const settings = (overview?.settings ?? []).filter(
    (setting) => setting.role !== 'enabled'
  );
  const edit = overview?.links['settings'];
  return (
    <Panel
      title="Settings"
      description="Read-only values the factory runs with."
      flush
      action={
        edit && <OpenLink href={edit} label="Edit settings" text="Edit" />
      }
    >
      {settings.length === 0 ? (
        <Empty
          icon={Sliders}
          title="No settings to show"
          description="The factory runs with its defaults."
        />
      ) : (
        <Table variant="secondary">
          <Table.ScrollContainer>
            <Table.Content aria-label="Factory settings">
              <Table.Header>
                <Table.Column id="name" isRowHeader>
                  Name
                </Table.Column>
                <Table.Column id="value">Value</Table.Column>
                <Table.Column id="copy" className="text-right">
                  Copy
                </Table.Column>
              </Table.Header>
              <Table.Body>
                {settings.map((setting) => (
                  <ValueRow key={setting.name} setting={setting} />
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>
      )}
    </Panel>
  );
}

function ProvidersPanel({
  overview,
}: {
  readonly overview: Overview | undefined;
}) {
  const providers = Object.entries(overview?.providers ?? {});
  return (
    <Panel
      title="Providers"
      description="The service behind each part of the factory."
      flush
    >
      <dl className="divide-y divide-separator">
        {providers.map(([part, provider]) => (
          <div
            key={part}
            className="flex items-center justify-between gap-6 px-4 py-3"
          >
            <dt className="text-sm capitalize text-muted">{part}</dt>
            <dd className="font-mono text-xs text-foreground">{provider}</dd>
          </div>
        ))}
      </dl>
    </Panel>
  );
}

const REFRESH: readonly (Choice<string> & { readonly ms: RefreshMs })[] =
  REFRESH_CHOICES.map((ms) => ({
    id: String(ms),
    ms,
    label: ms === 0 ? 'Off' : `${ms / 1000}s`,
  }));

function ConsolePanel() {
  const { refreshMs, setRefreshMs, data, open } = useConsole();
  const choose = (id: string) => {
    const chosen = REFRESH.find((choice) => choice.id === id);
    if (chosen) setRefreshMs(chosen.ms);
  };
  return (
    <Panel
      title="Console"
      description="Preferences for this browser tab."
      flush
    >
      <div className="divide-y divide-separator">
        <SettingRow
          title="Refresh interval"
          detail="How often this tab asks the factory for its state."
        >
          <Choices
            label="Refresh interval"
            value={String(refreshMs)}
            choices={REFRESH}
            onChange={choose}
          />
        </SettingRow>
        <SettingRow
          title="Access token"
          detail={
            data.hasToken
              ? 'A token is kept for this tab only.'
              : 'No token is set. Add one if the console asks for it.'
          }
        >
          <ActionButton
            icon={Key}
            label={data.hasToken ? 'Change token' : 'Set token'}
            onPress={() => open('token')}
          />
          {data.hasToken && (
            <ActionButton
              icon={ArrowRightFromSquare}
              label="Remove"
              tone="danger-soft"
              onPress={data.clearToken}
            />
          )}
        </SettingRow>
      </div>
    </Panel>
  );
}

export function SettingsPage({
  overview,
}: {
  readonly overview: Overview | undefined;
}) {
  return (
    <div className="flex w-full max-w-3xl flex-col gap-6">
      <FactoryPanel overview={overview} />
      <ValuesPanel overview={overview} />
      <ProvidersPanel overview={overview} />
      <ConsolePanel />
    </div>
  );
}
