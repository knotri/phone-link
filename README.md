# Phone link

One static page that connects a phone's browser straight to a program on a PC in the same network, with a QR code and
no server in between. The program says what the phone is for: a dashboard, a camera that sees where you look, or a
microphone that hears how loud something is.

**Privacy:** everything goes to the PC whose code was scanned, encrypted, over the local network, and to nobody else. Sound never
leaves the phone, only loudness numbers (200 a second). Camera pictures go to the PC when its program asks for them (`pics`);
the PC finds the eyes in each and forgets it. Otherwise the face tracking runs on the phone and 17 numbers per picture go out
(below, "Eyes"). The tracking library (MediaPipe) wants to send statistics about its speed to Google once a minute: this page does not let it. A rule in
`index.html` allows web requests to the page's own address only, and `eyes-core.js` refuses the rest before that. The part of the link behind `#` holds the PC's local address and a secret; browsers don't send that
part to the web server.

## How it connects

WebRTC normally needs a server to pass on each side's half of a handshake. Here:

1. The PC opens a UDP port and shows a QR code: this page + `#` + base64url of
   `version (1) | IPv4 (4) | port (2, big endian) | SHA-256 of its certificate (32) | secret (16)`.
2. The page writes the PC's answer itself from that. ICE user = hex of the secret's first 4 bytes, ICE password = hex of
   the other 12. The PC is an "ICE lite" side: it only replies.
3. The PC learns the phone's name from its first connection check, which must be signed with that password.

The PC keeps its certificate, secret and port, so the same code works again after a restart of the program: a page left open connects by
itself, and so does the page's icon on a Home Screen (an iPhone gives a page the whole screen only that way; there is no manifest
because the icon must keep the part behind `#`). Another address for the PC = another code.

## Screen

It stays on while the PC needs the phone (Screen Wake Lock). A phone may refuse (Low Power Mode, or it wants a tap first) or take it
back: the page asks again every 4 s and at every tap, and says so if the answer stays no. Full screen: a tap on the dashboard, or the
button; on an iPhone the button tells how to add the icon. While the phone gets its place (`step:"place"`) the page shows what its camera sees.

## Messages

JSON, one object each, `k` is the kind. Three data channels, agreed in advance: `fast` (id 0, unordered, never resent),
`sure` (id 1, reliable) and `pics` (id 2, unordered, resent twice; "Pictures"). Unknown kinds are ignored.

| from | channel | message |
|---|---|---|
| phone | sure | `{k:"hi", page:6}` |
| phone | sure | `{k:"mic", state:"off"/"on"/"denied", processed:bool}` (`processed`: the browser kept its volume or noise filter on) |
| phone | fast | `{k:"levels", ms:5, db:[..]}` loudness above 800 Hz, one value per `ms`, oldest first |
| phone | sure | `{k:"cam", state:"off"/"loading"/"on"/"denied"/"failed", side:"off"/"front"/"rear", note}` (`note`: why it failed: the browser, which part (`camera`, `picture`, `tracking`) and the browser's own words; with `on`: what the camera gives, size and pictures a second, and what it could: most pixels, zoom, exposure time) |
| phone | fast | `{k:"eyes", age, v:[..], light, fps}` one per camera picture; `age` = ms since it was taken, `v` = "Eyes", `[]` = no face, `light` = brightness of the face 0..1 (not in every one) |
| phone | fast | `{k:"pong", id, at}` `at` = this page's clock (`performance.now()`), so the PC knows when a picture was taken |
| PC | fast | `{k:"ping", id, ms}` four a second; `ms` = the last time there and back, the page shows half of it |
| phone | sure | `{k:"page", page:"drive"/"race"/"tyres"}` the dashboard was tapped: this page is up now |
| PC | sure | `{k:"do", mic:bool, dash:bool, cam:"off"/"front"/"rear", page, step:"use"/"place"/"still", pics}` what the phone is for, the dashboard page to show, and whether the player is finding a place for it or it must not move. `pics`: send the pictures, at most this many a second, the PC finds the eyes; 0 or left out (an older program) = find them here. Another number later changes the speed, the camera stays on (page 8). Never sent (an older program) = microphone |
| PC | fast | `{k:"dash", ..}` the numbers in the head of `dash.js`, all or some; what is left out stays |
| PC | fast | `{k:"seen", nr, face:bool, aim:[x,y,w,h], most}` the pictures up to `nr` are dealt with; `aim` = the part worth sending from now on (shares of the whole picture), left out = all of it; `most` = longest side of that part (px, up to 1000), left out = 400 (page 7) |
| PC | sure | `{k:"say", title, text}` text to show |
| PC | sure | `{k:"bye"}` finished: microphone and camera off |

## Pictures

One message on `pics` = 28 bytes, then a JPEG. Big endian:

| bytes | what |
|---|---|
| 0, 1 | version (1), length of this header (28) |
| 2-3 | pictures a second the camera gives |
| 4-7 | number, counts up from 1 |
| 8-15 | when it was taken (float64, ms, the clock of `pong.at`) |
| 16-19 | width, height of the camera's whole picture (px) |
| 20-27 | the part this is: x, y, width, height in it (px) |

The PC says with every `seen` where the face is, so the part follows it, wherever it is in the picture. A face with fewer pixels than the
PC can use (the phone stands far away): three seconds after it was found the camera is asked, once, for a bigger picture of the same view;
if that makes the pictures come much slower, the usual size comes back (page 11). Not the camera's zoom: it cuts out the middle, wherever the face is.

The JPEG may be smaller than the part it shows: at most 400 px (around the face; more while the PC asks for it with `most`), 960 px (everything, while no face is known).
At most three pictures are on the way at once; the next one waits for a `seen` (or 0.3 s, if that got lost), and then it is the newest
picture the camera has. So a slow network gives fewer pictures, never older ones. Without a face: 15 a second.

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

With `pics` the PC works these out itself, the same way, and looks at the eyes once more with a network this page does not have.

Turning that into a place on a monitor needs a calibration; the PC does it.

## When the camera or the tracking fails

The page helps itself first. Camera: it is asked for 60 pictures a second, again after the start if it began slower (`quicken`); four tries, 0.8 s apart, asking for less each time (another tab or the code scanner may
still hold it). Tracking: beside the page on the graphics chip, then on the processor, then the same two on the page itself;
a way counts only when it has read a real picture, and one that stops working later is left for the next. Only then does it
say what failed.

Making the JPEGs (`pics`): beside the page's own work, then on the page itself.

A changed page: raise `PAGE` and every `?v=` (`index.html`, `eyes.js`, `eyes-worker.js`), or phones mix old and new files.

## Files

`index.html` the page and the link, `icon.png` for the Home Screen, `dash.js` the dashboard, `eyes.js` the camera, `pics-worker.js` its pictures into JPEGs, `eyes-worker.js` + `eyes-core.js` the
tracking beside the page's own work, `eyes/` = MediaPipe Tasks Vision 1.5.0 and its face model, unchanged, by Google, Apache 2.0
(`eyes/LICENSE`, `eyes/NOTICE`), loaded only when the phone has to find the eyes itself (about 20 MB, kept by the browser). `fonts/`: Barlow Condensed (OFL).
