import type { JSX } from '@solidjs/web';
import { type Accessor, createContext, untrack, useContext } from 'solid-js';
import type { SwipeDismissHandle } from '../presence';

const ModalTitleIdContext = createContext<string | null>(null);
const ModalEndingContext = createContext<Accessor<'' | undefined>>(
  () => undefined
);

export type ModalTitleIdProviderProps = {
  id: string;
  endingStyle?: Accessor<'' | undefined> | undefined;
  children: JSX.Element;
};

/**
 * Links a surface's dialog host to its visible title: `ModalRoot` provides a
 * generated id, headers (`ModalHeader`,
 * `ResponsiveSurfaceHeader`) stamp it on their title node, and the
 * `FocusTrap` host points `aria-labelledby` at it.
 */
export function ModalTitleIdProvider(
  props: ModalTitleIdProviderProps
): JSX.Element {
  const id = untrack(() => props.id);
  const ending = () => props.endingStyle?.();
  return (
    <ModalEndingContext value={ending}>
      <ModalTitleIdContext value={id}>{props.children}</ModalTitleIdContext>
    </ModalEndingContext>
  );
}

export function useModalTitleId(): string | undefined {
  return useContext(ModalTitleIdContext) ?? undefined;
}

export function useModalEndingStyle(): Accessor<'' | undefined> {
  return useContext(ModalEndingContext);
}

export type ModalDismissSwipe = Pick<
  SwipeDismissHandle,
  'surfaceRef' | 'style' | 'attrs'
>;

export const ModalDismissContext = createContext<ModalDismissSwipe | null>(
  null
);

export function useModalDismissSwipe(): ModalDismissSwipe | null {
  return useContext(ModalDismissContext);
}
