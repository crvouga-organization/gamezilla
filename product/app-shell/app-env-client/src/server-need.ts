import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createComponent,
  createContext,
  createSignal,
  onCleanup,
  useContext,
} from 'solid-js';
import { useOptionalClientEnv } from './client-env-context';

const whileShown = (): boolean => true;

type ServerNeedSink = (reason: string) => void;

const ServerNeedSinkContext = createContext<ServerNeedSink | null>(null);

export function ServerNeedSinkProvider(props: {
  readonly onNeed: ServerNeedSink;
  readonly children: JSX.Element;
}): JSX.Element {
  return createComponent(ServerNeedSinkContext, {
    get value() {
      return props.onNeed;
    },
    get children() {
      return props.children;
    },
  });
}

export function useServerNeed(
  reason: string,
  isNeeded: Accessor<boolean> = whileShown
): void {
  const demand = useOptionalClientEnv()?.serverDemand;
  const sink = useContext(ServerNeedSinkContext);
  createSteadyEffect(isNeeded, (needed) => {
    if (!needed) return;
    demand?.need(reason);
    sink?.(reason);
  });
}

export function useServerIsNeeded(): Accessor<boolean> {
  const demand = useOptionalClientEnv()?.serverDemand;
  if (demand === undefined || demand.isNeeded()) return () => true;
  const [needed, setNeeded] = createSignal(false);
  onCleanup(demand.onNeeded(() => setNeeded(true)));
  return needed;
}
