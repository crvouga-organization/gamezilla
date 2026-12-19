import type { TurnGame } from '@libs/game-session-shared-ts/game-definition';
import { connectFourBots } from './connect-four-rules';
import { configFromAction, parseRulesAction } from './connect-four-steps';

export const connectFourAutomation: TurnGame['turnAutomation'] = {
  choose: (position, random, _hand, strength = 'medium') =>
    connectFourBots.choose(position, strength, random, null),
  async perform(ui, board, action) {
    const step = parseRulesAction(action, configFromAction(action));
    if (step === null) throw new Error('Invalid automated Connect Four action');
    if (step.kind === 'pop') await ui.get(`${board}-pop`).key('enter');
    const target = ui.get(`${board}-column-${step.column + 1}`);
    await target.wait('enabled');
    await target.key('enter');
  },
};
