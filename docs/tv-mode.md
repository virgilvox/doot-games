# TV Mode implementation and testing

## Design and compatibility

The TV runs Doot’s existing host and game engine. Players still communicate over CLASP. The phone sends host actions through a separate control channel. The TV never needs the host’s account cookie.

1. **Pairing.** The TV displays a short-lived code. The signed-in host claims it via `/api/screen`. Browser QR and Cast deliver the same pairing challenge. The server keeps pairing and control state in memory, so a server restart requires pairing again.
2. **Controls.** The shared `GameHost` publishes a `HostControl` through Vue injection. The TV reports the room, progress, available action and any unmet requirement. The callback stays on the TV. The server checks the run and revision so a delayed double tap cannot advance the next phase. An independently joined phone gets controls only when its account owns a unique matching TV room.
3. **Adding a game.** Compositions using the shared host inherit its existing phase controls. For a dedicated host, inject `hostControls` from `packages/games/src/runtime/hostControls.ts` and follow `GameHost.vue`. Publish a fresh control on every phase or round change, even if the label repeats. Expose a label and local `apply` callback only when legal, otherwise publish the requirement or clear the action. Keep ordinary host controls when the injection is absent. Test with a host and guest, including a stale tap after an automatic transition.

The interface supports one primary action at a time. Dedicated games requiring several simultaneous controls or keyboard input still need individual work. The picker and launch API both check `supportsSharedLobby` in the game catalog. The initial allowlist covers games using the shared host. Bingo, Call It, Circuit Cypher, Open Mic, Quiz or Die, Truth or Share, Pit Party and Retro Arcade use dedicated hosts and are excluded. Before enabling a dedicated host, extend the provider in `HostRoom.client.vue`, verify the full game lifecycle and update the catalog guard and its test together.

### Lifecycle and limitations

- The host QR expires after two minutes. The TV and remote receive separate credentials. After pairing, host actions renew a 12-hour idle lease. The display has no account session from the phone. Treat the TV as trusted because it receives the host game configuration, including answers.
- The display polls for commands every 500 ms during play. The remote polls for the current action. Pairing requires one server process. A server restart loses the pairing, and a TV reload loses the running game. Choose another game from the remote after an interruption.
- `TvEvening` owns the host connection. Switching games remounts the game inside that connection. The engine’s `prepareLobby` keeps the room and players, clears previous round data and resets teams before loading the new game.
- Feature flags are read when Nuxt starts in development or when you build for production. Configure the public origin consistently for login and QR links. Leave `CAST_APP_ID` unset for browser-only hosting.

## Try it without Cast

From a clean checkout with the usual Doot prerequisites, run the following commands.

```sh
pnpm install
DOOT_TV_NATIVE=1 PUBLIC_BASE_URL=http://localhost:3000 pnpm dev
```

1. Open `http://localhost:3000/tv` in a private window. In a separate regular window, open `http://localhost:3000/remote` and sign in or create a test account if prompted. Enter the displayed host code. For a physical TV and phone, use a shared HTTPS origin as `PUBLIC_BASE_URL` instead of localhost, restart the server and scan the TV QR. Both clients need access to the game relay.
2. Choose **Guess** under **Game types** if your saved games appear first. Check that the player QR and room code fit on the TV without scrolling. The TV should have no **Start game** button.
3. Select **Join as player** on the remote and join by name. Join a guest in another browser profile using the player code. Only the host should see **Start game**.
4. Start, open voting, answer from both players, lock voting and reveal. Confirm that the TV updates and the host never needs to change tabs.
5. Reload the TV and start a fresh game from the paired remote. Disconnect the TV and check that the old remote can no longer advance it.

## Optional Google Cast test

Follow [Google’s Cast registration guide](https://developers.google.com/cast/docs/registration) to register a **Custom Web Receiver** pointing to `https://<your-host>/tv?cast=1`. For an unpublished application, register each test receiver device too. The receiver must be able to load your deployment.

Set `CAST_APP_ID` to your own application ID alongside `DOOT_TV_NATIVE=1` before starting Nuxt. In Chrome on a Mac on the same network as the receiver, open a saved game you own, choose **Cast to TV** and select the TV. Check that the Mac opens the remote. Scan the player QR with an iPhone signed into the same account and start from the phone. Check that the Mac shows the next action. The iPhone does not have to initiate Cast.


## Automated browser checks

Use a disposable local database. These scripts create test accounts and saved games. Install Playwright Chromium with `pnpm exec playwright install chromium`. From the repository root, start an isolated test instance with a reachable CLASP relay and a dummy Cast ID for the simulated SDK.

```sh
DOOT_TV_NATIVE=1 CAST_APP_ID=12345678 PUBLIC_BASE_URL=http://127.0.0.1:3175 \
  DATABASE_URL=file:./.data/tv-test.sqlite \
  pnpm --filter @doot-games/web dev --host 127.0.0.1 --port 3175
```

In another terminal, run the tests sequentially. The Cast test uses a simulated sender and receiver. It does not test device discovery.

```sh
node scripts/tv-cast-smoke.mjs
node scripts/tv-switch-smoke.mjs
node scripts/tv-remote-smoke.mjs
```
