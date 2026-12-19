export interface RewardProvider {
  platform: 'web' | 'android' | 'ios';
  play: (placement: string, ticket: string) => Promise<void>;
}
let native: RewardProvider | undefined;
export function registerRewardProvider(provider: RewardProvider) {
  native = provider;
}
export function rewardProvider() {
  return native;
}
