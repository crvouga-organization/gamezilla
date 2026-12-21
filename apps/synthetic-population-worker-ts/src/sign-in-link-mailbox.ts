import { assert } from '@pkgs/assert-root-shared-ts/singleton';

export class SignInLinkMailbox {
  private waiting: ((link: string | null) => void) | null = null;
  private readonly seen: string[] = [];

  take(request: () => void): Promise<string | null> {
    assert.ok(
      typeof request === 'function',
      'sign-in link take requires a request callback'
    );
    this.waiting?.(null);
    return new Promise((resolve) => {
      this.waiting = resolve;
      request();
    });
  }

  deliver(link: string | null): void {
    assert.ok(
      link === null || typeof link === 'string',
      'delivered sign-in link must be a string or null'
    );
    if (link !== null) this.seen.push(...linkSecrets(link));
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.(link);
  }

  secrets(): readonly string[] {
    return this.seen;
  }
}

function linkSecrets(link: string): string[] {
  try {
    const values = [...new URL(link).searchParams.values()];
    return [link, ...values.filter((value) => value.length >= 8)];
  } catch {
    return [link];
  }
}
