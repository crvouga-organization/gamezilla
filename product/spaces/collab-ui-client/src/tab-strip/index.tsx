import { useLingui } from '@platform/lingui-solid-client/macro';
import { IconButton } from '@platform/ui-client/icon-button';
import { LayoutGridIcon, PlusIcon, XIcon } from '@platform/ui-client/icons';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import styles from './space-tab-strip.module.css';

export type SpaceTabItem = {
  readonly spaceId: string;
  readonly title: string;
  readonly active: boolean;
  readonly realtime?: boolean | undefined;
  readonly controlState?:
    | 'controlling'
    | 'spectating'
    | 'released'
    | 'none'
    | undefined;
  readonly canClose?: boolean | undefined;
};

export type SpaceTabStripProps = {
  readonly tabs: readonly SpaceTabItem[];
  readonly onSelect: (spaceId: string) => void;
  readonly onClose: (spaceId: string) => void;
  readonly onNewTab?: (() => void) | undefined;
  readonly onShowOverview?: (() => void) | undefined;
};

function SpaceTabPill(props: {
  readonly tab: SpaceTabItem;
  readonly onSelect: (spaceId: string) => void;
  readonly onClose: (spaceId: string) => void;
}): JSX.Element {
  const { t } = useLingui();
  return (
    <div
      class={styles['tab']}
      data-active={props.tab.active ? 'true' : undefined}
      data-testid={`space-tab-${props.tab.spaceId}`}
    >
      <button
        type="button"
        role="tab"
        aria-selected={props.tab.active ? 'true' : 'false'}
        class={styles['tabSelect']}
        onClick={() => props.onSelect(props.tab.spaceId)}
      >
        <span
          class={styles['dot']}
          data-realtime={props.tab.realtime ? 'true' : undefined}
          data-control={props.tab.controlState}
          aria-hidden="true"
        />
        <span class={styles['title']}>{props.tab.title}</span>
      </button>
      <Show when={props.tab.canClose !== false}>
        <IconButton
          label={t`Close ${props.tab.title}`}
          size="sm"
          tooltip="none"
          cue="press-secondary"
          onClick={() => props.onClose(props.tab.spaceId)}
          dataSet={{ testid: `space-tab-close-${props.tab.spaceId}` }}
        >
          <XIcon size="sm" color="icon" />
        </IconButton>
      </Show>
    </div>
  );
}

/**
 * Ephemeral browser-style tab strip for open spaces: switch between spaces,
 * open a disposable new tab (`+`), jump to the spaces grid, or close a tab
 * directly (`×`).
 */
export function SpaceTabStrip(props: SpaceTabStripProps): JSX.Element {
  const { t } = useLingui();
  return (
    <div
      class={styles['strip']}
      data-component="SpaceTabStrip"
      data-testid="space-tab-strip"
    >
      <Show when={props.onShowOverview} keyed>
        {(onShowOverview) => (
          <div class={styles['actions']}>
            <IconButton
              label={t`All spaces`}
              size="sm"
              tooltip="default"
              cue="press-secondary"
              onClick={onShowOverview}
              dataSet={{ testid: 'space-tab-overview' }}
            >
              <LayoutGridIcon size="sm" color="icon" />
            </IconButton>
          </div>
        )}
      </Show>
      <div class={styles['tabs']} role="tablist" aria-label={t`Open spaces`}>
        <For each={props.tabs}>
          {(tab) => (
            <SpaceTabPill
              tab={tab}
              onSelect={props.onSelect}
              onClose={props.onClose}
            />
          )}
        </For>
      </div>
      <Show when={props.onNewTab} keyed>
        {(onNewTab) => (
          <div class={styles['actions']}>
            <IconButton
              label={t`New space tab`}
              size="sm"
              tooltip="default"
              cue="press-secondary"
              onClick={onNewTab}
              dataSet={{ testid: 'space-tab-new' }}
            >
              <PlusIcon size="sm" color="icon" />
            </IconButton>
          </div>
        )}
      </Show>
    </div>
  );
}
