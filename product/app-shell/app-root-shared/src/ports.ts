export type DevMenuItem = {
  readonly name: string;
  readonly callback: () => void;
  readonly shouldCollapse?: boolean;
};

export type DevMenuPort = {
  readonly registerItems: (items: readonly DevMenuItem[]) => Promise<void>;
};
