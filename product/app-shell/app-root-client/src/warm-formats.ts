import { dateTimeFormat } from '@platform/intl-format-client/intl-format';
import { yieldForPrewarm } from './turn-gap';

export async function warmFormats(
  signal: AbortSignal,
  yieldTurn = () => yieldForPrewarm(signal)
): Promise<void> {
  await yieldTurn();
  if (!signal.aborted) dateTimeFormat(undefined);
}
