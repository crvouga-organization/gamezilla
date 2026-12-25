import type { ComponentProps, ComponentType, PropsWithChildren } from 'react';

export declare const NativeSelect: ComponentType<PropsWithChildren> & {
  Trigger: ComponentType<ComponentProps<'select'>>;
  Option: ComponentType<ComponentProps<'option'>>;
};
