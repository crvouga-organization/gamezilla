import { seedHarnessChessPuzzlesWeb } from '@product/chess-puzzle-harness/seed-harness-chess-puzzles-web';
import type { ProductHarnessCommand } from '@platform/harness-console-shared/ports';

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
