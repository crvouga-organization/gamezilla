import type { ComponentType, PropsWithChildren, ReactNode } from 'react';

type Part<P = Record<string, unknown>> = ComponentType<
  PropsWithChildren<P & { className?: string }>
>;

export declare const Command: Part & {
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
