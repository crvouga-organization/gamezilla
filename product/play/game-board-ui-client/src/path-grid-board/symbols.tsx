import { useLingui } from '@platform/lingui-solid-client/macro';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import {
  Heading,
  Narrative,
} from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { Surface } from '@platform/ui-semantic-client/semantic-surface';
import { PuzzleGuidance } from '@product/game-ui-client/game-session-layout';
import { createMemo, createSignal, createUniqueId, For, Show } from 'solid-js';
import type { PathAttempt } from '../paths';
import styles from './path-grid-board.module.css';

type Rule = { readonly cue: string; readonly detail: string };
type Board = PathAttempt['definition'];

function edgeRule(wrap: Board['wrap']): Rule {
  const { t } = useLingui();
  const cue =
    wrap === 'x'
      ? t`Left and right edges connect.`
      : wrap === 'y'
        ? t`Top and bottom edges connect.`
        : t`Opposite edges connect.`;
  return {
    cue,
    detail: t`The marks along the outside show where a path can wrap around. The tile just across the board counts as a neighbor.`,
  };
}

function boardRules(board: Board) {
  const { t } = useLingui();
  const rules: Rule[] = [];
  if (board.portals?.length)
    rules.push({
      cue: t`Matching letters are portals.`,
      detail: t`Enter a lettered ring to jump to its twin. If you drag, lift and continue at the exit. Keyboard focus jumps there automatically.`,
    });
  if (board.locks?.length)
    rules.push({
      cue: t`Visit the matching diamonds.`,
      detail: t`Each diamond belongs to the path with the same number. If there are smaller numbers, follow them in order from either end.`,
    });
  if (board.gates?.length)
    rules.push({
      cue: t`Follow each arrow straight through.`,
      detail: t`Enter and leave a gate in the direction its arrow points. If you approach from the wrong side, try starting at the other end of the path.`,
    });
  if (board.bridges?.length)
    rules.push({
      cue: t`Cross bridges without turning.`,
      detail: board.hex
        ? t`Three paths share a bridge. Fill all three lanes, going straight through the circle each time.`
        : t`Two paths share a bridge. Run one across the circle and one up or down. They cross without joining.`,
    });
  if (board.wrap) rules.push(edgeRule(board.wrap));
  if (board.walls?.length)
    rules.push({
      cue: t`Go around the walls.`,
      detail: t`A bar between two tiles blocks the path in both directions. Go around the end of the bar.`,
    });
  if (board.holes?.length)
    rules.push({
      cue: t`Skip the cutouts.`,
      detail: t`Missing tiles are outside the puzzle. You only need to fill the remaining tiles.`,
    });
  if (board.hex)
    rules.push({
      cue: t`Hexagons connect along their sides.`,
      detail: t`Move in any of six directions. On a keyboard, use the left and right arrows, Q and E for the upper diagonals, and Z and C for the lower diagonals.`,
    });
  return rules;
}

function Guide(props: { rules: readonly Rule[] }) {
  const { t } = useLingui();
  const [open, setOpen] = createSignal(false);
  const cue = createUniqueId();
  return (
    <>
      <div class={styles['guide']}>
        <span id={cue}>{props.rules[0]?.cue}</span>
        <Action
          scope="item"
          purpose="alternative"
          opens="dialog"
          label={t`Board symbols`}
          describedBy={cue}
          run={() => setOpen(true)}
        />
      </div>
      <Surface
        purpose="details"
        visible={open()}
        title={t`Board symbols`}
        onClose={() => setOpen(false)}
      >
        <For each={props.rules}>
          {(rule) => (
            <Section purpose="sequence">
              <Heading purpose="section">{rule.cue}</Heading>
              <Narrative purpose="body">{rule.detail}</Narrative>
            </Section>
          )}
        </For>
      </Surface>
    </>
  );
}

/** Legend explaining the clue symbols a path-grid board uses; renders nothing when the board has no symbol rules. */
export function PathSymbols(props: { definition: Board }) {
  const rules = createMemo(() => boardRules(props.definition));
  return (
    <Show when={rules().length > 0}>
      <PuzzleGuidance fallback={null}>
        <Guide rules={rules()} />
      </PuzzleGuidance>
    </Show>
  );
}
