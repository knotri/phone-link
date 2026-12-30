# Phone link

One static page that connects a phone's browser straight to a program on a PC in the same network, with a QR code and
no server in between. Today it sends one thing: how loud the microphone hears its surroundings.

**Privacy:** the page never records or sends sound, only loudness numbers (200 a second), and only to the PC whose code
was scanned. The part of the link behind `#` holds the PC's local address and a one-time secret; browsers don't send that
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
| phone | sure | `{k:"hi", page:1}` |
| phone | sure | `{k:"mic", state:"off"/"on"/"denied", processed:bool}` (`processed`: the browser kept its volume or noise filter on) |
| phone | fast | `{k:"levels", ms:5, db:[..]}` loudness above 800 Hz, one value per `ms`, oldest first |
| phone | fast | `{k:"pong", id}` |
| PC | fast | `{k:"ping", id}` |
| PC | sure | `{k:"say", title, text}` text to show |
| PC | sure | `{k:"bye"}` finished: microphone off |
