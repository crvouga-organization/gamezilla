import entry from '@product/chess-match-shared/chess-computation.actor';

entry({
  post: (value) => globalThis.postMessage(value),
  listen(receive) {
    globalThis.addEventListener('message', (event: MessageEvent<unknown>) =>
      receive(event.data)
    );
  },
  close: () => globalThis.close(),
});
