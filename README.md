# Moonboard Lights

A phone web app for showing decorative patterns, animations and pixel-art images on a Moonboard's official LED kit over Bluetooth.

Work in progress. **Try it: https://epsis.github.io/moonboard-lights/**

- Seven animated presets (Ripple, Sweep, Rain, Sparkle, Snake, Bounce, Spiral) with speed and colour controls. Tap the wall picture to send a ripple from that spot.
- A **Weather** tab: local weather on your phone, and the temperature plus an animated sky on the wall (data from [Open-Meteo](https://open-meteo.com)).
- A **Text** tab that scrolls your message across the wall, or shows it one letter at a time.
- Playable **Snake**, **Pong** (against an easy, medium or hard computer, two players on one phone, or two phones linked with a room code, even on two different boards) and **Stack Drop** (a falling-block puzzle in a 4-wide well) on the wall, steered with on-screen arrows or by swiping.
- A live preview of the wall, which also works without a board.
- `designer/` is the Pattern Designer: a gallery of every pattern and weather graphic, and an 11×18 grid editor that exports pattern code. Paste that code into `CUSTOM_PATTERNS` in `src/custom.js` to add it to the app.
- `speed-test/` holds the page used to measure the board's limits.

## What the official controller can do

Measured on a real board:

- Three colours: green, blue and red.
- Up to **22 lit holds** (about 100 bytes) per frame. Bigger messages crash the controller.
- Each message replaces the whole board.
- Small frames update about 15 times a second.

The app trims every frame to these limits before sending it.

## Using it

- **iPhone:** open the page in the free [Bluefy](https://apps.apple.com/app/id1492822055) browser (Safari can't use Bluetooth).
- **Android:** open the page in Chrome.
- Close the official Moonboard app first, since the board only talks to one phone at a time.

## How the board's Bluetooth works

The controller uses the Nordic UART service (`6E400001-…`). Write text to its RX characteristic (`6E400002-…`) in chunks of up to 20 bytes:

```
l#S0,P35,E197#
```

- `S` = green, `P` = blue, `E` = red. Those are the only colours.
- Numbers are LED addresses 0 to 197. The strip snakes up column A, down column B, and so on, so the hold in column `c` (0–10) and row `r` (0–17, bottom to top) is `c * 18 + (c even ? r : 17 - r)`.
- `l##` clears the board.

See `src/moonboard.js`. Presets live in `src/presets.js`, each one a small function that returns the next frame. The protocol details were checked against [Boardsesh](https://github.com/boardsesh/boardsesh)'s Moonboard code (Apache-2.0) and on a real board.

## Linking two phones

Two-phone Pong uses [PeerJS](https://peerjs.com) (MIT licence, included in `vendor/`). PeerJS's free public server only introduces the two phones using the room code; game messages then travel directly between them.

## Not affiliated

This is an unofficial hobby project and isn't affiliated with or endorsed by Moon Climbing.
