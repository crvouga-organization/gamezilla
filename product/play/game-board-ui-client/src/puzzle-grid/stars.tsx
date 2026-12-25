import { useLingui } from '@platform/lingui-solid-client/macro';
import { For } from 'solid-js';
import styles from './stars.module.css';

type Stars = 1 | 2 | 3;

/** Three stars with the earned ones filled. Decorative, so the surrounding control names the score. */
export function StarRow(props: { count: Stars }) {
  return (
    <span class={styles['row']} aria-hidden="true">
      <For each={[1, 2, 3]}>
        {(index) => (
          <svg
            class={styles['star']}
            data-earned={index <= props.count ? 'true' : 'false'}
            viewBox="0 0 24 24"
          >
            <path
              d="M12 2 15.1 8.4 22 9.4 17 14.3 18.2 21.2 12 18 5.8 21.2 7 14.3 2 9.4 8.9 8.4Z"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linejoin="round"
            />
          </svg>
        )}
      </For>
    </span>
  );
}

/** A puzzle's earned stars, announced as "N of 3 stars"; `compact` fits it into a level tile. */
export function PuzzleScore(props: { stars: Stars; compact?: boolean }) {
  const { t } = useLingui();
  return (
    <span
      class={styles['score']}
      data-compact={props.compact ? 'true' : 'false'}
      role="img"
      aria-label={t`${props.stars} of 3 stars`}
    >
      <StarRow count={props.stars} />
    </span>
  );
}
