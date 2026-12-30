import { stepsFor } from '@platform/gherkin-shared/registry';
import {
  feed,
  help,
  history,
  keepSolving,
  practice,
  savedWrong,
} from '@product/app-shell-harness/journey-puzzle-return';
import { watch } from '@product/app-shell-harness/journey-puzzle-watch';
import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';

const { When, Then } = stepsFor<AppWorld>();
When(
  'a host leaves a wrong move to check their profile and reopens chess puzzles in the same space',
  async (w) =>
    start(
      w,
      'Returning to a puzzle observes the saved wrong-move result',
      savedWrong
    )
);
Then('the same puzzle still shows the wrong move', async (w) =>
  finish(w, 'Returning to a puzzle observes the saved wrong-move result')
);
When(
  'after a wrong move a solver retries, asks for both hints and revisits the opening position before solving',
  async (w) => start(w, 'Hints, wrong moves and review keep one attempt', help)
);
Then(
  'the solver finishes the same puzzle with one rated start and keeps the original failure',
  async (w) => finish(w, 'Hints, wrong moves and review keep one attempt')
);
When(
  'a guest solves their twentieth rated puzzle of the day and asks for another',
  async (w) => start(w, 'A guest keeps solving without signing in', keepSolving)
);
Then(
  'the guest can play a different rated puzzle immediately without signing in',
  async (w) => finish(w, 'A guest keeps solving without signing in')
);
When(
  'a spectator disconnects during a puzzle, catches up with the host’s move and sees the host stop the space',
  async (w) =>
    start(w, 'A watched board catches up then its space stops', watch)
);
Then(
  'the spectator can return to the lobby from the stopped space',
  async (w) => finish(w, 'A watched board catches up then its space stops')
);
When(
  'Alice previews the highest rating offset, tries to go higher, then saves an offset of 50 points',
  async (w) =>
    start(w, 'Preview and save a puzzle feed then keep playing', feed)
);
Then(
  'Alice can continue playing and the feed retains the 50 point offset',
  async (w) => finish(w, 'Preview and save a puzzle feed then keep playing')
);
When(
  'a guest returns to solved puzzle 01Xbe through a shared link',
  async (w) =>
    start(
      w,
      'A shared puzzle opens in practice without another rated start',
      practice
    )
);
Then(
  'the guest can practise 01Xbe without spending another rated start',
  async (w) =>
    finish(w, 'A shared puzzle opens in practice without another rated start')
);
When(
  'a solver opens their solved puzzle from the game log and steps through the recorded moves',
  async (w) => start(w, 'Puzzle results remain reviewable', history)
);
Then(
  'the game log still shows the same solved result and rating change',
  async (w) => finish(w, 'Puzzle results remain reviewable')
);
