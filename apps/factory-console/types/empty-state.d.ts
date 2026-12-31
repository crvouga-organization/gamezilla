import type { ComponentType, PropsWithChildren } from 'react';

type Part<P = Record<string, unknown>> = ComponentType<
  PropsWithChildren<P & { className?: string }>
>;

export declare const EmptyState: Part<{ size?: 'sm' | 'md' | 'lg' }> & {
  Header: Part;
  Media: Part<{ variant?: 'default' | 'icon' }>;
  Title: Part;
  Description: Part;
  Content: Part;
};
