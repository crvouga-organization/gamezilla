import {
  beginMatchCheck,
  verifyMatchCheck,
} from '@product/app-shell-harness/matchmaking-health';
import { Then, When } from './define';

When(
  'the last monitor searches for a {word} match',
  async (world, id: string) => {
    world.matchCheck = await beginMatchCheck(
      id,
      world.journey,
      world.anotherPlayer
    );
  }
);

Then(
  'every monitor sees the same ongoing match with a distinct side within {int} seconds',
  async (world, seconds: number) => {
    if (!world.matchCheck) throw new Error('No matchmaking search started');
    await verifyMatchCheck(world.matchCheck, seconds * 1000);
  }
);
