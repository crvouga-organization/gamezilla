import type { ComponentType, PropsWithChildren } from 'react';

export declare const Segment: ComponentType<
  PropsWithChildren<{
    'aria-label': string;
    size?: 'sm' | 'md' | 'lg';
    selectedKey: string;
    onSelectionChange: (key: string | number) => void;
    className?: string;
  }>
> & {
  Item: ComponentType<PropsWithChildren<{ id: string; className?: string }>>;
};
