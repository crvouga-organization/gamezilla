declare module '@heroui-pro/react/command' {
  import type { ComponentType, PropsWithChildren, ReactNode } from 'react';

  type Part<P = Record<string, unknown>> = ComponentType<
    PropsWithChildren<P & { className?: string }>
  >;

  export const Command: Part & {
    Backdrop: Part<{
      isOpen?: boolean;
      variant?: 'opaque' | 'blur' | 'transparent';
      onOpenChange?: (open: boolean) => void;
    }>;
    Container: Part<{ size?: 'sm' | 'md' | 'lg' }>;
    Dialog: Part;
    Header: Part;
    InputGroup: Part & {
      Prefix: Part;
      Input: ComponentType<{ placeholder?: string; className?: string }>;
      ClearButton: ComponentType<{ className?: string }>;
    };
    List: Part<{ renderEmptyState?: () => ReactNode }>;
    Group: Part<{ heading?: ReactNode }>;
    Item: Part<{ id?: string; textValue?: string; onAction?: () => void }>;
    Separator: ComponentType<{ className?: string }>;
    Footer: Part;
  };
}

declare module '@heroui-pro/react/empty-state' {
  import type { ComponentType, PropsWithChildren } from 'react';

  type Part<P = Record<string, unknown>> = ComponentType<
    PropsWithChildren<P & { className?: string }>
  >;

  export const EmptyState: Part<{ size?: 'sm' | 'md' | 'lg' }> & {
    Header: Part;
    Media: Part<{ variant?: 'default' | 'icon' }>;
    Title: Part;
    Description: Part;
    Content: Part;
  };
}

declare module '@heroui-pro/react/kanban' {
  import type { ComponentType, PropsWithChildren, ReactNode } from 'react';

  type Part<P = Record<string, unknown>> = ComponentType<
    PropsWithChildren<P & { className?: string }>
  >;

  export const Kanban: Part<{ size?: 'sm' | 'md' | 'lg' }> & {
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
}

declare module '@heroui-pro/react/segment' {
  import type { ComponentType, PropsWithChildren } from 'react';

  export const Segment: ComponentType<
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
}

declare module '@heroui-pro/react/sidebar' {
  import type { ComponentType, PropsWithChildren, ReactNode } from 'react';

  type Part<P = Record<string, unknown>> = ComponentType<
    PropsWithChildren<P & { className?: string }>
  >;

  export const Sidebar: Part & {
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
}

declare module '@heroui-pro/react/timeline' {
  import type { ComponentType, PropsWithChildren } from 'react';

  type Part<P = Record<string, unknown>> = ComponentType<
    PropsWithChildren<P & { className?: string }>
  >;

  export const Timeline: Part<{ density?: 'compact' | 'comfortable' }> & {
    Item: Part<{
      status?:
        | 'current'
        | 'danger'
        | 'default'
        | 'muted'
        | 'success'
        | 'warning';
    }>;
    Rail: Part;
    Marker: Part;
    Connector: Part;
    Content: Part;
  };
}

declare module '@heroui-pro/react/widget' {
  import type { ComponentType, PropsWithChildren } from 'react';

  type Part<P = Record<string, unknown>> = ComponentType<
    PropsWithChildren<P & { className?: string }>
  >;

  export const Widget: Part & {
    Header: Part;
    Title: Part;
    Description: Part;
    Content: Part;
    Footer: Part;
  };
}
