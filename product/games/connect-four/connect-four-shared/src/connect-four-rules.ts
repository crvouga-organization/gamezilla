import { BOT_DIFFICULTIES } from '@platform/turn-game-shared/game-capabilities';
import type {
  GameBots,
  GameRecordMetadata,
  GameRules,
} from '@platform/turn-game-shared/game-rules';
import {
  type ConnectFour,
  canStillConnect,
  decodeConnectFour,
  encodeConnectFour,
  newConnectFour,
  playStep,
} from './connect-four';
import { chooseConnectFourStep } from './connect-four-bot';
import {
  applyConfigChoice,
  encodeConfigTag,
  isDefaultConfig,
} from './connect-four-config';
import { connectFourEndingReason } from './connect-four-notice-text';
import {
  configFromAction,
  formatRulesAction,
  parseRulesAction,
  stepDisplayLabel,
} from './connect-four-steps';
import { legalSteps, replaySteps } from './connect-four-variants';

export function parseConnectFourColumn(action: string): number | null {
  return action.length === 1 && /^[0-6]$/.test(action) ? Number(action) : null;
}

function rulesetName(game: ConnectFour): string {
  return isDefaultConfig(game.config)
    ? 'classic-7x6-v1'
    : `${game.config.mode}-${game.config.board}-bo${game.config.targetWins * 2 - 1}-v2`;
}

export const connectFourRules: GameRules = {
  id: 'connect-four',
  configuration: {
    apply(position, choice) {
      let current: ConnectFour;
      try {
        current = decodeConnectFour(position);
      } catch {
        return null;
      }
      if (current.steps.length > 0) return null;
      const next = applyConfigChoice(current.config, choice);
      return next === null ? null : encodeConnectFour(newConnectFour(next));
    },
    restart(position) {
      return encodeConnectFour(
        newConnectFour(decodeConnectFour(position).config)
      );
    },
  },
  turnOrder(position) {
    return decodeConnectFour(position).config.targetWins > 1
      ? 'rules'
      : 'rotation';
  },
  recognizes(position) {
    if (!position.startsWith('c4:')) return false;
    try {
      decodeConnectFour(position);
      return true;
    } catch {
      return false;
    }
  },
  initial: () => encodeConnectFour(newConnectFour()),
  play(position, action) {
    const current = decodeConnectFour(position);
    const step = parseRulesAction(action, current.config);
    if (step === null) return null;
    const next = playStep(current, step);
    if (next === null) return null;
    return {
      position: encodeConnectFour(next),
      history: isDefaultConfig(next.config)
        ? next.moves.join('')
        : `${encodeConfigTag(next.config)}:${next.steps
            .map((s) => (s.kind === 'pop' ? `p${s.column}` : String(s.column)))
            .join(',')}`,
      turn: next.turn === 1 ? 'white' : 'black',
      label: stepDisplayLabel(step),
      winner:
        next.result === 0
          ? null
          : next.result === 3
            ? 'draw'
            : next.result === 1
              ? 'white'
              : 'black',
      reason: connectFourEndingReason(next),
    };
  },
  replay(actions, ply) {
    if (!Number.isInteger(ply) || ply < 0 || ply > actions.length)
      throw new Error('Invalid Connect Four replay position');
    const config = configFromAction(actions[0] ?? '');
    const steps = actions.slice(0, ply).map((action) => {
      const step = parseRulesAction(action, config);
      if (step === null) throw new Error('Invalid Connect Four action history');
      return step;
    });
    return encodeConnectFour(replaySteps(config, steps));
  },
  legal(position) {
    const game = decodeConnectFour(position);
    return legalSteps(game).map((step) => formatRulesAction(game.config, step));
  },
  canWin: (position, side) =>
    canStillConnect(decodeConnectFour(position), side === 'white' ? 1 : 2),
  moves(position) {
    const game = decodeConnectFour(position);
    let current = newConnectFour(game.config);
    return game.steps.map((step) => {
      const before = encodeConnectFour(current);
      const next = playStep(current, step);
      if (!next) throw new Error('Invalid recorded step');
      current = next;
      return {
        action: formatRulesAction(game.config, step),
        label: stepDisplayLabel(step),
        before,
        after: encodeConnectFour(current),
      };
    });
  },
};

export const connectFourBots: GameBots = {
  difficulties: BOT_DIFFICULTIES,
  choose(position, difficulty, random) {
    const game = decodeConnectFour(position);
    const step = chooseConnectFourStep(game, difficulty, random);
    return step === null ? null : formatRulesAction(game.config, step);
  },
};

export function connectFourRecord(
  position: string,
  _history: string,
  metadata: GameRecordMetadata
): string {
  const game = decodeConnectFour(position);
  return JSON.stringify({
    game: 'connect-four',
    ruleset: rulesetName(game),
    metadata,
    position,
    columns: game.moves.map((c) => c + 1),
  });
}
