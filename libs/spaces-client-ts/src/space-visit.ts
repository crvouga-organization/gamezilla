import { assert } from '@pkgs/assert-root-shared-ts/singleton';
import { type Accessor, createSignal, type Setter, untrack } from 'solid-js';

type Standing = 'live' | 'over';

export class SpaceVisit {
  game = '';
  screen = '';
  readonly standings = new Map<string, Standing>();
  readonly spent = new Map<string, number>();
  private link: { game: string; screen: string } | null = null;
  private readonly getChanges: Accessor<number>;
  private readonly setChanges: Setter<number>;

  constructor() {
    const [changes, setChanges] = createSignal(0);
    assert.equals(
      untrack(changes),
      0,
      'space visit change counter must start at 0'
    );
    this.getChanges = changes;
    this.setChanges = setChanges;
  }

  private changed(): void {
    this.setChanges((count) => count + 1);
  }

  openLinked(game: string, screen: string): void {
    assert.nonEmptyString(game, 'linked space requires game id');
    assert.nonEmptyString(screen, 'linked space requires screen id');
    this.link = { game, screen };
    this.changed();
  }

  enter(game: string, screen: string): void {
    assert.string(game, 'space visit game must be a string');
    assert.string(screen, 'space visit screen must be a string');
    if (this.game === game && this.screen === screen) return;
    const entering = this.screen === '';
    this.game = game;
    this.screen = screen;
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
    assert.nonEmptyString(id, 'space visit requires item id');
    assert.boolean(over, 'space visit over flag must be boolean');
    this.getChanges();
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
