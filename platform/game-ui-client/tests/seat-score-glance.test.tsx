import { expect, test } from 'bun:test';
import { GameSeatStatInline } from '@platform/game-ui-client/game-player-parts';
import { render } from '@solidjs/testing-library';
import styles from '../src/game-ui.module.css';

test('every seat figure on a seat reads at a glance: its value a size up in the body ink', () => {
  const mounted = render(() => (
    <GameSeatStatInline
      stat={{ label: 'Points', value: '12' }}
      active={false}
    />
  ));
  try {
    const stat = mounted.container.querySelector(
      '[data-component="GameSeatStat"]'
    );
    const value = stat?.querySelector('.textNumeral');
    expect(stat?.textContent).toBe('Points 12');
    expect(value?.classList.contains(String(styles['seatStatGlance']))).toBe(
      true
    );
    expect(value?.classList.contains('text-text')).toBe(true);
  } finally {
    mounted.unmount();
  }
});
