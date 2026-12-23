export type TabChannel = {
  readonly post: (data: unknown) => void;
  readonly listen: (hear: (data: unknown) => void) => void;
  readonly close: () => void;
};

export type TabChannels = {
  readonly open: (name: string) => TabChannel;
};
