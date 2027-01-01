import { type JSX, Portal } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  onCleanup,
  Show,
  useContext,
} from 'solid-js';

type Vacancy = Accessor<HTMLElement | undefined>;

function createGuidanceSlot() {
  const [current, setCurrent] = createSignal<Vacancy>();
  const register = (vacant: Vacancy) => {
    setCurrent(() => vacant);
  };
  const drop = (vacant: Vacancy) =>
    setCurrent((now) => (now === vacant ? undefined : now));
  return { register, drop, target: () => current()?.() };
}

const Slot = createContext<ReturnType<typeof createGuidanceSlot> | null>(null);

export function PuzzleGuidanceProvider(props: { children: JSX.Element }) {
  const slot = createGuidanceSlot();
  return <Slot value={slot}>{props.children}</Slot>;
}

export function useGuidanceTarget(vacant: Accessor<boolean>) {
  const slot = useContext(Slot);
  let host: HTMLElement | undefined;
  const target = () => (vacant() ? host : undefined);
  onCleanup(() => slot?.drop(target));
  return (element: HTMLElement) => {
    host = element;
    slot?.register(target);
  };
}

/** Places puzzle instructions in the active stage slot and renders the fallback when no slot is mounted. */
export function PuzzleGuidance(props: {
  children: JSX.Element;
  fallback: JSX.Element;
}) {
  const slot = useContext(Slot);
  return (
    <Show when={slot?.target()} fallback={props.fallback}>
      {(target) => <Portal mount={target()}>{props.children}</Portal>}
    </Show>
  );
}
