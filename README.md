# Moonboard Lights

A phone web app for showing decorative patterns, animations and pixel-art images on a Moonboard's official LED kit over Bluetooth.

Work in progress. Right now it holds a **speed test page** (`speed-test/`) that measures how fast the board can change its lights.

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

See `src/moonboard.js`. The protocol details were checked against [Boardsesh](https://github.com/boardsesh/boardsesh)'s Moonboard code (Apache-2.0) and on a real board.

## Not affiliated

This is an unofficial hobby project and isn't affiliated with or endorsed by Moon Climbing.
