import { t } from '@lingui/core/macro';
import { Trans } from '@platform/lingui-solid-client/macro';
import type { GameOptionGroup } from '@platform/turn-game-shared/game-frame';
import type { GamePositionRules } from '@platform/turn-game-shared/game-rules';
import { Action } from '@platform/ui-semantic-client/semantic-action';
import { Narrative } from '@platform/ui-semantic-client/semantic-content';
import { Section } from '@platform/ui-semantic-client/semantic-section';
import { SetupChoice } from '@platform/ui-semantic-client/semantic-selection';
import {
  type Tournament,
  tournamentPosition,
} from '@product/game-session-shared/space-tournament';
import {
  useGamePresentation,
  useTurnGames,
} from '@product/turn-game-client/turn-games-context';
import { createMemo, createSignal, Show } from 'solid-js';
import { GameFrameOptions } from './game-frame-options';

type Game = {
  definition: GamePositionRules;
  initial: string;
  groups: readonly GameOptionGroup[];
};

function useOptions(gameId: () => string) {
  const rules = useTurnGames();
  const presentation = useGamePresentation();
  const id = createMemo(gameId);
  return createMemo(() => {
    const definition = rules.byId(id());
    if (!definition.configuration) return;
    const initial = definition.initial();
    const groups = presentation(initial).frame.options;
    return groups.length ? { definition, initial, groups } : undefined;
  });
}

type Draft = {
  game: Game;
  position: string;
  options: string[];
  invalid?: boolean;
};

function compact(game: Game, position: string, history: string[]): string[] {
  if (position === game.initial) return [];
  if (history.length === 1) return history;
  const active = new Set<string>();
  for (const group of game.groups) {
    if (group.kind === 'count') {
      const count = group.read(position);
      if (count !== group.default) active.add(group.encode(count));
    } else {
      const value = group.read(position);
      if (value !== group.default) active.add(group.encode(value));
    }
  }
  const options = history.filter(
    (value, i) => active.has(value) && history.lastIndexOf(value) === i
  );
  return options.length < history.length &&
    tournamentPosition(game.definition, game.initial, options) === position
    ? options
    : history;
}

function edit(draft: Draft, command: string): Draft {
  const { game } = draft;
  try {
    const position = game.definition.configuration?.apply(
      draft.position,
      command
    );
    if (position && game.definition.recognizes(position)) {
      const options = compact(game, position, [...draft.options, command]);
      if (options.length <= 32) return { game, position, options };
    }
  } catch {
    return { ...draft, invalid: true };
  }
  return { ...draft, invalid: true };
}

export function createTournamentOptions(gameId: () => string) {
  const game = useOptions(gameId);
  const [state, setState] = createSignal<Draft>();
  const draft = createMemo(() =>
    state()?.game === game() ? state() : undefined
  );
  const selection = createMemo(() => {
    const current = draft();
    if (!current) return undefined;
    const { game, position, options, invalid } = current;
    if (
      invalid ||
      tournamentPosition(game.definition, game.initial, options) !== position
    )
      return null;
    return options;
  });
  const change = (mode: string) => {
    const current = game();
    setState(
      mode === 'fixed' && current
        ? { game: current, position: current.initial, options: [] }
        : undefined
    );
  };
  const apply = async (command: string) => {
    const current = game();
    setState((previous) =>
      previous && previous.game === current ? edit(previous, command) : previous
    );
  };
  return { game, change, draft, apply, selection };
}

export function TournamentOptions(props: {
  choice: ReturnType<typeof createTournamentOptions>;
}) {
  const choice = props.choice;
  const selected = () => (choice.draft() ? 'fixed' : 'any');
  return (
    <Show when={choice.game()} keyed>
      {(game) => (
        <Section purpose="form">
          <SetupChoice
            dataSet={{ testid: 'tournament-variant-choice' }}
            label={t`Game rules`}
            value={selected()}
            change={(mode) => {
              if (mode !== selected()) choice.change(mode);
            }}
            options={[
              {
                key: 'any',
                label: t`Any competitive variant`,
                testid: 'tournament-rules-any',
              },
              {
                key: 'fixed',
                label: t`Fixed variant`,
                testid: 'tournament-rules-fixed',
              },
            ]}
          />
          <RuleFields game={game} choice={choice} />
        </Section>
      )}
    </Show>
  );
}

function RuleFields(props: {
  choice: ReturnType<typeof createTournamentOptions>;
  game: Game;
}) {
  const choice = props.choice;
  return (
    <Show when={choice.draft()}>
      {(current) => (
        <>
          <Narrative purpose="metadata">
            <Trans>
              Invite players from the tournament to use these rules in every
              game.
            </Trans>
          </Narrative>
          <GameFrameOptions
            options={props.game.groups}
            position={current().position}
            editable
            apply={choice.apply}
          />
          <Show when={choice.selection() === null}>
            <Narrative
              purpose="instruction"
              update="event"
              testId="tournament-rules-error"
            >
              <Trans>
                Choose a competitive combination of rules or reset to the
                defaults.
              </Trans>
            </Narrative>
          </Show>
          <Show when={current().options.length || current().invalid}>
            <Section purpose="quickActions">
              <Action
                scope="item"
                purpose="alternative"
                task="restart"
                label={t`Reset game rules`}
                run={() => choice.change('fixed')}
              />
            </Section>
          </Show>
        </>
      )}
    </Show>
  );
}

export function TournamentVariant(props: { entry: Tournament }) {
  const game = useOptions(() => props.entry.game);
  const options = createMemo(() => props.entry.options);
  const position = createMemo(() => {
    const current = game();
    const commands = options();
    if (!current || !commands) return;
    return tournamentPosition(current.definition, current.initial, commands);
  });
  return (
    <Show when={game() && options()}>
      <Section purpose="form">
        <Narrative purpose="label" testId="tournament-variant">
          <Trans>Fixed variant</Trans>
        </Narrative>
        <Show
          when={position()}
          fallback={
            <Narrative purpose="instruction">
              <Trans>These tournament rules are unavailable.</Trans>
            </Narrative>
          }
        >
          {(fen) => (
            <GameFrameOptions
              options={game()?.groups ?? []}
              position={fen()}
              editable={false}
              apply={async () => undefined}
            />
          )}
        </Show>
      </Section>
    </Show>
  );
}
