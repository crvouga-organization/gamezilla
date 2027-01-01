import { askBeforeLeaving } from '@platform/browser-client/web-page-lifecycle';
import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createComponent,
  createContext,
  createMemo,
  createSignal,
  untrack,
  useContext,
} from 'solid-js';

type PendingOperation = {
  pending: Accessor<boolean>;
  cancel: () => void;
};

type Registration = PendingOperation & { approved: boolean };
type Departure = {
  proceed: () => void;
  affected: readonly PendingOperation[] | undefined;
};

function clearedDeparture(
  departure: Departure | null,
  blocked: () => boolean
): Departure | null {
  if (departure === null) return null;
  const unfinished = departure.affected
    ? departure.affected.some((operation) => operation.pending())
    : blocked();
  return unfinished ? null : departure;
}

function interruptedBy(
  departure: Departure,
  entries: readonly Registration[]
): Registration[] {
  return entries.filter(
    (operation) =>
      operation.pending() &&
      (departure.affected === undefined ||
        departure.affected.some((item) => item.cancel === operation.cancel))
  );
}

function createPendingNavigation() {
  const [operations, setOperations] = createSignal<Registration[]>([]);
  const [destination, setDestination] = createSignal<Departure | null>(null);
  const blocked = createMemo(() =>
    operations().some((operation) => operation.pending() && !operation.approved)
  );
  const cleared = (): Departure | null =>
    clearedDeparture(destination(), blocked);
  createSteadyEffect(cleared, (departure) => {
    if (departure === null) return;
    setDestination(null);
    departure.proceed();
  });
  const register = (operation: PendingOperation): (() => void) => {
    const entry = { ...operation, approved: false };
    setOperations((entries) => [...entries, entry]);
    return () =>
      setOperations((entries) => entries.filter((item) => item !== entry));
  };
  const request = (
    proceed: () => void,
    affected?: readonly PendingOperation[]
  ): void => {
    if (!untrack(blocked)) {
      proceed();
      return;
    }
    if (untrack(destination) === null) setDestination({ proceed, affected });
  };
  const confirm = (): void => {
    const departure = untrack(destination);
    if (departure === null) return;
    const interrupted = interruptedBy(departure, untrack(operations));
    setDestination(null);
    for (const operation of interrupted) operation.approved = true;
    setOperations((entries) => [...entries]);
    for (const operation of interrupted) operation.cancel();
    departure.proceed();
  };
  return {
    blocked,
    pendingOperations: () =>
      operations().filter(
        (operation) => operation.pending() && !operation.approved
      ),
    confirming: () => destination() !== null,
    register,
    request,
    confirm,
    stay: () => setDestination(null),
  };
}

type PendingNavigation = ReturnType<typeof createPendingNavigation>;

const PendingNavigationContext = createContext<PendingNavigation | null>(null);

export const AskBeforeLeavingContext = createContext(askBeforeLeaving);

type OperationScope = Pick<
  PendingNavigation,
  'blocked' | 'register' | 'pendingOperations'
>;
export const PendingOperationScopeContext =
  createContext<OperationScope | null>(null);

export function createPendingOperationScope(): OperationScope {
  const parent = useContext(PendingOperationScopeContext);
  const local = createPendingNavigation();
  return {
    blocked: local.blocked,
    pendingOperations: local.pendingOperations,
    register(operation: PendingOperation) {
      const unregister = local.register(operation);
      const unregisterParent = parent?.register(operation);
      return () => {
        unregister();
        unregisterParent?.();
      };
    },
  };
}

export function usePendingNavigation(): PendingNavigation | undefined {
  return useContext(PendingNavigationContext) ?? undefined;
}

export function usePendingOperation(
  pending: Accessor<boolean>,
  cancel: () => void
): void {
  const navigation = usePendingNavigation();
  const scope = useContext(PendingOperationScopeContext);
  createSteadyEffect(createMemo(pending), (isPending) => {
    if (!isPending) return undefined;
    const leaveNavigation = navigation?.register({ pending, cancel });
    const leaveScope = scope?.register({ pending, cancel });
    return () => {
      leaveNavigation?.();
      leaveScope?.();
    };
  });
}

export function useConfirmNavigation(): PendingNavigation['request'] {
  const navigation = usePendingNavigation();
  return (proceed, affected) => {
    if (navigation) navigation.request(proceed, affected);
    else proceed();
  };
}

export function PendingNavigationProvider(props: {
  children: JSX.Element;
}): JSX.Element {
  const navigation = createPendingNavigation();
  const ask = useContext(AskBeforeLeavingContext);
  createSteadyEffect(
    () => navigation.blocked(),
    (blocked) =>
      blocked ? ask(() => navigation.pendingOperations().length > 0) : undefined
  );
  return createComponent(PendingNavigationContext, {
    value: navigation,
    get children() {
      return props.children;
    },
  });
}
