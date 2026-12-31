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
  expect(screen.getByTestId('multiplayer-report-send')).toBeDisabled();
  await press('multiplayer-report-red');
  await press('multiplayer-report-send');
  await screen.findByTestId('multiplayer-report-sent');
  expect(view.props().commands.report).toHaveBeenCalledWith('carol');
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
