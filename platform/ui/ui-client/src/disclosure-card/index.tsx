import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  CollapsiblePanel,
  CollapsibleTrigger,
  Collapsible as Disclosure,
} from '@ui-sdk/solid/collapsible';
import { createSignal, Show, untrack } from 'solid-js';
import { ChevronDownIcon } from '../icons';
import { useUiCue } from '../theme-context/index';
import styles from './disclosure-card.module.css';

export type DisclosureCardProps = {
  /** The card's name (`1 · Details`). */
  title: JSX.Element;
  /** One line on what the card holds, shown while it is closed. */
  summary?: JSX.Element | undefined;
  /** Open on first render (read once): a card that still needs filling in. */
  defaultOpen?: boolean | undefined;
  /** Rendered as the toggle's `data-testid`. */
  toggleTestId?: string | undefined;
  closeTestId?: string | undefined;
  inline?: boolean;

  children: JSX.Element;
  dataSet?: ComponentDataSet | undefined;
};

/**
 * `DisclosureCard` -- a card that keeps settings out of the way of the
 * work they describe.
 *
 * Closed, it is one row: the title, a one-line summary of what it holds
 * and a chevron, the whole row a button (`aria-expanded`). Open, its body
 * follows under the row. Use it for details a person sets once and then
 * works beside (a draft's title and description above its editor), so the
 * work itself is what fills the screen.
 */
export function DisclosureCard(props: DisclosureCardProps): JSX.Element {
  const cue = useUiCue();
  const [open, setOpen] = createSignal(
    untrack(() => props.defaultOpen === true)
  );
  return (
    <Disclosure
      open={open()}
      onOpenChange={(next) => {
        cue(next ? 'expand' : 'collapse');
        setOpen(next);
      }}
      render={(attrs) => <section {...attrs} />}
      class={`${styles['card']} ${props.inline ? styles['inline'] : 'cardPaint'}`}
      data-settings={props.inline ? 'inline' : undefined}
      {...dataAttrs({ component: 'DisclosureCard', ...props.dataSet })}
    >
      <CollapsibleTrigger
        type="button"
        class={styles['trigger']}
        data-testid={
          open() && props.closeTestId ? props.closeTestId : props.toggleTestId
        }
      >
        <span class={styles['heading']}>
          <span class={props.inline ? 'text textLabel' : 'text textHeading'}>
            {props.title}
          </span>
          <Show when={!open() && props.summary !== undefined}>
            <span
              class={`text textCaption text-text-secondary ${props.inline ? styles['summary'] : 'truncate'}`}
            >
              {props.summary}
            </span>
          </Show>
        </span>
        <span
          class={styles['chevron']}
          data-open={String(open())}
          aria-hidden="true"
        >
          <ChevronDownIcon size="md" />
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel class={`${styles['body']} disclosurePanel`}>
        {props.children}
      </CollapsiblePanel>
    </Disclosure>
  );
}
