import type { Launch } from './play-navigation';
import { SpaceVisit } from './space-visit';

export class GameScreenHistory {
  private readonly spaces = new Map<string, SpaceVisit>();

  private space(space: string): SpaceVisit {
    let visit = this.spaces.get(space);
    if (visit === undefined) {
      visit = new SpaceVisit();
      this.spaces.set(space, visit);
    }
    return visit;
  }

  visit(space: string, game: string, screen: string): void {
    const visit = this.space(space);
    visit.enter(game, screen);
  }

  launch(space: string, game: string, screen: string, event: Launch): void {
    this.space(space).launch(game, screen, event);
  }

  configuring(space: string): boolean {
    return this.space(space).configuring();
  }

  launchEvent(space: string): Launch {
    return this.space(space).launchEvent();
  }

  showSetup(space: string): void {
    this.space(space).showSetup();
  }

  openLinked(space: string, game: string, screen: string): void {
    this.space(space).openLinked(game, screen);
  }

  shows(space: string, id: string, over: boolean): boolean {
    return this.space(space).shows(id, over);
  }

  showsPuzzle(space: string, id: string, over: boolean): boolean {
    return this.space(space).showsPuzzle(id, over);
  }

  dismiss(space: string, id: string): void {
    this.space(space).dismiss(id);
  }

  review(space: string, id: string): void {
    this.space(space).review(id);
  }

  spent(space: string): Map<string, number> {
    return this.space(space).spent;
  }

  forget(space: string): void {
    this.spaces.delete(space);
  }
}
