import { createSteadyEffect } from '@platform/clock-client/steady';
import type { JSX } from '@solidjs/web';
import {
  type Accessor,
  createContext,
  createSignal,
  Show,
  useContext,
} from 'solid-js';

export type ResultVerdict = 'won' | 'lost' | 'drawn';

type Position = string | undefined;
type Slot = {
  position: Accessor<Position>;
  setPosition: (position: Position) => void;
};
const CurrentBoard = createContext<Slot | null>(null);
export const ResultAction = createContext<
  ((props: { position: string; verdict: ResultVerdict }) => JSX.Element) | null
>(null);

export function ResultScope(props: { children: JSX.Element }) {
  const [position, setPosition] = createSignal<string>();
  return (
    <CurrentBoard value={{ position, setPosition }}>
      {props.children}
    </CurrentBoard>
  );
}

export function FinalPosition(props: { value: Position }) {
  const board = useContext(CurrentBoard);
  if (!board) return null;
  createSteadyEffect(
    () => props.value,
    (value) => {
      board.setPosition(value);
      return () => board.setPosition(undefined);
    }
  );
  return null;
}

export function ShareAction(props: { verdict: ResultVerdict | 'neutral' }) {
  const board = useContext(CurrentBoard);
  const Action = useContext(ResultAction);
  const result = () => {
    const position = board?.position();
    const verdict = props.verdict;
    return Action && position && verdict !== 'neutral'
      ? { Action, position, verdict }
      : null;
  };
  return (
    <Show when={result()} keyed>
      {(data) => (
        <data.Action position={data.position} verdict={data.verdict} />
      )}
    </Show>
  );
}
