import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { escapeHtml } from './escape-html';

type ProfileSummary = {
  readonly profile: string;
  readonly runs: number;
  readonly moves: number;
  readonly failingSeeds: readonly number[];
};

const W = 760;
const ROW = 40;
const LEFT = 110;

function bar(y: number, width: number, fill: string): string {
  return `<rect x="${LEFT}" y="${y}" width="${Math.max(1, width)}" height="14" rx="3" fill="${fill}"/>`;
}

export function renderFaultEvidence(rows: readonly ProfileSummary[]): string {
  const maxMoves = Math.max(1, ...rows.map((r) => r.moves));
  const h = 70 + rows.length * ROW + 30;
  const body = rows
    .map((r, i) => {
      assert.positive(maxMoves, 'maxMoves must be positive');
      const y = 60 + i * ROW;
      const span = W - LEFT - 160;
      const failureShare = r.runs > 0 ? r.failingSeeds.length / r.runs : 0;
      return [
        `<text x="${LEFT - 10}" y="${y + 12}" text-anchor="end">${escapeHtml(r.profile)}</text>`,
        bar(y, (r.moves / maxMoves) * span, '#3b6fd8'),
        bar(y + 16, failureShare * span, '#d8453b'),
        `<text x="${W - 150}" y="${y + 12}">${r.moves} faults</text>`,
        `<text x="${W - 150}" y="${y + 28}">${r.runs - r.failingSeeds.length}/${r.runs} runs pass</text>`,
      ].join('');
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${h}" font-family="sans-serif" font-size="13">
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="20" y="28" font-size="16" font-weight="bold">Offline-first invariants per fault profile (${rows[0]?.runs ?? 0} seeded runs each)</text>
<rect x="${LEFT}" y="38" width="12" height="10" fill="#3b6fd8"/><text x="${LEFT + 18}" y="47">fault moves injected</text>
<rect x="${LEFT + 170}" y="38" width="12" height="10" fill="#d8453b"/><text x="${LEFT + 188}" y="47">share of runs breaking an invariant</text>
${body}
</svg>`;
}
