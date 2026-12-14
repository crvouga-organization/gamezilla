import { useReturn } from '@pkgs/ui-semantic-client-ts/semantic-page';

export function useLeaveProfileEditor(): () => void {
  return useReturn('/profile/edit');
}
