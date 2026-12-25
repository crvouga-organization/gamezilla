import { useReturn } from '@platform/ui-semantic-client/semantic-page';

export function useLeaveProfileEditor(): () => void {
  return useReturn('/profile/edit');
}
