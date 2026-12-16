import {
  cellLabel,
  ORTHOGONAL,
  offsetCell,
} from '@libs/battleship-shared-ts/battleship-board';
import { shotDensity } from '@libs/battleship-shared-ts/battleship-bot-density';
import {
  type ShotIntel,
  shotIntel,
} from '@libs/battleship-shared-ts/battleship-intel';
import { readBattleshipPosition } from '@libs/battleship-shared-ts/battleship-position';
import {
  parseProposal,
  type Round,
} from '@libs/battleship-shared-ts/battleship-rounds';
import type {
  ShotDiagnosis,
  ShotSuggestion,
} from '@libs/battleship-shared-ts/battleship-shot-review';
import { t } from '@lingui/core/macro';
import type { GameCompanionTip } from '@pkgs/turn-game-shared-ts/game-presentation';
import type { GameSide } from '@pkgs/turn-game-shared-ts/game-rules';
import { shipName } from './battleship-copy';

function investigate(intel: ShotIntel): GameCompanionTip | null {
  let isolated: string | undefined;
  let lone: string | undefined;
  for (const hit of intel.unresolved) {
    for (const delta of ORTHOGONAL) {
      const beyond = offsetCell(hit, delta);
      if (!beyond || intel.targeted.has(beyond)) continue;
      isolated ??= cellLabel(hit);
      lone ??= hit;
      const behind = offsetCell(hit, delta, -1);
      if (!behind || !intel.unresolved.includes(behind)) continue;
      const end = cellLabel(beyond);
      return {
        topic: 'fleetLine',
        mood: 'curious',
        message: t`Two hits line up. Could the ship extend to ${end}?`,
        cells: [behind, hit],
      };
    }
  }
  return isolated === undefined
    ? null
    : {
        topic: 'fleetHit',
        mood: 'curious',
        message: t`A hit at ${isolated}. Check its neighbors across and down.`,
        ...(lone === undefined ? {} : { cells: [lone] }),
      };
}

function search(intel: ShotIntel): string {
  if (intel.targeted.size === 0)
    return t`Try a checkerboard search. Every ship crosses both colors.`;
  if (intel.unresolved.length || intel.targeted.size % 3 === 1) {
    const shortest = Math.min(...intel.afloat.map((ship) => ship.length));
    return t`The shortest ship left needs ${shortest} squares in a row. Skip smaller gaps.`;
  }
  if (intel.targeted.size % 3 === 2) {
    const longest = Math.max(...intel.afloat.map((ship) => ship.length));
    return t`Look for a stretch of ${longest} open squares. Could the longest ship still fit there?`;
  }
  let best = 0;
  let at = '';
  for (const [cell, possibilities] of shotDensity(intel)) {
    if (possibilities <= best) continue;
    at = cellLabel(cell);
    best = possibilities;
  }
  if (best < 2)
    return t`Check the open lanes against the lengths of the ships left.`;
  return t`I count ${best} possible ship placements through ${at}. How many do you see?`;
}

export function battleshipCompanionTip(
  position: string,
  viewer: GameSide
): GameCompanionTip | null {
  const game = readBattleshipPosition(position);
  if (!game || game.winner || game.turn !== viewer) return null;
  const intel = shotIntel(game);
  const lead = investigate(intel);
  if (lead) return lead;
  const shots = game.shots[game.turn];
  const sunk = shots
    .slice(-(shots.at(-1)?.roundSize ?? 1))
    .find((shot) => shot.ship);
  if (sunk?.ship) {
    const ship = shipName(sunk.ship);
    return {
      topic: 'fleetSunk',
      mood: 'pleased',
      message: t`${ship} sunk. Which open lanes fit the ships left?`,
    };
  }
  return {
    topic: 'fleetSearch',
    mood: 'thinking',
    message: search(intel),
  };
}

function roundTitle(round: Round): string {
  return {
    single: t`Single`,
    row: t`Row sweep`,
    column: t`Column sweep`,
    pulse: t`Pulse sonar`,
  }[round];
}

export function formatShotProposal(proposal: string): string {
  const parsed = parseProposal(proposal);
  if (parsed === null) return proposal.toUpperCase();
  const target = cellLabel(parsed.cell);
  const kind = roundTitle(parsed.round);
  return parsed.round === 'single' ? target : t`${kind} at ${target}`;
}

function explainDefect(d: ShotDiagnosis): string {
  const played = cellLabel(d.cell);
  const best = formatShotProposal(d.bestProposal);
  if (d.defect === 'dead-pocket') {
    const minLen = d.minRemainingLength;
    return t`${played} falls in a dead pocket too small for a ship of length ${minLen}. Try ${best}.`;
  }
  if (d.defect === 'ignored-hit') {
    const hit = cellLabel(d.isolatedHitCell ?? d.bestCell);
    return t`An unresolved hit sits at ${hit}; probe adjacent squares instead of open water.`;
  }
  if (d.defect === 'missed-line') {
    return t`Aligned hits already show a ship axis; extend the ends of that line next.`;
  }
  if (d.defect === 'wasted-power') {
    const power = roundTitle(d.round);
    const span = d.viableCells;
    return t`${power} hit only ${span} viable squares; save sweeps for fresh multi-cell lanes.`;
  }
  return t`${best} covers higher-probability ship lanes across remaining open squares.`;
}

function explainPraise(d: ShotDiagnosis): string {
  if (d.sank) {
    if (d.round === 'single') return t`Clean finishing shot to sink that ship.`;
    const power = roundTitle(d.round);
    return t`Strong ${power} finishing shot that sank a ship.`;
  }
  if (d.round !== 'single' && d.viableCells >= 3) {
    const power = roundTitle(d.round);
    const span = d.viableCells;
    return t`High-value ${power} touching ${span} live squares.`;
  }
  if (d.grade === 'best' || d.grade === 'great') {
    return d.alignedHits
      ? t`Sharp follow-up extending the line of hits.`
      : t`Strongest lane coverage on the remaining parity grid.`;
  }
  return t`Solid coverage across open lanes.`;
}

export function explainShotVerdict(d: ShotDiagnosis): string {
  return d.defect === null ? explainPraise(d) : explainDefect(d);
}

export function explainShotAlternative(d: ShotDiagnosis): string {
  const best = formatShotProposal(d.bestProposal);
  if (d.defect === 'dead-pocket') {
    const minLen = d.minRemainingLength;
    return t`${best} targets lanes big enough for remaining ships (${minLen}+ squares).`;
  }
  return d.defect === 'ignored-hit'
    ? t`${best} finishes the live hit directly.`
    : t`${best} maximizes ship placement coverage here.`;
}

export function formatShotSuggestionSteps(
  s: ShotSuggestion
): readonly string[] {
  const target = formatShotProposal(s.action);
  const count = s.possibilities;
  const firstStep = s.alignedHits
    ? t`Follow aligned hits along their open axis to sink the ship.`
    : s.unresolvedHitCell !== null
      ? t`Probe orthogonal neighbors around unresolved hits first.`
      : t`Hunt on the ${s.minRemainingLength}-square parity grid and skip dead pockets.`;
  const secondStep =
    s.round === 'single'
      ? t`${target}. ${count} remaining placements cross this square.`
      : t`${target}. Sweeps ${s.viableSpan} high-probability squares together.`;
  return [firstStep, secondStep];
}
