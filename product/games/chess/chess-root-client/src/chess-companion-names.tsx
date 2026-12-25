import type { CompanionRemark } from '@platform/turn-game-shared/game-companion';

export type Lines = CompanionRemark['lines'];

export class Phrasebook {
  private readonly used = new Map<string, number>();

  say(topic: string, lines: Lines): string {
    if (lines.length === 0) return '';
    const times = this.used.get(topic) ?? 0;
    this.used.set(topic, times + 1);
    return lines[times % lines.length] ?? '';
  }
}
