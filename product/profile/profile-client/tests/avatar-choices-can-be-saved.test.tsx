import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import type { ContentRules } from '@platform/sync-engine-shared/mutations-types';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import {
  avatarEditorFields,
  editableAvatar,
} from '@product/profile-client/avatar-editor-fields';
import { BackgroundChoice } from '@product/profile-client/avatar-editor-pickers';
import { avatarConfigJson } from '@product/profile-shared/avatar-mutation-argument';
import {
  fetchAvatarStyle,
  STYLE_KEYS,
  type StyleKey,
} from '@product/profile-shared/dicebear-styles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const RULES: ContentRules = { checkWrite: () => ({ allowed: true }) };
const OWNER = 'ada';

type Options = Record<string, unknown>;

function save(style: StyleKey, options: Options): Promise<string> {
  return avatarConfigJson({ style, seed: OWNER, options }, RULES, OWNER);
}

function backgroundsPressed(
  field: Parameters<typeof BackgroundChoice>[0]['field']
): readonly Options[] {
  const [options, setOptions] = createSignal<Options>({});
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={{ width: 390, height: 844 }}>
      <BackgroundChoice
        field={field}
        options={options()}
        onOptionsChange={setOptions}
      />
    </TaskContext>
  ));
  const chosen = screen.getAllByRole('checkbox').map((choice) => {
    fireEvent.click(choice);
    flush();
    return options();
  });
  cleanup();
  return chosen;
}

// regression: a-transparent-avatar-could-not-be-saved
test('every choice the avatar editor offers can be saved, for every style', async () => {
  for (const style of STYLE_KEYS) {
    const { featureEnums, colorFields } = avatarEditorFields(
      await fetchAvatarStyle(style)
    );
    const offered = [
      ...featureEnums.flatMap(({ key, values }) =>
        values.map((value): Options => ({ [key]: [value] }))
      ),
      ...colorFields.flatMap(backgroundsPressed),
    ];
    for (const options of offered)
      expect(JSON.parse(await save(style, options))).toMatchObject({
        style,
        options,
      });
  }
});

test.each([
  {
    stored: 'traits the editor no longer offers',
    style: 'avataaars',
    options: { skinColor: ['f8d25c'], flip: true, eyes: ['wink'] },
    kept: { style: 'avataaars', options: { eyes: ['wink'] } },
  },
  {
    stored: 'a style that no longer exists',
    style: 'pencilSketch',
    options: { hat: ['tall'] },
    kept: { style: 'funEmoji', options: {} },
  },
])(
  'an avatar stored with $stored can be edited and saved',
  async ({ style, options, kept }) => {
    const stored = { style, seed: OWNER, options };
    await expect(avatarConfigJson(stored, RULES, OWNER)).rejects.toThrow();
    const draft = editableAvatar(stored);
    expect(
      JSON.parse(await avatarConfigJson(draft, RULES, OWNER))
    ).toMatchObject(kept);
  }
);
