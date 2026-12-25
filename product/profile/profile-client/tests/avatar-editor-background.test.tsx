import { afterEach, expect, test } from 'bun:test';
import { renderWithI18n } from '@platform/bun-test-solid-client/render';
import { TaskContext } from '@platform/ui-semantic-client/testing';
import { avatarEditorFields } from '@product/profile-client/avatar-editor-fields';
import { BackgroundChoice } from '@product/profile-client/avatar-editor-pickers';
import { loadAvatarStyle } from '@product/profile-shared/dicebear-styles';
import { cleanup, fireEvent, screen } from '@solidjs/testing-library';
import { createSignal, flush } from 'solid-js';

afterEach(cleanup);

const PHONE = { width: 390, height: 844 };

async function backgroundOf(style: string) {
  return avatarEditorFields(await loadAvatarStyle(style)).colorFields;
}

async function openBackgrounds(initial: Record<string, unknown>) {
  const [field] = await backgroundOf('shapes');
  if (field === undefined) throw new Error('Shapes offers no backgrounds');
  const [options, setOptions] = createSignal(initial);
  renderWithI18n(() => (
    <TaskContext scope="content" viewport={PHONE}>
      <BackgroundChoice
        field={field}
        options={options()}
        onOptionsChange={setOptions}
      />
    </TaskContext>
  ));
  const press = (target: HTMLElement) => {
    fireEvent.click(target);
    flush();
  };
  return { colors: field.default, options, press };
}

const swatch = (color: string) =>
  screen.getByRole('checkbox', { name: `Color ${color}` });
const random = () => screen.getByRole('button', { name: 'Random' });
const chosen = () =>
  screen
    .getAllByRole('checkbox')
    .filter((item) => item.getAttribute('aria-checked') === 'true');

// regression: avatar-background-picker-never-shown
test('a style with several backgrounds offers them, and a style with one does not', async () => {
  expect(await backgroundOf('shapes')).toHaveLength(1);
  expect(await backgroundOf('avataaars')).toHaveLength(0);
});

test('until a color is picked, Random is the only choice marked', async () => {
  await openBackgrounds({});
  expect(random().getAttribute('aria-pressed')).toBe('true');
  expect(chosen()).toHaveLength(0);
});

test('a press picks exactly that color and the next press replaces it', async () => {
  const { colors, options, press } = await openBackgrounds({ eyes: ['wink'] });
  const [first, second] = colors;
  if (first === undefined || second === undefined)
    throw new Error('Shapes needs two backgrounds');
  press(swatch(first));
  expect(options()).toEqual({ eyes: ['wink'], backgroundColor: [first] });
  press(swatch(second));
  expect(options()).toEqual({ eyes: ['wink'], backgroundColor: [second] });
  expect(chosen()).toHaveLength(1);
});

test('Random, or a second press on the chosen color, hands the choice back to the seed', async () => {
  const { colors, options, press } = await openBackgrounds({});
  const [first] = colors;
  if (first === undefined) throw new Error('Shapes needs a background');
  press(swatch(first));
  press(random());
  expect(options()).toEqual({});
  press(swatch(first));
  press(swatch(first));
  expect(options()).toEqual({});
});
