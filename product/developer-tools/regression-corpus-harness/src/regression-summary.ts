import type { ReplayEvidence } from '@platform/exploratory-findings-server/resolution-plan';
import type { Fidelity } from '@platform/deterministic-scenario-shared/taxonomy';
import type { CorpusVerdict } from './regression-corpus';
import { hasReturned, isAnswered } from './regression-corpus';

const RETURNED = 1;
const CANNOT_SAY = 2;

function onOneLine(text: string): string {
  return text.replaceAll('\n', ' ');
}

export function corpusSummary(
  verdicts: readonly CorpusVerdict[],
  fidelity: Fidelity
): string {
  const answered = verdicts.filter(isAnswered);
  const broken = answered.filter(hasReturned);
  return [
    `### Regression corpus, ${fidelity}`,
    '',
    `- ${String(answered.length - broken.length)} of ${String(verdicts.length)} known defects stay fixed`,
    ...verdicts
      .filter(({ status }) => status !== 'holds')
      .map(
        ({ id, status, detail }) =>
          `- **${id}** ${status}: ${onOneLine(detail)}`
      ),
    '',
  ].join('\n');
}

export function evidenceSummary(
  evidence: readonly ReplayEvidence[],
  unanswered: readonly number[]
): string {
  return [
    '### Counterexamples of tracked findings',
    '',
    ...(evidence.length + unanswered.length === 0 ? ['- None waits.'] : []),
    ...evidence.map(
      ({ number, replay, detail }) =>
        `- #${String(number)} ${replay}: ${onOneLine(detail)}`
    ),
    ...unanswered.map(
      (number) => `- #${String(number)} got no answer and is played again later`
    ),
    '',
  ].join('\n');
}

export function exitCodeFor(verdicts: readonly CorpusVerdict[]): number {
  if (verdicts.some(hasReturned)) return RETURNED;
  return verdicts.every(isAnswered) ? 0 : CANNOT_SAY;
}
