import type { ProductHarnessCommand } from '@platform/test-console-shared/ports';
import { seedHarnessChessPuzzlesWeb } from '@product/chess-puzzle-harness/seed-harness-chess-puzzles-web';

export function createProductHarnessChessCommands(): ProductHarnessCommand[] {
  return [
    {
      id: 'seed-chess-puzzles',
      label: 'Seed chess puzzles',
      async run(ctx) {
        await seedHarnessChessPuzzlesWeb({
          sqlClient: ctx.serverSql,
          now: ctx.now,
          createId: ctx.createId,
          ...(ctx.notifySyncWake !== undefined
            ? { notifySyncWake: ctx.notifySyncWake }
            : {}),
        });
      },
    },
  ];
}
