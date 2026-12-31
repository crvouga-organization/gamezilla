import {
  Button,
  Card,
  Chip,
  Description,
  Label,
  Separator,
  Switch,
  Table,
  toast,
} from '@heroui/react';
import { Segment } from '@heroui-pro/react/segment';
import {
  ArrowUpRight,
  Copy,
  KeyRound,
  LogOut,
  Power,
  RefreshCw,
  Sliders,
} from 'lucide-react';
import type { Overview } from '../api';
import { getStoredToken } from '../api';
import { variableOf } from '../board';
import type { RefreshIntervalMs } from '../types';

function copyVariableValue(name: string, value: string) {
  navigator.clipboard?.writeText(value).then(
    () => toast.success(`Copied ${name}`),
    () => toast.danger(`Could not copy ${name}`)
  );
}

export function SettingsView({
  data,
  busy,
  refreshMs,
  onRefreshMsChange,
  onToggleEnabled,
  onOpenAuthModal,
  onClearToken,
}: {
  readonly data: Overview | undefined;
  readonly busy: boolean;
  readonly refreshMs: RefreshIntervalMs;
  readonly onRefreshMsChange: (next: RefreshIntervalMs) => void;
  readonly onToggleEnabled: (next: boolean) => void;
  readonly onOpenAuthModal: () => void;
  readonly onClearToken: () => void;
}) {
  const enabled = variableOf(data, 'FACTORY_ENABLED') === 'true';
  const inferenceVars = (data?.variables ?? []).filter((v) =>
    v.name.startsWith('INFERENCE_')
  );
  const varsSettingsUrl = data?.links?.['settings'];
  const hasToken = Boolean(getStoredToken());

  return (
    <div className="max-w-3xl space-y-8">
      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <Power size={16} className="text-muted" />
          <h2 className="text-sm font-semibold text-foreground">
            Automation Control
          </h2>
        </div>
        <Card className="border border-separator">
          <Card.Content className="space-y-4 p-5">
            <Switch
              isSelected={enabled}
              isDisabled={busy || !data}
              onChange={onToggleEnabled}
            >
              <Switch.Content className="flex w-full items-center justify-between gap-4">
                <div className="space-y-1">
                  <Label className="text-sm font-medium text-foreground">
                    Enable Software Factory (
                    <span className="font-mono">FACTORY_ENABLED</span>)
                  </Label>
                  <p className="text-xs leading-relaxed text-muted">
                    Hard repository-level switch evaluated by GitHub Actions
                    before running worker and merge-lane jobs.
                  </p>
                </div>
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
              </Switch.Content>
              <Description className="mt-3 rounded-xl border border-separator bg-surface-secondary/40 px-3.5 py-2.5 text-xs text-muted">
                Use <strong className="text-foreground">Pause</strong> in the
                top bar for temporary holds with a reason and optional PR
                auto-merge disarming. Disable{' '}
                <span className="font-mono text-foreground">
                  FACTORY_ENABLED
                </span>{' '}
                only when shutting the factory off completely.
              </Description>
            </Switch>
          </Card.Content>
        </Card>
      </section>

      <Separator />

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Sliders size={16} className="text-muted" />
            <h2 className="text-sm font-semibold text-foreground">
              Inference Runtime
            </h2>
            <Chip size="sm" variant="secondary" color="default">
              Read-only
            </Chip>
          </div>
          <a
            href={varsSettingsUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            Edit in GitHub Variables
            <ArrowUpRight size={13} />
          </a>
        </div>

        <Card className="border border-separator overflow-hidden">
          {inferenceVars.length === 0 ? (
            <Card.Content className="p-5">
              <p className="text-sm text-muted">
                No{' '}
                <span className="font-mono text-foreground">INFERENCE_*</span>{' '}
                repository variables are configured. Workers fall back to
                workflow defaults.
              </p>
            </Card.Content>
          ) : (
            <Table variant="secondary">
              <Table.ScrollContainer>
                <Table.Content aria-label="Inference repository variables">
                  <Table.Header>
                    <Table.Column id="name" isRowHeader>
                      Variable
                    </Table.Column>
                    <Table.Column id="value">Value</Table.Column>
                    <Table.Column id="copy" className="text-right">
                      Copy
                    </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {inferenceVars.map((item) => (
                      <Table.Row key={item.name} id={item.name}>
                        <Table.Cell>
                          <span className="font-mono text-xs text-foreground">
                            {item.name}
                          </span>
                        </Table.Cell>
                        <Table.Cell>
                          <span className="font-mono text-xs text-muted break-all">
                            {item.value}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <Button
                            isIconOnly
                            size="sm"
                            variant="ghost"
                            aria-label={`Copy ${item.name}`}
                            onPress={() =>
                              copyVariableValue(item.name, item.value)
                            }
                          >
                            <Copy size={13} />
                          </Button>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
          )}
        </Card>
      </section>

      <Separator />

      <section className="space-y-3">
        <div className="flex items-center gap-2">
          <RefreshCw size={16} className="text-muted" />
          <h2 className="text-sm font-semibold text-foreground">
            Console Preferences
          </h2>
        </div>

        <Card className="border border-separator">
          <Card.Content className="divide-y divide-separator p-0">
            <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-foreground">
                  Auto-refresh interval
                </div>
                <div className="text-xs text-muted">
                  How often this browser tab polls the factory API.
                </div>
              </div>
              <Segment
                aria-label="Auto-refresh interval"
                size="sm"
                selectedKey={String(refreshMs)}
                onSelectionChange={(key) =>
                  onRefreshMsChange(Number(key) as RefreshIntervalMs)
                }
              >
                <Segment.Item id="15000">15s</Segment.Item>
                <Segment.Item id="30000">30s</Segment.Item>
                <Segment.Item id="60000">60s</Segment.Item>
                <Segment.Item id="0">Off</Segment.Item>
              </Segment>
            </div>

            <div className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-0.5">
                <div className="text-sm font-medium text-foreground">
                  API Token
                </div>
                <div className="text-xs text-muted">
                  {hasToken
                    ? 'A console bearer token is stored in this tab session.'
                    : 'No console bearer token stored in this tab session.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onPress={onOpenAuthModal}>
                  <KeyRound size={14} />
                  {hasToken ? 'Update token' : 'Set token'}
                </Button>
                {hasToken && (
                  <Button
                    size="sm"
                    variant="danger-soft"
                    onPress={onClearToken}
                  >
                    <LogOut size={14} />
                    Clear
                  </Button>
                )}
              </div>
            </div>
          </Card.Content>
        </Card>
      </section>
    </div>
  );
}
