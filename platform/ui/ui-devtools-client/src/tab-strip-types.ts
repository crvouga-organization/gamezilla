import type { IconComponent } from '@platform/ui-client/create-icon';

export type TabStripItem = {
  readonly id: string;
  readonly label: string;
  readonly icon?: IconComponent | undefined;
  readonly onClose?: (() => void) | undefined;
};
