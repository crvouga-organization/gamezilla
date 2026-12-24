import { Given, When } from '@product/test-world-harness/define';
import {
  establishQuoridorBotVictory,
  playQuoridorBot,
} from '@product/quoridor-harness/quoridor-bot-actions';

Given('a Quoridor bot has a Classic game one pawn move from victory', (w) =>
  w.s.apply(establishQuoridorBotVictory, 'classic')
);
Given('a Quoridor bot has a hill mode game one pawn move from victory', (w) =>
  w.s.apply(establishQuoridorBotVictory, 'hill')
);
When('the Quoridor bot moves its pawn', (w) => w.s.apply(playQuoridorBot));
