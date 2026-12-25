import type { ComponentType, PropsWithChildren } from 'react';

export declare const Segment: ComponentType<
  PropsWithChildren<{
    'aria-label': string;
    selectedKey: string;
    onSelectionChange: (key: string | number) => void;
  }>
> & {
  Item: ComponentType<PropsWithChildren<{ id: string }>>;
};
