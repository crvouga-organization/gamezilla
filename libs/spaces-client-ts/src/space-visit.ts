import { createSignal } from 'solid-js';

type Standing = 'live' | 'over';

export class SpaceVisit {
  game = '';
  screen = '';
  readonly standings = new Map<string, Standing>();
  readonly spent = new Map<string, number>();
  private link: { game: string; screen: string } | null = null;
  private shortcut: { game: string; screen: string } | null = null;

  quickPlay(game: string, screen: string): void {
    this.shortcut = { game, screen };
  }

  fromMenu(): boolean {
    return (
      this.shortcut?.game === this.game && this.shortcut.screen === this.screen
    );
  }

  showSetup(): void {
    this.shortcut = null;
  }
  private readonly changes = createSignal(0);

  private changed(): void {
    this.changes[1]((count) => count + 1);
  }

  openLinked(game: string, screen: string): void {
    this.link = { game, screen };
    this.changed();
  }

  enter(game: string, screen: string): void {
    if (this.game === game && this.screen === screen) return;
    const entering = this.screen === '';
    this.game = game;
    this.screen = screen;
    if (!this.fromMenu()) this.showSetup();
    if (this.link?.game !== game || this.link.screen !== screen)
      this.link = null;
    for (const [id, standing] of this.standings)
      if (!entering && standing === 'over') this.standings.delete(id);
    this.changed();
  }

  showsPuzzle(id: string, over: boolean): boolean {
    if (this.screen === '' && over) this.standings.set(id, 'over');
    return this.shows(id, over);
  }

  shows(id: string, over: boolean): boolean {
    this.changes[0]();
    if (this.link?.game === this.game && this.link.screen === this.screen)
      this.link = null;
    else if (over && !this.standings.has(id)) return false;
    this.standings.set(id, over ? 'over' : 'live');
    return true;
  }

  dismiss(id: string): void {
    if (this.standings.delete(id)) this.changed();
  }

  review(id: string): void {
    this.standings.set(id, 'over');
    this.changed();
  }
}
