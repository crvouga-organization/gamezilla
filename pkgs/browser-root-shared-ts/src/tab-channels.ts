export type TabChannel = {
  readonly post: (data: unknown) => void;
  readonly listen: <T>(hear: (data: T) => void) => void;
  readonly close: () => void;
};

export type TabChannels = {
  readonly open: (name: string) => TabChannel;
};
