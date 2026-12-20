# virtual-wled

A local WLED controller with no hardware. It speaks the JSON API, and it draws the strip in a browser so you can see what a write actually did.

Most WLED client bugs are invisible. The device answers `{"success":true}`, `/json/state` reports the new colour, and the LEDs stay dark. The usual cause is master power: a colour, palette, effect or segment payload carries no `on`, so it is accepted over a dark strip and displays nothing. This tool keeps the written colours, renders the strip black while power is off, and says why.

This is an independent project. It is not affiliated with the WLED project.

## Start

Needs Node 18 or later. No packages to install.

```bash
node server.mjs --port 8080 --leds 150
```

Open [http://127.0.0.1:8080](http://127.0.0.1:8080). Point your client at the same address.

```bash
node server.mjs --port 8080 --leds 150 --strip 248 --name "Desk" --ver 0.15.0
```

| Flag | Default | Meaning |
| --- | --- | --- |
| `--port` | `8080` | HTTP port |
| `--host` | `127.0.0.1` | Bind address |
| `--leds` | `150` | LED count WLED is configured to drive |
| `--strip` | same as `--leds` | How many LEDs are physically on the strip |
| `--name` | `Virtual WLED :<port>` | Name reported by `/json/info` |
| `--ver` | `0.15.0` | Firmware version string |

WLED cannot sense the strip. `--leds` and `--strip` can differ: LEDs past the configured count never light, and a count past the strip lights nothing extra.

## See a write

```bash
# Power on, then paint the first segment orange.
curl -X POST http://127.0.0.1:8080/json/state \
  -H 'Content-Type: application/json' \
  -d '{"on":true,"bri":180,"seg":[{"col":[[255,80,0]]}]}'

# This write succeeds and the strip stays dark if power is off.
curl -X POST http://127.0.0.1:8080/json/state \
  -H 'Content-Type: application/json' \
  -d '{"on":false}'
curl -X POST http://127.0.0.1:8080/json/state \
  -H 'Content-Type: application/json' \
  -d '{"seg":[{"col":["FF5000"]}]}'
```

The page also has a JSON box and a request log, so you can try payloads without a client.

## API

Implemented:

- `GET /json`, `/json/state`, `/json/info`, `/json/si`, `/json/eff`, `/json/pal`, `/json/cfg`
- `POST /json` and `POST /json/state` (and the other non-`cfg` `/json` paths, as WLED does)
- `"on": true`, `false`, or `"t"` to toggle
- Brightness, segments, `stop: 0` deletion, `len`
- RGB arrays and hex colour strings
- Per-pixel `i` writes: a run, a range fill, and individually addressed pixels
- `v: true` verbose replies
- `POST /json/cfg` to change the LED count

Left out of this release, on purpose:

- Effect animation and palette rendering. Effects are stored and named; the strip shows the segment's primary colour.
- 2D matrices, WebSocket, UDP/DDP, mDNS
- Presets, playlists, nightlight fading

A mock that pretended to run Rainbow and did not would teach the wrong API.

## Tests

```bash
npm test
```

## License

MIT
