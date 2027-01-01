import { afterEach, expect, mock, test } from 'bun:test';
import { explained } from '@platform/ui-semantic-client/semantic-content';
import { cleanup, screen, waitFor, within } from '@solidjs/testing-library';
import { flush } from 'solid-js';
import { FINISHED, GAME, mountScreen } from './matchmaking-screen-fixture';

afterEach(cleanup);

const press = async (testId: string) => {
  (await screen.findByTestId(testId)).click();
  flush();
};

const reportButton = async () =>
  within(await screen.findByRole('dialog', { name: 'Game over' })).getByTestId(
    'multiplayer-report'
  );

const openReport = async () => {
  (await reportButton()).click();
  flush();
};

function finished(props: Parameters<typeof mountScreen>[0]['props'] = {}) {
  return mountScreen({
    stage: 'finished',
    props: { game: FINISHED, ...props },
  });
}

test('a match still being played has nobody to report', () => {
  mountScreen({ stage: 'playing', props: { game: GAME } });
  expect(screen.queryByTestId('multiplayer-report')).toBeNull();
});

test('nothing is sent until the person confirms the report', async () => {
  const view = finished();
  const { report } = view.props().commands;
  await openReport();
  expect(screen.getByRole('dialog', { name: 'Report Bob?' })).toHaveTextContent(
    'Until then nothing changes for the player'
  );
  await press('multiplayer-report-cancel');
  expect(report).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(screen.queryByTestId('multiplayer-report-send')).toBeNull()
  );
  await openReport();
  await press('multiplayer-report-send');
  expect(await screen.findByTestId('multiplayer-report-sent')).toBeVisible();
  expect(report).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith('bob');
});

test('a report temporarily replaces the result without removing the status row from the final board', async () => {
  const view = finished();
  const report = await reportButton();
  const row = view.container.querySelector('[data-stage-status]');
  report.click();
  flush();
  expect(screen.queryByRole('dialog', { name: 'Game over' })).toBeNull();
  expect(row).toHaveAttribute('data-has-result', 'true');
  await press('multiplayer-report-cancel');
  await press('game-result-close');
  expect(row).toContainElement(await screen.findByTestId('game-show-result'));
  expect(view.props().commands.report).not.toHaveBeenCalled();
});

test('cancelling a report from the board leaves the offer there to answer', async () => {
  const view = finished({ game: { ...FINISHED, rematch: 'answer' } });
  await press('game-result-close');
  const show = await screen.findByTestId('game-show-result');
  const controls = view.container.querySelector('[data-game-slot="controls"]');
  await press('multiplayer-report');
  expect(controls).toHaveAttribute('inert');
  await press('multiplayer-report-cancel');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(controls).not.toHaveAttribute('inert');
  expect(screen.getByTestId('game-show-result')).toBe(show);
  expect(screen.getByTestId('multiplayer-accept-rematch')).toBeEnabled();
  expect(screen.getByTestId('multiplayer-decline-rematch')).toBeEnabled();
  expect(screen.queryByTestId('multiplayer-new-opponent')).toBeNull();
  expect(view.props().commands.report).not.toHaveBeenCalled();
});

test('at a bigger table the person says who the report is about', async () => {
  const view = finished({
    game: {
      ...FINISHED,
      players: 4,
      reportable: [
        { id: 'bob', side: 'black', name: 'Bob' },
        { id: 'carol', side: 'red', name: 'Carol' },
        { id: 'dave', side: 'blue', name: 'Dave' },
      ],
    },
  });
  await openReport();
  const send = screen.getByTestId('multiplayer-report-send');
  expect(send).toBeDisabled();
  expect(send).toHaveAccessibleDescription('Choose a player to report.');
  await press('multiplayer-report-red');
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Report Carol?');
  expect(send).toBeEnabled();
  expect(send).not.toHaveAttribute('aria-describedby');
  view.set({ online: false });
  flush();
  expect(send).toBeDisabled();
  expect(send).toHaveAccessibleDescription('Reconnect to report this match.');
  expect(screen.getByText('Reconnect to report this match.')).toBeVisible();
  await press('multiplayer-report-send');
  expect(view.props().commands.report).not.toHaveBeenCalled();
  view.set({ online: true, devicePending: true });
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Report Carol?');
  expect(send).toBeDisabled();
  view.set({ devicePending: false });
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Report Carol?');
  expect(send).toBeEnabled();
  expect(send).not.toHaveAttribute('aria-describedby');
  await press('multiplayer-report-send');
  await screen.findByTestId('multiplayer-report-sent');
  expect(view.props().commands.report).toHaveBeenCalledTimes(1);
  expect(view.props().commands.report).toHaveBeenCalledWith('carol');
});

test('losing control during a report waits for a fresh confirmation on this device', async () => {
  const view = finished();
  const { report } = view.props().commands;
  await openReport();
  const send = screen.getByTestId('multiplayer-report-send');
  expect(send).toBeEnabled();
  view.set({ devicePending: true });
  expect(send).toBeDisabled();
  expect(send).toHaveAccessibleDescription(
    'This device needs control of the space to report this match.'
  );
  expect(screen.getByTestId('multiplayer-report-cancel')).toBeEnabled();
  await press('multiplayer-report-send');
  view.set({ online: false });
  expect(send).toHaveAccessibleDescription('Reconnect to report this match.');
  view.set({ online: true, devicePending: false });
  expect(report).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Report Bob?');
  expect(send).toBeEnabled();
  expect(send).not.toHaveAttribute('aria-describedby');
  await press('multiplayer-report-send');
  await screen.findByTestId('multiplayer-report-sent');
  expect(report).toHaveBeenCalledTimes(1);
  expect(report).toHaveBeenCalledWith('bob');
});

test('a player disappearing from the report list never redirects the report to someone else', async () => {
  const view = finished({
    game: {
      ...FINISHED,
      players: 3,
      reportable: [
        { id: 'bob', side: 'black', name: 'Bob' },
        { id: 'carol', side: 'red', name: 'Carol' },
      ],
    },
  });
  await openReport();
  await press('multiplayer-report-red');
  view.set({ game: { ...FINISHED, players: 3 } });
  flush();
  const send = screen.getByTestId('multiplayer-report-send');
  expect(send).toBeDisabled();
  expect(send).toHaveAccessibleDescription('Choose a player to report.');
  expect(view.props().commands.report).not.toHaveBeenCalled();
  await press('multiplayer-report-black');
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Report Bob?');
  expect(send).toBeEnabled();
});

test('replacing a sole opponent requires choosing the new person explicitly', async () => {
  const view = finished();
  await openReport();
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Report Bob?');
  view.set({
    game: {
      ...FINISHED,
      reportable: [{ id: 'carol', side: 'black', name: 'Carol' }],
    },
  });
  flush();
  expect(screen.getByTestId('multiplayer-report-send')).toBeDisabled();
  expect(view.props().commands.report).not.toHaveBeenCalled();
  await press('multiplayer-report-black');
  expect(screen.getByRole('dialog')).toHaveAccessibleName('Report Carol?');
});

test('a refused report says why and can be closed', async () => {
  const view = finished();
  view.set({
    commands: {
      ...view.props().commands,
      report: mock(() =>
        Promise.reject(explained('Every report for today is sent.'))
      ),
    },
  });
  await openReport();
  await press('multiplayer-report-send');
  expect(await screen.findByTestId('multiplayer-report-error')).toBeVisible();
  expect(screen.getByRole('dialog')).toHaveTextContent(
    'Every report for today is sent.'
  );
});

test('the reason stays readable when the match is read again', async () => {
  const view = finished();
  view.set({
    commands: {
      ...view.props().commands,
      report: mock(() => Promise.reject(explained('Every report is sent.'))),
    },
  });
  await openReport();
  await press('multiplayer-report-send');
  await screen.findByTestId('multiplayer-report-error');
  view.set({ game: { ...FINISHED, reportable: [...FINISHED.reportable] } });
  flush();
  expect(screen.getByTestId('multiplayer-report-error')).toBeVisible();
});

test('a report waits for the connection', async () => {
  const view = finished();
  view.set({ online: false });
  expect(await reportButton()).toBeDisabled();
});
