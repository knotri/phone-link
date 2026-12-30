# Phone link

One static page that connects a phone's browser straight to a program on a PC in the same network, with a QR code and
no server in between. The program says what the phone is for: a dashboard, a camera that sees where you look, or a
microphone that hears how loud something is.

**Privacy:** no sound and no picture ever leaves the phone. It sends loudness numbers (200 a second), or 17 numbers per
camera picture (below, "Eyes"), and only to the PC whose code was scanned. The face tracking runs on the phone. Its library
(MediaPipe) wants to send statistics about its speed to Google once a minute: this page does not let it. A rule in
`index.html` allows web requests to the page's own address only, and `eyes-core.js` refuses the rest before that. The part of the link behind `#` holds the PC's local address and a one-time secret; browsers don't send that
part to the web server.

## How it connects

WebRTC normally needs a server to pass on each side's half of a handshake. Here:

1. The PC opens a UDP port and shows a QR code: this page + `#` + base64url of
   `version (1) | IPv4 (4) | port (2, big endian) | SHA-256 of its certificate (32) | secret (16)`.
2. The page writes the PC's answer itself from that. ICE user = hex of the secret's first 4 bytes, ICE password = hex of
   the other 12. The PC is an "ICE lite" side: it only replies.
3. The PC learns the phone's name from its first connection check, which must be signed with that password.

## Messages

JSON, one object each, `k` is the kind. Two data channels, agreed in advance: `fast` (id 0, unordered, never resent) and
`sure` (id 1, reliable). Unknown kinds are ignored.

| from | channel | message |
|---|---|---|
| phone | sure | `{k:"hi", page:4}` |
| phone | sure | `{k:"mic", state:"off"/"on"/"denied", processed:bool}` (`processed`: the browser kept its volume or noise filter on) |
| phone | fast | `{k:"levels", ms:5, db:[..]}` loudness above 800 Hz, one value per `ms`, oldest first |
| phone | sure | `{k:"cam", state:"off"/"loading"/"on"/"denied"/"failed", side:"off"/"front"/"rear", note}` (`note`: why it failed: the browser, which part (`camera`, `picture`, `tracking`) and the browser's own words) |
| phone | fast | `{k:"eyes", age, v:[..], light, fps}` one per camera picture; `age` = ms since it was taken, `v` = "Eyes", `[]` = no face, `light` = brightness of the face 0..1 (not in every one) |
| phone | fast | `{k:"pong", id}` |
| PC | fast | `{k:"ping", id, ms}` four a second; `ms` = the last time there and back, the page shows half of it |
| phone | sure | `{k:"page", page:"drive"/"race"/"tyres"}` the dashboard was tapped: this page is up now |
| PC | sure | `{k:"do", mic:bool, dash:bool, cam:"off"/"front"/"rear", page, step:"use"/"place"/"still"}` what the phone is for, the dashboard page to show, and whether the player is finding a place for it or it must not move. Never sent (an older program) = microphone |
| PC | fast | `{k:"dash", ..}` the numbers in the head of `dash.js`, all or some; what is left out stays |
| PC | sure | `{k:"say", title, text}` text to show |
| PC | sure | `{k:"bye"}` finished: microphone and camera off |

## Eyes

17 numbers, as the camera sees it (not mirrored: your right is on its left):

| nr | what |
|---|---|
| 0-2 | head: yaw, pitch, roll (degrees) |
| 3-5 | head: place from the camera x, y, z (about cm: the lens is not known) |
| 6-8 | your right eye: iris along the eye, across it (eye widths from its middle), how open |
| 9-11 | your left eye: the same |
| 12-13, 14-15 | the face model's own guess of where that eye looks: sideways, up (-1..1) |
| 16 | how shut the more closed eye is (0..1) |

Turning that into a place on a monitor needs a calibration; the PC does it.

## When the camera or the tracking fails

The page helps itself first. Camera: four tries, 0.8 s apart, asking for less each time (another tab or the code scanner may
still hold it). Tracking: beside the page on the graphics chip, then on the processor, then the same two on the page itself;
a way counts only when it has read a real picture, and one that stops working later is left for the next. Only then does it
say what failed.

A changed page: raise `PAGE` and every `?v=` (`index.html`, `eyes.js`, `eyes-worker.js`), or phones mix old and new files.

## Files

`index.html` the page and the link, `dash.js` the dashboard, `eyes.js` the camera, `eyes-worker.js` + `eyes-core.js` the
tracking beside the page's own work, `eyes/` = MediaPipe Tasks Vision 1.5.0 and its face model, unchanged, by Google, Apache 2.0
(`eyes/LICENSE`, `eyes/NOTICE`), loaded only when the camera is used (about 20 MB, kept by the browser). `fonts/`: Barlow Condensed (OFL).
