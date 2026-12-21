import { t } from '@lingui/core/macro';

type Standing = {
  readonly score: string;
  readonly whiteShare: number;
};

const EVEN = 0.046;
const SLIGHT = 0.135;
const CLEAR = 0.25;

function leaderName(whiteShare: number): string {
  return whiteShare >= 0.5 ? t`White` : t`Black`;
}

function advantage(whiteShare: number): string {
  const lead = Math.abs(whiteShare - 0.5);
  const side = leaderName(whiteShare);
  if (lead < EVEN) return t`Even`;
  if (lead < SLIGHT) return t`${side} better`;
  if (lead < CLEAR) return t`${side} ahead`;
  return t`${side} winning`;
}

export function chessStanding(verdict: Standing): string {
  if (verdict.score === '1–0') return t`White won`;
  if (verdict.score === '0–1') return t`Black won`;
  const mate = /^M(\d+)$/.exec(verdict.score);
  if (mate) {
    const moves = Number(mate[1]);
    return t`Mate in ${moves}`;
  }
  return advantage(verdict.whiteShare);
}
