import type { ComponentType, PropsWithChildren, ReactNode } from 'react';

type Part<P = Record<string, unknown>> = ComponentType<
  PropsWithChildren<P & { className?: string }>
>;

export declare const Sidebar: Part & {
  Provider: Part<{
    variant?: 'sidebar' | 'floating' | 'inset';
    collapsible?: 'icon' | 'none' | 'offcanvas';
    toggleShortcut?: string | false | null;
  }>;
  Header: Part;
  Content: Part;
  Footer: Part;
  Group: Part;
  GroupLabel: Part;
  Menu: Part<{ 'aria-label'?: string }>;
  MenuItem: Part<{
    id?: string;
    textValue?: string;
    isCurrent?: boolean;
    onAction?: () => void;
  }>;
  MenuIcon: Part;
  MenuLabel: Part;
  MenuChip: Part;
  Separator: Part;
  Rail: ComponentType<{ className?: string }>;
  Trigger: ComponentType<{
    'aria-label'?: string;
    className?: string;
    children?: ReactNode;
  }>;
  Main: Part;
  Mobile: Part;
};
