import { createSteadyEffect } from '@platform/clock-client/steady';
import { defineContext } from '@platform/solid-context-client/define-context';
import { useCan } from '@product/permissions-client/use-can';
import { PERMISSION } from '@product/permissions-shared/permission-catalog';
import type { JSX } from '@solidjs/web';
import { type Accessor, createSignal, onCleanup } from 'solid-js';

const NO_BILLING: Accessor<boolean> = () => false;

const BillingAccessContext = defineContext<Accessor<boolean>>('BillingAccess');

type BillingAccessPublisher = (read: Accessor<boolean>) => void;

const BillingAccessPublisherContext = defineContext<BillingAccessPublisher>(
  'BillingAccessPublisher'
);

export function useCanViewBilling(): Accessor<boolean> {
  return BillingAccessContext.useOptional() ?? NO_BILLING;
}

export function BillingAccessRoot(props: {
  readonly children: JSX.Element;
}): JSX.Element {
  const [source, setSource] = createSignal<{ read: Accessor<boolean> }>({
    read: NO_BILLING,
  });
  const publish: BillingAccessPublisher = (read) => setSource({ read });
  const canView = (): boolean => source().read();
  return (
    <BillingAccessPublisherContext.Provider value={publish}>
      <BillingAccessContext.Provider value={canView}>
        {props.children}
      </BillingAccessContext.Provider>
    </BillingAccessPublisherContext.Provider>
  );
}

export function BillingAccessLiveBridge(): JSX.Element {
  const publish = BillingAccessPublisherContext.useOptional();
  const canView = useCan(PERMISSION.billingView);
  createSteadyEffect(
    () => canView,
    (read) => {
      publish?.(read);
    }
  );
  onCleanup(() => {
    publish?.(NO_BILLING);
  });
  return null;
}
