import { deferredModule } from '@platform/async-shared/deferred';
import type { ModerationRules } from '@product/moderation-shared/moderation-rules';
import { stageTabImports, yieldForPrewarm } from './turn-gap';

const POLICY = deferredModule(
  () => import('@product/moderation-shared/policy')
);

export async function warmModeration(args: {
  readonly rules: Pick<ModerationRules, 'ready'>;
  readonly signal: AbortSignal;
  readonly loadSteps?: () => Promise<readonly (() => void)[]>;
  readonly yieldTurn?: () => Promise<void>;
}): Promise<void> {
  const disposed = (): boolean => args.signal.aborted;
  const yieldTurn = args.yieldTurn ?? (() => yieldForPrewarm(args.signal));
  const loadSteps =
    args.loadSteps ??
    (() => POLICY.load().then((policy) => policy.MODERATION_WARM_STEPS));
  let steps: readonly (() => void)[] = [];
  await stageTabImports(
    [
      async () => {
        await args.rules.ready?.();
        steps = await loadSteps();
      },
    ],
    disposed,
    yieldTurn
  );
  await stageTabImports(
    steps.map((step) => async () => step()),
    disposed,
    yieldTurn
  );
}
