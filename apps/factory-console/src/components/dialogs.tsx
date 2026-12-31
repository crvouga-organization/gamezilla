import {
  AlertDialog,
  Button,
  Chip,
  Description,
  Drawer,
  Input,
  Label,
  Modal,
  Switch,
  TextField,
} from '@heroui/react';
import { EmptyState } from '@heroui-pro/react/empty-state';
import {
  CircleCheck,
  CircleX,
  History,
  KeyRound,
  Pause,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import type { ConfirmRequest, SessionActionEntry } from '../types';

const PAUSE_PRESETS = [
  'Investigating CI regression',
  'Release hold',
  'Infrastructure maintenance',
] as const;

export function ConfirmActionDialog({
  request,
  busy,
  onClose,
}: {
  readonly request: ConfirmRequest | null;
  readonly busy: boolean;
  readonly onClose: () => void;
}) {
  if (!request) return null;
  const tone = request.tone ?? 'accent';
  return (
    <AlertDialog>
      <AlertDialog.Backdrop
        isOpen
        isDismissable
        isKeyboardDismissDisabled={false}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <AlertDialog.Container size="sm">
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Icon status={tone} />
              <AlertDialog.Heading>{request.title}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm leading-relaxed text-muted">
                {request.description}
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button variant="secondary" onPress={onClose}>
                Cancel
              </Button>
              <Button
                variant={tone === 'danger' ? 'danger' : 'primary'}
                isDisabled={busy}
                onPress={() => {
                  onClose();
                  request.onConfirm();
                }}
              >
                {request.confirmLabel}
              </Button>
            </AlertDialog.Footer>
          </AlertDialog.Dialog>
        </AlertDialog.Container>
      </AlertDialog.Backdrop>
    </AlertDialog>
  );
}

export function PauseFactoryModal({
  isOpen,
  armedCount,
  busy,
  onClose,
  onConfirm,
}: {
  readonly isOpen: boolean;
  readonly armedCount: number;
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onConfirm: (reason: string, disarm: boolean) => void;
}) {
  const [reason, setReason] = useState('');
  const [disarm, setDisarm] = useState(true);

  function submit() {
    const trimmed = reason.trim();
    if (!trimmed) return;
    onConfirm(trimmed, disarm);
    setReason('');
    setDisarm(true);
  }

  return (
    <Modal>
      <Modal.Backdrop
        isOpen={isOpen}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Modal.Container size="md">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>Pause the software factory</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-5">
              <p className="text-sm leading-relaxed text-muted">
                Opens a{' '}
                <span className="font-mono text-foreground">
                  factory-paused
                </span>{' '}
                issue on GitHub. Workers stop claiming issues, the merge lane
                halts, and automated releases pause until resumed.
              </p>

              <TextField fullWidth>
                <Label htmlFor="pause-reason-input">Reason for pausing</Label>
                <Input
                  id="pause-reason-input"
                  required
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Describe why automation should stop…"
                  maxLength={200}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && reason.trim() && !busy) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
                <Description>
                  Recorded in the GitHub pause issue (1–200 characters).
                </Description>
              </TextField>

              <div className="flex flex-wrap gap-1.5">
                {PAUSE_PRESETS.map((preset) => (
                  <Button
                    key={preset}
                    size="sm"
                    variant="tertiary"
                    onPress={() => setReason(preset)}
                  >
                    {preset}
                  </Button>
                ))}
              </div>

              <div className="rounded-xl border border-separator bg-surface-secondary/50 p-3.5">
                <Switch isSelected={disarm} onChange={setDisarm}>
                  <Switch.Content className="flex w-full items-center justify-between gap-3">
                    <Label className="text-sm font-medium text-foreground">
                      Disarm auto-merge on armed PRs
                    </Label>
                    <Switch.Control>
                      <Switch.Thumb />
                    </Switch.Control>
                  </Switch.Content>
                  <Description className="mt-1 text-xs text-muted">
                    {armedCount > 0
                      ? `Immediately disables auto-merge on ${armedCount} currently armed pull request${armedCount === 1 ? '' : 's'}.`
                      : 'No pull requests are currently armed for auto-merge.'}
                  </Description>
                </Switch>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={onClose}>
                Cancel
              </Button>
              <Button
                variant="danger"
                isDisabled={!reason.trim() || busy}
                onPress={submit}
              >
                <Pause size={14} />
                Pause factory
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function ConsoleAuthModal({
  isOpen,
  errorMessage,
  onClose,
  onSubmit,
}: {
  readonly isOpen: boolean;
  readonly errorMessage: string | null;
  readonly onClose: () => void;
  readonly onSubmit: (token: string) => void;
}) {
  const [token, setToken] = useState('');

  function submit() {
    const trimmed = token.trim();
    if (!trimmed) return;
    onSubmit(trimmed);
    setToken('');
  }

  return (
    <Modal>
      <Modal.Backdrop
        isOpen={isOpen}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Modal.Container size="sm">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading className="flex items-center gap-2">
                <KeyRound size={18} className="text-accent" />
                Console authentication
              </Modal.Heading>
            </Modal.Header>
            <Modal.Body className="space-y-4">
              <p className="text-sm leading-relaxed text-muted">
                This console endpoint requires a bearer token (
                <span className="font-mono text-foreground">CONSOLE_TOKEN</span>
                ). It is stored in this browser tab&apos;s session storage only.
              </p>

              <TextField fullWidth>
                <Label htmlFor="console-token-input">Console token</Label>
                <Input
                  id="console-token-input"
                  required
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Enter CONSOLE_TOKEN…"
                  autoComplete="off"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && token.trim()) {
                      e.preventDefault();
                      submit();
                    }
                  }}
                />
              </TextField>

              {errorMessage && (
                <p className="text-xs text-danger">{errorMessage}</p>
              )}
            </Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={onClose}>
                Cancel
              </Button>
              <Button
                variant="primary"
                isDisabled={!token.trim()}
                onPress={submit}
              >
                Authenticate
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

export function SessionLogDrawer({
  isOpen,
  entries,
  onClose,
  onClear,
}: {
  readonly isOpen: boolean;
  readonly entries: readonly SessionActionEntry[];
  readonly onClose: () => void;
  readonly onClear: () => void;
}) {
  return (
    <Drawer>
      <Drawer.Backdrop
        isOpen={isOpen}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
      >
        <Drawer.Content placement="right">
          <Drawer.Dialog className="w-[420px] max-w-[92vw] border-l border-separator">
            <Drawer.CloseTrigger />
            <Drawer.Header className="border-b border-separator pb-4">
              <Drawer.Heading className="flex items-center gap-2 text-base font-semibold">
                <History size={16} className="text-muted" />
                Session History
              </Drawer.Heading>
              <p className="mt-1 text-xs text-muted">
                Commands executed from this browser session. Clears on page
                reload.
              </p>
            </Drawer.Header>
            <Drawer.Body className="py-4">
              {entries.length === 0 ? (
                <EmptyState size="sm">
                  <EmptyState.Header>
                    <EmptyState.Media variant="icon">
                      <History size={20} />
                    </EmptyState.Media>
                    <EmptyState.Title>No actions yet</EmptyState.Title>
                    <EmptyState.Description>
                      Sweeps, pause toggles, auto-merge changes, and issue
                      promotions will appear here.
                    </EmptyState.Description>
                  </EmptyState.Header>
                </EmptyState>
              ) : (
                <div className="space-y-2.5">
                  {entries.map((entry) => (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-separator bg-surface p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {entry.ok ? (
                            <CircleCheck
                              size={14}
                              className="shrink-0 text-success"
                            />
                          ) : (
                            <CircleX
                              size={14}
                              className="shrink-0 text-danger"
                            />
                          )}
                          <span className="truncate text-sm font-medium text-foreground">
                            {entry.label}
                          </span>
                        </div>
                        <Chip
                          size="sm"
                          variant="soft"
                          color={entry.ok ? 'success' : 'danger'}
                          className="font-mono tabular-nums"
                        >
                          {entry.at}
                        </Chip>
                      </div>
                      <p className="break-words text-xs text-muted leading-relaxed">
                        {entry.detail}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </Drawer.Body>
            {entries.length > 0 && (
              <Drawer.Footer className="border-t border-separator pt-3">
                <Button variant="ghost" size="sm" onPress={onClear}>
                  <Trash2 size={14} />
                  Clear session log
                </Button>
              </Drawer.Footer>
            )}
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
