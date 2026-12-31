import { storedText } from '@product/moderation-shared/stored-text';
import type { Accessor } from 'solid-js';
import { useProfileUsername } from './use-profile-column';

export function useOwnName(playerId: Accessor<string>): Accessor<string> {
  const { value, isLoading } = useProfileUsername(playerId);
  return () => (isLoading() ? '' : (storedText(value()) ?? ''));
}
