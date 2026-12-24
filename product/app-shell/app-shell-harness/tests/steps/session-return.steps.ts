import {
  type AppWorld,
  finish,
  start,
} from '@product/app-shell-harness/journey-route';
import {
  away,
  bot,
  clock,
  draw,
  invite,
} from '@product/app-shell-harness/journey-session-return';
import { stepsFor } from '@platform/gherkin-shared/registry';

const { When, Then } = stepsFor<AppWorld>();
When(
  'White tries to repeat a declined draw offer before and after playing e4',
  async (w) =>
    start(w, "A Game Session draw refusal needs the sender's next move", draw)
);
Then(
  'the offer is refused until e4 and Black then has a new offer',
  async (w) =>
    finish(w, "A Game Session draw refusal needs the sender's next move")
);
When(
  'White offers a draw and runs out of time against a bare king',
  async (w) =>
    start(w, 'A Game Session clock needs mating material for a win', clock)
);
Then('the Game Session is drawn without Black accepting the offer', async (w) =>
  finish(w, 'A Game Session clock needs mating material for a win')
);
When(
  'a guest agrees to play Black’s bot, opens with e4, resigns after the reply and reviews e4',
  async (w) =>
    start(
      w,
      'A Game Session with a bot uses the same readiness and play flow',
      bot
    )
);
Then(
  'the guest returns to the two moves and Black’s win by resignation',
  async (w) =>
    finish(w, 'A Game Session with a bot uses the same readiness and play flow')
);
When(
  'a host invites another player to take Black and both confirm the agreed choices',
  async (w) =>
    start(
      w,
      'An invited participant agrees to the current Game Session',
      invite
    )
);
Then(
  'the host starts the same game for both players with White to move',
  async (w) =>
    finish(w, 'An invited participant agrees to the current Game Session')
);
When(
  'the host claims a win after Black has been away for 59 seconds and again at 60 seconds',
  async (w) => start(w, 'An early away claim cannot steal a Game Session', away)
);
Then(
  'the first claim leaves the board in play and the second awards White the win',
  async (w) => finish(w, 'An early away claim cannot steal a Game Session')
);
