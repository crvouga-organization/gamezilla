import type { ComponentType, PropsWithChildren } from 'react';

type Part<P = Record<string, unknown>> = ComponentType<
  PropsWithChildren<P & { className?: string }>
>;

export declare const Widget: Part & {
  Header: Part;
  Title: Part;
  Description: Part;
  Content: Part;
  Footer: Part;
};
