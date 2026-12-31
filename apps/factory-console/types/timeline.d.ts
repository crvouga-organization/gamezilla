import type { ComponentType, PropsWithChildren } from 'react';

type Part<P = Record<string, unknown>> = ComponentType<
  PropsWithChildren<P & { className?: string }>
>;

export declare const Timeline: Part<{ density?: 'compact' | 'comfortable' }> & {
  Item: Part<{
    status?: 'current' | 'danger' | 'default' | 'muted' | 'success' | 'warning';
  }>;
  Rail: Part;
  Marker: Part;
  Connector: Part;
  Content: Part;
};
