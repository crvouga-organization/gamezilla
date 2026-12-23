import styles from '@platform/game-ui-client/game-ui.module.css';
import { ChevronDownIcon } from '@platform/ui-client/icons';
import { useUiCue } from '@platform/ui-client/theme-context';
import type { ComponentDataSet } from '@platform/ui-shared/component-id';
import { dataAttrs } from '@platform/ui-shared/component-id';
import type { JSX } from '@solidjs/web';
import {
  CollapsiblePanel,
  CollapsibleTrigger,
  Collapsible as Disclosure,
} from '@ui-sdk/solid/collapsible';
import { createSignal } from 'solid-js';

/**
 * Secondary choices stay in context, with native keyboard and focus
 * semantics. A hairline heads it, setting it apart from what is above;
 * `rule={false}` drops it where a card's own footer rule already does.
 */
export function GameDisclosure(props: {
  title: JSX.Element;
  children: JSX.Element;
  rule?: boolean | undefined;
  dataSet?: ComponentDataSet;
}): JSX.Element {
  const cue = useUiCue();
  const [open, setOpen] = createSignal(false);
  return (
    <Disclosure
      open={open()}
      onOpenChange={(next) => {
        cue(next ? 'expand' : 'collapse');
        setOpen(next);
      }}
      class={styles['disclosure']}
      data-rule={String(props.rule !== false)}
      {...dataAttrs({ component: 'GameDisclosure' })}
    >
      <CollapsibleTrigger
        type="button"
        class={`${styles['disclosureTrigger']} text textLabel`}
        {...dataAttrs({ component: 'GameDisclosureTrigger', ...props.dataSet })}
      >
        {props.title}
        <span
          class={styles['chevron']}
          data-open={String(open())}
          aria-hidden="true"
        >
          <ChevronDownIcon size="md" />
        </span>
      </CollapsibleTrigger>
      <CollapsiblePanel class={`${styles['disclosureBody']} disclosurePanel`}>
        {props.children}
      </CollapsiblePanel>
    </Disclosure>
  );
}
