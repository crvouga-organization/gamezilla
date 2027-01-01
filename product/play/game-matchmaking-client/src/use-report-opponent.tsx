import { useLingui } from '@platform/lingui-solid-client/macro';
import { useMutationClient } from '@platform/sync-engine-client/mutation-client-context';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import {
  OPPONENT_REPORT_LIMIT,
  OPPONENT_REPORT_TOO_EARLY,
  OPPONENT_REPORT_UNAVAILABLE,
  reportOpponentMutation,
} from '@product/game-matchmaking-shared/match-result-mutations';

export function useReportOpponent(gameId: () => string | undefined) {
  const { t } = useLingui();
  const client = useMutationClient();

  function refusal(code: string | undefined): Error {
    if (code === OPPONENT_REPORT_LIMIT)
      return explained(
        t`You've sent every report you can send today. Try again tomorrow.`
      );
    if (code === OPPONENT_REPORT_TOO_EARLY)
      return explained(
        t`This result is still being saved. Try again in a moment.`
      );
    if (code === OPPONENT_REPORT_UNAVAILABLE)
      return explained(t`You can’t report this player for this match.`);
    return new Error('The report was not saved.');
  }

  return async (userId: string): Promise<void> => {
    const id = gameId();
    if (!id || !userId) throw refusal(OPPONENT_REPORT_UNAVAILABLE);
    const result = await client.mutate(reportOpponentMutation, {
      gameId: id,
      userId,
    });
    if (!result.ok) throw refusal(result.failures[0]?.code);
  };
}
