import { useLingui } from '@platform/lingui-solid-client/macro';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { Button } from '../button/index';
import type { IconComponent } from '../create-icon/index';
import {
  type EmptyStateAction,
  emptyStateActionDataSet,
} from '../empty-state/index';
import { Notice, type NoticeTone } from '../notice/index';

export type ActionNoticeProps = {
  readonly title: JSX.Element;
  readonly body?: JSX.Element;
  /** Defaults to `neutral`. */
  readonly tone?: NoticeTone | undefined;
  readonly icon?: IconComponent | undefined;
  readonly action?: EmptyStateAction | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

/** An inline explanation and a quiet way forward, beside existing content. */
export function ActionNotice(props: ActionNoticeProps): JSX.Element {
  return (
    <Notice
      tone={props.tone}
      icon={props.icon}
      dataSet={{ component: 'ActionNotice', ...props.dataSet }}
    >
      <div class="box min-w-0 gap-3 sm:flex-row sm:items-center sm:gap-4">
        <div class="box flex-1 min-w-0 gap-1">
          <p class="text textLabel">{props.title}</p>
          <Show when={props.body !== undefined && props.body !== null}>
            <p class="text textCaption text-text-secondary">{props.body}</p>
          </Show>
        </div>
        <Show when={props.action}>
          {(action) => (
            <div class="box shrink-0 self-start sm:self-auto">
              <Button
                title={action().label}
                onClick={() => action().onClick()}
                intent="neutral"
                variant="outline"
                size="sm"
                dataSet={emptyStateActionDataSet(props.dataSet)}
              />
            </div>
          )}
        </Show>
      </div>
    </Notice>
  );
}

export type OutdatedNoticeProps = {
  readonly retry: () => void;
  /** When the content still on screen was read. */
  readonly asOf?: string | undefined;
  readonly dataSet?: ComponentDataSet | undefined;
};

/** A refresh failed and earlier content stays on screen: the same notice wherever that happens. */
export function OutdatedNotice(props: OutdatedNoticeProps): JSX.Element {
  const { t } = useLingui();
  return (
    <ActionNotice
      tone="warning"
      title={t`This may be out of date`}
      body={
        props.asOf === undefined
          ? t`The latest could not be loaded. Check your connection and try again.`
          : t`This is from ${props.asOf}. Check your connection and try again.`
      }
      action={{ label: t`Try again`, onClick: () => props.retry() }}
      dataSet={props.dataSet}
    />
  );
}
