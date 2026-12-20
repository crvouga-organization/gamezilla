import type { ComponentType, PropsWithChildren } from 'react';

type Part<P = unknown> = ComponentType<PropsWithChildren<P>>;
export declare const Timeline: Part<{ density: 'compact' }> & {
  Item: Part<{ status: 'danger' | 'current' | 'muted' }>;
  Rail: Part;
  Marker: Part;
  Connector: Part;
  Content: Part;
};
