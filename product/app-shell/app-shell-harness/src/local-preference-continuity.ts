import { Handles } from '@product/test-ids-shared/handles';
import { actorUi, scenarioAction } from '@product/test-world-harness/actor-ui';
import type { ProductHarness } from '@product/test-world-harness/harness';

export const turnSoundsOnInPlace = scenarioAction({
  name: 'turnSoundsOnInPlace',
  act: async (s, actorId: string) => {
    const ui = await actorUi(s, actorId);
    await ui.get(Handles.soundEffectsSwitch).tap({ timeoutMs: 15_000 });
    await s.session.waitForIdle();
  },
});

export async function localSoundChoiceUsable(
  s: ProductHarness,
  actorId: string
): Promise<boolean> {
  const ui = await actorUi(s, actorId);
  return (
    (await ui.get(Handles.soundEffectsSwitch).isVisible()) &&
    !(await ui.get(Handles.bootLoading).isVisible())
  );
}
