import { expect } from 'bun:test';
import { shownMultiplayerText } from '@product/game-matchmaking-harness/multiplayer-reads';
import { actorUi } from '@product/test-world-harness/actor-ui';
import { Then, When } from '@product/test-world-harness/define';
import type { HarnessWorld } from '@product/test-world-harness/spec-world';

function press(w: HarnessWorld, actor: string, ...controls: string[]) {
  return w.s.read(async (s) => {
    const ui = await actorUi(s, actor);
    for (const control of controls) {
      await ui.get(control).wait('enabled');
      await ui.get(control).tap();
    }
  });
}

When('{actor} sends the Well played reaction', (w, actor: string) =>
  press(w, actor, 'match-react', 'react-well-played')
);
When('{actor} sends the Good game reaction', (w, actor: string) =>
  press(w, actor, 'match-react', 'react-good-game')
);
When('{actor} mutes reactions', (w, actor: string) =>
  press(w, actor, 'match-mute')
);
Then(
  '{actor} sees the reaction {string}',
  async (w, actor: string, phrase: string) => {
    const shown = await w.s.until(
      (s) => shownMultiplayerText(s, actor, 'match-react'),
      { pred: (text) => text?.includes(phrase) === true }
    );
    expect(shown).toContain(phrase);
  }
);
Then(
  '{actor} sees only the option to unmute reactions',
  async (w, actor: string) => {
    expect(await w.s.read(shownMultiplayerText, actor, 'match-mute')).toContain(
      'Unmute'
    );
    expect(
      await w.s.read(shownMultiplayerText, actor, 'match-react')
    ).toBeNull();
  }
);
