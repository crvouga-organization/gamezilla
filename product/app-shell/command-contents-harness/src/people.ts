export const MODERATOR = 'moderator';
export const GUESTS = ['guest', 'visitor'] as const;
export const MEMBERS = ['ada', 'ben', 'cleo', MODERATOR] as const;
export const NOBODY = 'nobody';
export const SECOND_DEVICE = 'ada-tablet';
export const READERS: readonly string[] = [
  'ada',
  SECOND_DEVICE,
  'ben',
  'cleo',
  'guest',
];
export const DEVICE_NAMES: readonly string[] = [
  ...MEMBERS,
  SECOND_DEVICE,
  ...GUESTS,
  NOBODY,
];

export type Device = {
  readonly name: string;
  readonly person: string;
  readonly id: string;
  readonly member: string;
  readonly hasAccount: boolean;
};
