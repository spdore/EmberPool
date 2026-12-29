# EmberPool web edition

Use Node.js 24. Install the root dependencies with `npm ci` and the server dependency with `npm ci --prefix online`. From the project root run `node online/build.mjs`. Start the server from `online/dist` with `node server.cjs` and open http://127.0.0.1:8080. The build bundles the browser and opponent worker separately and shares the game rules with the server.

Run the following checks from the project root.

- `npm test` checks physics, aiming, rules and AI matches.
- `node online/test.mjs` opens two Chrome pages against a temporary local server. An optional URL uses an existing deployment. Leave TEST_LOCAL_ASSETS unset for a full network test.
- `node online/match-test.mjs` runs two full WebSocket matches with accelerated timers on an isolated local server. It checks matching snapshots, votes, switching games and replay.
- `node online/meter-test.mjs` counts completed GPU fences independently of the readout and exercises both aiming and live shots. Set `METER_SIZE` to an output size such as `2560x1440`.
- `node online/orbit-test.mjs` drives a right-button camera sweep and checks the transition back to a stationary view. It briefly delays animation callbacks to exercise the slow path, then removes the delay before sampling. It accepts the same output size and an optional deployment URL.

Moving cameras normally use the same 2×2 supersampling as stationary play. After sustained frame misses the renderer spreads four subpixel positions across successive full-resolution frames, reprojecting visible surfaces using camera pose and depth. This changes the sampling of fine edges in motion. The first stationary frame rebuilds all four samples before the renderer can reuse any tiles. Both paths draw the same scene, materials, lights and balls. The P key only controls the performance meter and uncapped scheduling.

The room owner chooses the rules and shares the six-digit code. The server accepts shots only from the current seat and computes the result. Browsers animate the accepted shot locally and apply the server snapshot after it stops. The server does not receive local camera controls or trajectory previews. Local display settings are not access controls.

An explicit exit closes the room. A disconnected seat is retained for five minutes. Refreshing the same tab uses its session storage to resume. Active rooms live in process memory and do not survive a server restart. Run a single server instance. The reverse proxy must forward WebSocket upgrades at /play and preserve the browser Origin. By default the example runs on loopback. For a custom hostname, set ORIGIN to the full public HTTP(S) origin before building and pass the same ORIGIN to the server or to Compose. The build uses it for the WebSocket content security policy. Never commit a production environment file.


The default station synthesizes 24 original tracks locally from the arrangements in `app/sessions.mjs`. Open the music settings to switch to one of the three optional recordings. The initial menu does not preload the recordings. Run `node online/transport-test.mjs` after building to check transfer sizes, cache validation, and compressed responses.

The optional recordings are by Kevin MacLeod (incompetech.com), under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The audio frames are unchanged. The distributed files retain the title, artist and composer tags. Other metadata and artwork were removed. Playback applies volume automation.

- [George Street Shuffle](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1300035)
- [Night on the Docks - Sax](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1100137)
- [Jazz Brunch](https://incompetech.com/music/royalty-free/index.html?isrc=USUAN1700074)

The web impact bank contains trimmed, filtered, level-adjusted mono PCM excerpts at 48 kHz from these CC0 Freesound recordings.

- https://freesound.org/people/ChloePieterse/sounds/763603/
- https://freesound.org/people/bsumusictech/sounds/62331/
- https://freesound.org/people/huubjeroen/sounds/218168/
- https://freesound.org/people/Caitlin_100/sounds/365525/
- https://freesound.org/people/Caitlin_100/sounds/365477/
