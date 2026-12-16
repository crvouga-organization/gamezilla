import { createSignal } from 'solid-js';
import { type Launch, launchPlay, type PlayEntry } from './play-navigation';

type Standing = 'live' | 'over';

export class SpaceVisit {
  game = '';
  screen = '';
  readonly standings = new Map<string, Standing>();
  readonly spent = new Map<string, number>();
  private link: { game: string; screen: string } | null = null;
  private route: {
    game: string;
    screen: string;
    entry: PlayEntry;
  } | null = null;

  launch(game: string, screen: string, event: Launch): PlayEntry {
    const entry = launchPlay(event);
    this.route = { game, screen, entry };
    return entry;
  }

  entry(): PlayEntry {
    return this.route?.entry ?? launchPlay('configure');
  }

  showSetup(): void {
    this.route = null;
  }
  private readonly changes = createSignal(0);

  private changed(): void {
    this.changes[1]((count) => count + 1);
  }

  openLinked(game: string, screen: string): void {
    this.link = { game, screen };
    this.changed();
  }

  private clearOtherRoutes(game: string, screen: string): void {
    const route = this.route;
    if (route && (route.game !== game || route.screen !== screen))
      this.showSetup();
    if (this.link?.game !== game || this.link.screen !== screen)
      this.link = null;
  }

  enter(game: string, screen: string): void {
    if (this.game === game && this.screen === screen) return;
    const entering = this.screen === '';
    this.game = game;
    this.screen = screen;
    this.clearOtherRoutes(game, screen);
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
