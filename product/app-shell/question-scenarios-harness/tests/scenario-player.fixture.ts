import { present } from '@platform/assert-shared/present';
import type { GeneratedBatch } from '@platform/exploratory-testing-shared/exploration-batch';
import { generatedScenarios } from '@platform/exploratory-testing-shared/exploration-batch';
import type { ExploratoryScenario } from '@platform/exploratory-testing-shared/exploratory-scenarios';
import { startingPoint } from '@product/product-server-harness/starting-point';
import { QUESTION_TARGETS } from '../src/targets';

export type Order =
  | { readonly kind: 'batch'; readonly batch: GeneratedBatch }
  | { readonly kind: 'play'; readonly run: number };

const target = present(QUESTION_TARGETS[0], 'the target about questions');

function takeOrders(): void {
  let scenarios: Promise<readonly ExploratoryScenario[]> = Promise.resolve([]);

  async function play(run: number): Promise<void> {
    const generated = await scenarios;
    const scenario = present(generated[run], 'a scenario of this batch');
    process.send?.(await scenario.execute());
  }

  process.on('message', (order: Order) => {
    if (order.kind === 'batch')
      scenarios = generatedScenarios(target, order.batch);
    else void play(order.run);
  });
  process.on('disconnect', () => process.exit(0));
}

takeOrders();
await startingPoint();
