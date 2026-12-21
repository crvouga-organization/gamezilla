export class ActionNotEnabled extends Error {
  readonly action: string;
  constructor(action: string) {
    super(`ActionNotEnabled: '${action}'`);
    this.name = 'ActionNotEnabled';
    this.action = action;
  }
}
