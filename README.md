![AudioBridge — Watch on your Mac. Listen on your iPhone or iPad.](assets/banner.png)

<p align="center">
  <strong>v0.1.0 · Experimental</strong> &nbsp; / &nbsp; Chrome 116+ on macOS → Safari on iOS or iPadOS
</p>

Share the sound from a single YouTube or Twitch tab with your phone or tablet over a direct WebRTC connection. Keep the picture on your Mac and listen through headphones connected to your mobile device.

| Feature | How it works |
| --- | --- |
| Continuous YouTube playback | Move between videos in the same tab, including autoplay, without pairing again. Twitch sessions stay on one URL. |
| Adjustable video delay | Match the picture to the sound in 10 ms steps. Each site remembers its own setting. |
| Local playback | Choose a static GitHub Pages receiver or run the page locally. No AudioBridge account or external relay is required. |

## Quick start

Connect both devices to the same local network. Extract the ZIP and open [START.html](START.html) in a browser for the full offline guide.

1. **Mac** — Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked** and select the `Chrome/` folder.
2. **Choose a receiver** — **Use GitHub Pages** is on by default. Verify the [receiver](https://z-421.github.io/AudioBridge/) in Safari and skip Python. See [PAGES.md](PAGES.md) for self-hosting.
   - **Optional local mode** — Uncheck **Use GitHub Pages** on the Mac. On your iPhone or iPad, save `listen.py` in Files. In [a-Shell mini](https://apps.apple.com/de/app/a-shell-mini/id1543537943), run `pickFolder`, select that folder and run `python listen.py`.
3. **Pair** — Click AudioBridge on the stream tab. Scan the QR code, open it in Safari and copy the reply back to your Mac. Click **Show pairing code**. Send audio only if all 12 characters match.
4. **Listen** — Tap **Play audio** in Safari. If sound arrives late, enable video sync on the Mac and increase the delay.

> **To stop sharing, click Stop on your Mac.** Pausing Safari leaves capture active. Everything audible in the selected tab, including ads, is shared.

## How it works

Safari loads the page from GitHub Pages or a one-shot Python server. The invitation follows the URL fragment marker. The receiver reads it in Safari and removes it from the address bar. Only use a trusted site because the page code can read the invitation. The host sees normal page requests. The audio travels directly between peers.

```mermaid
flowchart LR
    A["Chrome tab"] --> B["AudioBridge extension"]
    B -->|WebRTC audio| C["Safari"]
    D["GitHub Pages or local Python"] -->|Loads page once| C
    B -->|Optional video delay| E["Mac display"]
```

## Permissions, privacy and limitations

- Captured player full-screen events request browser full screen for the active source tab. An explicit button is also available. Chrome's toolbar preference is user-controlled. Run node tests/fullscreen.cjs for simulated window transitions. Native macOS transitions require hardware validation.

- Chrome requires activeTab and tabCapture. The app only accepts the HTTPS
  YouTube and Twitch hosts listed in Chrome/source.js. This is an application
  rule, not a browser-enforced host permission. There are no persistent host
  permissions. All audio from that tab, including ads, is in scope.
- Optional scripting is requested on Enable video sync. Chrome can remember
  this grant. Only bundled code runs in the isolated world on the selected
  main frame. Sync uses an in-memory frame queue and draws in the same page.
  It never sends video. Only the numeric per-site delay is saved by the app.
- In local mode, a Python process on 127.0.0.1:8765 serves one bundled document with
  SHA-256 CSP hashes for its CSS and JavaScript. It exits after delivery or
  a three-minute wait. No folder is shared. Restart before reloading Safari.
  Keep a-Shell mini visible next to Safari while loading the document.
- Both browsers exchange a fresh offer and a single answer through an invitation
  and a trusted clipboard. Compare all 12 hexadecimal characters on trusted
  screens before confirming. The displayed value is the first 48 bits of SHA-256
  over both messages, including the browser DTLS fingerprints. It is not
  independent identity verification. Keep the two pairing messages private.
- A send-only audio transceiver is negotiated with no captured media. Capture
  starts only after confirmation and the peer's connected event. No external
  STUN or TURN service is configured. Local host candidates and mDNS names
  are exchanged. The browser handles DTLS-SRTP. This cannot guarantee physical
  proximity or rule out VPN routes. Network metadata may still be visible.
- Stop on Mac to end capture immediately. Pausing the player does not stop
  sharing. A remote stop or network loss may take time for the Mac to detect.
  A reported disconnect, out-of-scope navigation, tab closure or replacement
  ends the session. Once connected, direct changes between YouTube playback
  pages (/watch?v=..., /live/... or /shorts/...) on the same origin and same
  tab are allowed by default, including autoplay. Uncheck the option before
  approval for single-URL mode. Twitch retains its single-URL behavior.
  Full page loads can briefly mute audio. If Chrome ends tab capture, pair again.
  The user should stop before navigating or switching to sensitive content.
- Session UI fields and video buffers are discarded. System clipboard, browser
  history, OS snapshots and third-party clipboard managers are outside app
  control. No audio files, telemetry or analytics are written by this app.
  Only use trusted local software and devices. Do not ignore a port-in-use error.

## Build and functional tests

Use Python 3.11+ for developer tests with playwright, pillow, zxing-cpp and
aiortc. Install Playwright Chromium or point CHROMIUM to a compatible executable.
The build script itself only needs the Python standard library.

    node tests/fullscreen.cjs
    node tests/pages.cjs
    python3 src/build.py
    python3 tests/bootstrap.py
    PAIR_ONLY=1 python3 tests/loopback.py
    python3 tests/transport.py
    python3 tests/video.py

bootstrap.py checks the real local single-page process and browser load.
loopback.py in pairing-only mode uses real Chromium SDP, QR decoding and UI,
with simulated ICE host, connection states, Chrome APIs and synthetic audio.
transport.py sends audio over real DTLS-SRTP between two aiortc peers on
loopback with a test address mapping and app message codec. video.py uses a
local synthetic video fixture and mock extension port. No live sites are tested.
These tests do not exercise installed Chrome extension permissions or Safari
on physical Apple devices, measure end-to-end delay, or constitute an audit.

For a hardware check, use a public stream and low volume. Compare codes, check
playback, enable sync, then stop on Mac and confirm that the original picture
and audio return. For a second session restart the receiver. A full unattended
audio test on a LAN-equipped test machine can be attempted by omitting PAIR_ONLY.

## Third-party code

The bundled QR code generator is qrcode-generator 1.4.4 by Kazuhiko Arase. See [THIRD-PARTY.txt](THIRD-PARTY.txt) for its MIT license.
