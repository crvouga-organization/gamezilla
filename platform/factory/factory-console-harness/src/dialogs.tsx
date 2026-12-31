import {
  CircleCheck,
  CircleXmark,
  ClockArrowRotateLeft,
  Pause,
  TrashBin,
} from '@gravity-ui/icons';
import {
  AlertDialog,
  Button,
  Description,
  Drawer,
  Input,
  Label,
  Modal,
  Switch,
  TextField,
} from '@heroui/react';
import type { ActivityEntry } from '@platform/factory-console-shared/view-state';
import { type ReactNode, useState } from 'react';
import { ActionButton, Empty } from './layout-parts';
import { Tag } from './status-chips';
import { useConsole } from './use-console';

const REASONS = ['Investigating a failure', 'Release hold', 'Maintenance'];

type Sheet = { readonly isOpen: boolean; readonly onClose: () => void };

export function ConfirmDialog() {
  const { actions } = useConsole();
  const request = actions.pending;
  if (!request) return null;
  return (
    <AlertDialog>
      <AlertDialog.Backdrop
        isOpen
        isDismissable
        variant="blur"
        onOpenChange={(open) => {
          if (!open) actions.cancel();
        }}
      >
        <AlertDialog.Container size="sm">
          <AlertDialog.Dialog>
            <AlertDialog.Header>
              <AlertDialog.Icon status={request.tone} />
              <AlertDialog.Heading>{request.title}</AlertDialog.Heading>
            </AlertDialog.Header>
            <AlertDialog.Body>
              <p className="text-sm leading-relaxed text-muted">
                {request.description}
              </p>
            </AlertDialog.Body>
            <AlertDialog.Footer>
              <Button variant="secondary" onPress={actions.cancel}>
                Cancel
              </Button>
              <Button
                variant={request.tone === 'danger' ? 'danger' : 'primary'}
                isDisabled={actions.busy}
                onPress={actions.confirm}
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

function FormModal({
  sheet,
  title,
  footer,
  children,
}: {
  readonly sheet: Sheet;
  readonly title: string;
  readonly footer: ReactNode;
  readonly children: ReactNode;
}) {
  return (
    <Modal>
      <Modal.Backdrop
        isOpen={sheet.isOpen}
        variant="blur"
        onOpenChange={(open) => {
          if (!open) sheet.onClose();
        }}
      >
        <Modal.Container size="md">
          <Modal.Dialog>
            <Modal.CloseTrigger />
            <Modal.Header>
              <Modal.Heading>{title}</Modal.Heading>
            </Modal.Header>
            <Modal.Body className="flex flex-col gap-5">{children}</Modal.Body>
            <Modal.Footer>
              <Button variant="secondary" onPress={sheet.onClose}>
                Cancel
              </Button>
              {footer}
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  );
}

function AutoMergeSwitch({
  isSelected,
  onChange,
}: {
  readonly isSelected: boolean;
  readonly onChange: (next: boolean) => void;
}) {
  const { data } = useConsole();
  const count = (data.overview?.requests ?? []).filter(
    (request) => request.autoMerge
  ).length;
  return (
    <div className="flex items-center justify-between gap-6 rounded-xl border border-separator p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-sm font-medium text-foreground">
          Disable auto-merge on open pull requests
        </span>
        <span className="text-xs leading-relaxed text-muted">
          {count === 0
            ? 'No pull request has auto-merge on right now.'
            : `Applies to ${count} pull ${count === 1 ? 'request' : 'requests'} with auto-merge on.`}
        </span>
      </div>
      <Switch
        aria-label="Disable auto-merge on open pull requests"
        isSelected={isSelected}
        onChange={onChange}
      >
        <Switch.Control>
          <Switch.Thumb />
        </Switch.Control>
      </Switch>
    </div>
  );
}

export function PauseDialog({ isOpen, onClose }: Sheet) {
  const { actions } = useConsole();
  const [reason, setReason] = useState('');
  const [disable, setDisable] = useState(true);
  const submit = () => {
    onClose();
    actions.pause(reason.trim(), disable);
    setReason('');
  };
  return (
    <FormModal
      sheet={{ isOpen, onClose }}
      title="Pause the factory"
      footer={
        <ActionButton
          icon={Pause}
          label="Pause"
          tone="danger"
          isDisabled={!reason.trim() || actions.busy}
          onPress={submit}
        />
      }
    >
      <p className="text-sm leading-relaxed text-muted">
        While paused, the factory takes no work and merges nothing. Resume it at
        any time.
      </p>
      <TextField fullWidth>
        <Label>Reason</Label>
        <Input
          value={reason}
          maxLength={200}
          placeholder="Why should the factory stop?"
          onChange={(event) => setReason(event.target.value)}
        />
        <Description>
          Shown to everyone while the factory is paused.
        </Description>
      </TextField>
      <div className="flex flex-wrap gap-2">
        {REASONS.map((preset) => (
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
      <AutoMergeSwitch isSelected={disable} onChange={setDisable} />
    </FormModal>
  );
}

export function TokenDialog({ isOpen, onClose }: Sheet) {
  const { data } = useConsole();
  const [token, setToken] = useState('');
  const submit = () => {
    onClose();
    data.saveToken(token.trim());
    setToken('');
  };
  return (
    <FormModal
      sheet={{ isOpen, onClose }}
      title="Access token"
      footer={
        <Button variant="primary" isDisabled={!token.trim()} onPress={submit}>
          Save token
        </Button>
      }
    >
      <p className="text-sm leading-relaxed text-muted">
        This console needs an access token. It is kept for this browser tab
        only.
      </p>
      <TextField fullWidth>
        <Label>Token</Label>
        <Input
          type="password"
          autoComplete="off"
          value={token}
          placeholder="Paste the token"
          onChange={(event) => setToken(event.target.value)}
        />
      </TextField>
      {data.unauthorized && (
        <p role="alert" className="text-xs text-danger">
          {data.unauthorized}
        </p>
      )}
    </FormModal>
  );
}

function ActivityRow({ entry }: { readonly entry: ActivityEntry }) {
  const Icon = entry.ok ? CircleCheck : CircleXmark;
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-separator bg-surface p-3">
      <div className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <Icon
            width={14}
            height={14}
            aria-hidden="true"
            className={
              entry.ok ? 'shrink-0 text-success' : 'shrink-0 text-danger'
            }
          />
          <span className="truncate text-sm font-medium text-foreground">
            {entry.label}
          </span>
        </span>
        <Tag tone={entry.ok ? 'success' : 'danger'}>{entry.at}</Tag>
      </div>
      <p className="break-words text-xs leading-relaxed text-muted">
        {entry.detail}
      </p>
    </li>
  );
}

export function ActivityDrawer({ isOpen, onClose }: Sheet) {
  const { actions } = useConsole();
  const entries = actions.activity;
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
          <Drawer.Dialog className="w-[26rem] max-w-[92vw] border-l border-separator">
            <Drawer.CloseTrigger />
            <Drawer.Header className="flex flex-col gap-1.5 border-b border-separator pb-4">
              <Drawer.Heading className="text-base font-semibold">
                Activity
              </Drawer.Heading>
              <p className="text-xs text-muted">
                Actions taken from this tab. Cleared when the page reloads.
              </p>
            </Drawer.Header>
            <Drawer.Body className="py-4">
              {entries.length === 0 ? (
                <Empty
                  icon={ClockArrowRotateLeft}
                  title="No activity yet"
                  description="Actions you take here are listed in this panel."
                />
              ) : (
                <ul className="flex flex-col gap-3">
                  {entries.map((entry) => (
                    <ActivityRow key={entry.id} entry={entry} />
                  ))}
                </ul>
              )}
            </Drawer.Body>
            {entries.length > 0 && (
              <Drawer.Footer className="border-t border-separator pt-3">
                <ActionButton
                  icon={TrashBin}
                  label="Clear activity"
                  tone="ghost"
                  onPress={actions.clearActivity}
                />
              </Drawer.Footer>
            )}
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  );
}
