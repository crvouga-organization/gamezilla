export type PortraitRequest = {
  readonly config: string;
  readonly size: number;
};

export const avatarContract = {
  name: 'avatar-svg',
  input(value: unknown): value is PortraitRequest {
    return (
      !!value &&
      typeof value === 'object' &&
      'config' in value &&
      typeof value.config === 'string' &&
      'size' in value &&
      typeof value.size === 'number' &&
      Number.isSafeInteger(value.size) &&
      value.size > 0 &&
      value.size <= 1024
    );
  },
  output(value: unknown): value is string {
    return typeof value === 'string' && value.startsWith('<svg');
  },
};
