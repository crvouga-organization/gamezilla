# Game navigation

For a new game, register the supported capabilities in `defineGame` and supply the board and presentation through `defineGameClient`. The platform mounts the matching screens. See the [Connect Four capabilities](../connect-four-shared-ts/src/connect-four-game.ts) and [client registration](../connect-four-client-ts/src/connect-four-game-client.tsx).

## Adding a mode

1. Map the mode's current facts to [`PlayBoard`](src/play-navigation.ts). A participant whose controls are unavailable is `locked`. A spectator is `watching`.
2. Pass the accessor and menu callback to [`usePlayNavigation`](src/game-stage-back.tsx). Render [`ModeScreens`](src/mode-screens.tsx) with the resulting controller, setup and play views. The [matchmaking adapter](../game-matchmaking-client-ts/src/multiplayer-screen.tsx) is a working example.
3. Keep game commands bound to the observed round ID. Return false when a command is no longer applicable. Throw a retryable error on failure. The controller waits for both acceptance and a terminal board update before leaving.

## Changing navigation

Edit [`playSpec` and `transition`](src/play-navigation.ts). Each row declares the visible screen, lock, available commands and response to board updates. Omitted commands have no effect. A replacement round invalidates the previous request. Minimize preserves the space visit without dispatching a game event.

Run the [transition tests](tests/play-navigation.test.ts) and [mode integration tests](../games-harness-ts/tests/game-mode-setup.test.ts). Generate the Mermaid graph for review from the repository root.

```sh
bun libs/spaces-client-ts/scripts/play-navigation-diagram.ts
```

The graph includes all command edges and representative board updates. The executable spec covers every board update, including reconnects and changes of round.
