import {
  BOARD_SPECS,
  type ConnectFourConfig,
  DEFAULT_CONFIG,
  decodeConfigTag,
  encodeConfigTag,
  isDefaultConfig,
} from './connect-four-config';

export type ConnectFourStep =
  | { readonly kind: 'drop'; readonly column: number }
  | { readonly kind: 'pop'; readonly column: number };

export function encodeStepToken(step: ConnectFourStep): string {
  return step.kind === 'pop' ? `p${step.column}` : String(step.column);
}

export function parseStepToken(
  token: string,
  columns: number
): ConnectFourStep | null {
  if (/^[0-8]$/.test(token)) {
    const column = Number(token);
    return column < columns ? { kind: 'drop', column } : null;
  }
  if (/^p[0-8]$/.test(token)) {
    const column = Number(token[1]);
    return column < columns ? { kind: 'pop', column } : null;
  }
  return null;
}

export function formatRulesAction(
  config: ConnectFourConfig,
  step: ConnectFourStep
): string {
  const token = encodeStepToken(step);
  return isDefaultConfig(config)
    ? token
    : `${encodeConfigTag(config)}:${token}`;
}

export function parseRulesAction(
  action: string,
  config: ConnectFourConfig
): ConnectFourStep | null {
  const spec = BOARD_SPECS[config.board];
  if (spec === undefined) return null;
  const { columns } = spec;
  if (isDefaultConfig(config)) {
    const step = parseStepToken(action, columns);
    return step?.kind === 'drop' ? step : null;
  }
  const prefix = `${encodeConfigTag(config)}:`;
  if (!action.startsWith(prefix)) return null;
  const step = parseStepToken(action.slice(prefix.length), columns);
  if (step === null) return null;
  if (step.kind === 'pop' && config.mode !== 'pop-out') return null;
  return step;
}

export function configFromAction(action: string): ConnectFourConfig {
  const sep = action.indexOf(':');
  if (sep !== 3) return DEFAULT_CONFIG;
  return decodeConfigTag(action.slice(0, 3)) ?? DEFAULT_CONFIG;
}

export function stepDisplayLabel(step: ConnectFourStep): string {
  return step.kind === 'pop'
    ? `Pop ${step.column + 1}`
    : String(step.column + 1);
}
