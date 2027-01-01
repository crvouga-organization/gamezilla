import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  useContext,
} from 'solid-js';

const SCREEN_TITLE_REVEAL_OFFSET = 40;

function shouldShowTopBarTitle(scrollY: number): boolean {
  return scrollY >= SCREEN_TITLE_REVEAL_OFFSET;
}

export type ScreenTitleContextValue = {
  title: Accessor<JSX.Element>;
  showInTopBar: Accessor<boolean>;
  setScrollY: (y: number) => void;
};

const ScreenTitleContext = createContext<ScreenTitleContextValue | null>(null);

export type ScreenTitleProviderProps = {
  title: JSX.Element;
  children: JSX.Element;
};

export function ScreenTitleProvider(
  props: ScreenTitleProviderProps
): JSX.Element {
  const [showInTopBar, setShowInTopBar] = createSignal(false);
  const value: ScreenTitleContextValue = {
    title: () => props.title,
    showInTopBar,
    setScrollY: (y) => setShowInTopBar(shouldShowTopBarTitle(y)),
  };
  return (
    <ScreenTitleContext value={value}>{props.children}</ScreenTitleContext>
  );
}

export function useScreenTitleContext(): ScreenTitleContextValue | null {
  return useContext(ScreenTitleContext);
}

export function useRequiredScreenTitleContext(): ScreenTitleContextValue {
  const ctx = useScreenTitleContext();
  if (ctx === null) {
    throw new Error(
      'ScreenLargeTitle / useScreenTitleScroll require ScreenTitleProvider (ScreenBase largeTitle)'
    );
  }
  return ctx;
}

export type ScreenTitleScrollProps = {
  onScroll: (event: Event) => void;
};

export function useScreenTitleScroll(): ScreenTitleScrollProps {
  const { setScrollY } = useRequiredScreenTitleContext();
  return {
    onScroll: (event) => {
      const target = event.currentTarget;
      if (target instanceof HTMLElement) setScrollY(target.scrollTop);
    },
  };
}
