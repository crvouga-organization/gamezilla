import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  type Setter,
  useContext,
} from 'solid-js';

export type SpaceManagementPage =
  | { readonly area: 'people'; readonly tab: 'people' }
  | {
      readonly area: 'settings';
      readonly tab: 'general' | 'sound' | 'people';
    };

export const SPACE_SETTINGS_HOME: Readonly<
  Record<'manager' | 'member', SpaceManagementPage>
> = {
  manager: { area: 'settings', tab: 'general' },
  member: { area: 'settings', tab: 'sound' },
};

const Management =
  createContext<
    readonly [
      Accessor<SpaceManagementPage | null>,
      Setter<SpaceManagementPage | null>,
    ]
  >();

export function SpaceManagementProvider(props: {
  readonly spaceId: string;
  readonly children: JSX.Element;
}): JSX.Element {
  const [page, setPage] = createSignal<SpaceManagementPage | null>(() => {
    void props.spaceId;
    return null;
  });
  return <Management value={[page, setPage]}>{props.children}</Management>;
}

export function useSpaceManagement() {
  return useContext(Management);
}
