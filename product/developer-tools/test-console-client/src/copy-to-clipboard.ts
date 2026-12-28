import { useClipboard } from '@platform/device-client/solid';
import { useOperation } from '@platform/ui-semantic-client/semantic-action';

export function useCopyToClipboard(subject: string, text: () => string) {
  const clipboard = useClipboard();
  return useOperation({
    operation: (allowDeparture) => {
      allowDeparture();
      return clipboard.writeText(text());
    },
    outcome: 'copy',
    labels: {
      idle: `Copy ${subject}`,
      success: `Copied ${subject}`,
      error: `Couldn't copy ${subject}`,
    },
  }).run;
}
