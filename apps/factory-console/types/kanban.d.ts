import type { ComponentType, PropsWithChildren, ReactNode } from 'react';

type Part<P = Record<string, unknown>> = ComponentType<
  PropsWithChildren<P & { className?: string }>
>;

export declare const Kanban: Part<{ size?: 'sm' | 'md' | 'lg' }> & {
  Column: Part;
  ColumnHeader: Part;
  ColumnIndicator: Part;
  ColumnTitle: Part;
  ColumnCount: Part;
  ColumnBody: Part;
  ScrollShadow: Part;
  CardList: <T extends object>(props: {
    'aria-label'?: string;
    items?: Iterable<T>;
    renderEmptyState?: () => ReactNode;
    children: ((item: T) => ReactNode) | ReactNode;
    className?: string;
  }) => ReactNode;
  Card: Part<{ id?: string; textValue?: string }>;
};
