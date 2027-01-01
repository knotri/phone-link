/* The camera, and where the eyes point. Two ways: the PC gets the pictures and finds the eyes (`pics`), or this page finds
 * them and only numbers come out (an older PC program, or one that cannot).
 *   const eyes = Eyes.make({ host: the element that holds the camera's picture, on: (v, age, light, fps) => .., send: (bytes) => .., state: ('loading' | 'on' | 'denied' | 'failed' | 'off', words, part) => .. });
 *   eyes.start('front' | 'rear', pics);  (`pics`: this many pictures a second to the PC, 0 = find them here)
 *   eyes.pace(pics);  (another number of pictures a second, the camera stays on)  eyes.seen(nr, face, aim);  eyes.stop();
 * `part`: what failed, 'camera' | 'picture' | 'tracking'. `age`: ms from the picture being taken to `on`. `v` as in README.md, [] = no face.
 */
window.Eyes = (() => {
  'use strict';
  const base = document.currentScript.src;
  const at = (f) => new URL(f, base).href;

  /** Ways to run the tracker, best first. A phone can load one of them well and still fail on the first picture. */
  const WAYS = [['worker', 'GPU'], ['worker', 'CPU'], ['page', 'GPU'], ['page', 'CPU']];
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const within = (ms, what, p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(what + ' took too long')), ms); })]).finally(() => clearTimeout(t)); };
  const words = (e) => (e && e.name && !['Error', 'TypeError'].includes(e.name) ? e.name + ': ' : '') + String((e && e.message) || e);

  /** One way to run it: { look(video, ms), close() }. */
  async function open([where, chip]) {
    if (where === 'page') {
      const see = await within(90000, 'loading', import(at('eyes-core.js?v=10')).then((m) => m.open(chip)));
      return { look: async (video, ms) => ({ at: ms, ...see(video, video.videoWidth, video.videoHeight, ms) }), close() {} };
    }
    const w = new Worker(at('eyes-worker.js?v=10'), { type: 'module' });
    let got = null;                                      // who waits for the worker's next word
    const ask = (m, move) => new Promise((ok, no) => { got = [ok, no]; w.postMessage(m, move || []); });
    const answer = (nr, x) => { if (got) { const g = got; got = null; g[nr](x); } };
    w.onmessage = ({ data }) => (data.error ? answer(1, new Error(data.error)) : answer(0, data));
    w.onerror = (e) => answer(1, new Error(e.message || 'the worker did not start'));
    try { await within(90000, 'loading', ask({ load: chip })); } catch (e) { w.terminate(); throw e; }
    return {
      look: async (video, ms) => { const frame = await createImageBitmap(video); return ask({ frame, w: frame.width, h: frame.height, at: ms }, [frame]); },
      close: () => w.terminate(),
    };
  }

  /** Pictures on the way to the PC and not answered yet. A slow network gets fewer pictures, never older ones. */
  const AWAY = 3;
  /** An answer this late (ms) was lost. */
  const LOST = 300;
  /** Longest side sent (px) and JPEG quality: the part around the face (the PC's network sees two thirds of it in 256 px: more
   *  would be wasted), and everything while no face is known. */
  const FACE = { most: 400, quality: 0.92 }, SHARPEST = 1000, ALL = { most: 960, quality: 0.8 };
  const HEAD = 30;

  /** One way to make JPEGs: { shoot(video, [x, y, w, h], outW, outH, quality) -> bytes, close() }. */
  function press(where) {
    if (where === 'page') {
      const canvas = document.createElement('canvas'), pen = canvas.getContext('2d', { alpha: false });
      return { async shoot(video, [x, y, w, h], ow, oh, quality) {
        if (canvas.width !== ow || canvas.height !== oh) { canvas.width = ow; canvas.height = oh; }
        pen.imageSmoothingQuality = 'high';
        pen.drawImage(video, x, y, w, h, 0, 0, ow, oh);
        const blob = await new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', quality));
        if (!blob) throw new Error('no JPEG came');
        return blob.arrayBuffer();
      }, close() {} };
    }
    const w = new Worker(at('pics-worker.js?v=10'));
    let got = null;
    const answer = (nr, x) => { if (got) { const g = got; got = null; g[nr](x); } };
    w.onmessage = ({ data }) => (data.error ? answer(1, new Error(data.error)) : answer(0, data.jpeg));
    w.onerror = (e) => answer(1, new Error(e.message || 'the worker did not start'));
    return { async shoot(video, [x, y, ww, hh], ow, oh, quality) {
      const frame = await createImageBitmap(video, x, y, ww, hh);
      return new Promise((ok, no) => { got = [ok, no]; w.postMessage({ frame, w: ow, h: oh, quality }, [frame]); });
    }, close: () => w.terminate() };
  }

  /** `aim` (shares x, y, w, h of the picture, or nothing) in whole pixels of a `w` x `h` picture. */
  function part(aim, w, h) {
    if (!aim || !(aim[2] > 0 && aim[3] > 0)) return [0, 0, w, h];
    const x = Math.min(w - 16, Math.max(0, Math.floor(aim[0] * w))), y = Math.min(h - 16, Math.max(0, Math.floor(aim[1] * h)));
    return [x, y, Math.min(w - x, Math.max(16, Math.ceil(aim[2] * w))), Math.min(h - y, Math.max(16, Math.ceil(aim[3] * h)))];
  }

  /** The message: README.md, "Pictures". */
  function pack(jpeg, nr, fps, taken, full, box, zoom) {
    const out = new Uint8Array(HEAD + jpeg.byteLength), d = new DataView(out.buffer);
    d.setUint8(0, 1); d.setUint8(1, HEAD); d.setUint16(2, fps); d.setUint32(4, nr); d.setFloat64(8, taken);
    [...full, ...box].forEach((v, i) => d.setUint16(16 + 2 * i, v));
    d.setUint16(28, Math.round(100 * zoom));
    out.set(new Uint8Array(jpeg), HEAD);
    return out;
  }

  /** The camera. The last program that used it (another tab, the code scanner) may need a second to let go of it, and some
   *  phones cannot start at the size or speed we like: try again, asking for less each time. */
  async function camera(side, still) {
    const facingMode = { ideal: side === 'rear' ? 'environment' : 'user' };
    const big = side === 'rear' ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
    const asks = [{ facingMode, frameRate: { ideal: 60 }, ...big }, { facingMode, ...big }, { facingMode, width: { ideal: 640 }, height: { ideal: 480 } }, { facingMode }];
    for (let i = 0; ; i++) {
      try { return await navigator.mediaDevices.getUserMedia({ video: asks[i] }); } catch (e) {
        console.warn('eyes: camera, try', i + 1, words(e));
        if (i === asks.length - 1 || !still() || ['NotAllowedError', 'NotFoundError', 'SecurityError'].includes(e.name)) throw e;
        await wait(800);
      }
    }
  }

  /** Many phones start at 30 pictures a second though they can do 60 at the same size. Never for a smaller picture. */
  async function quicken(track) {
    const s = track.getSettings ? track.getSettings() : {}, c = track.getCapabilities ? track.getCapabilities() : {};
    if (!(s.frameRate < 50 && c.frameRate && c.frameRate.max >= 50)) return;
    const size = { width: { ideal: s.width }, height: { ideal: s.height } };
    try {
      await track.applyConstraints({ ...size, frameRate: { min: 50, ideal: 60 } });
      const n = track.getSettings();
      if (n.width * n.height < 0.9 * s.width * s.height) await track.applyConstraints({ ...size, frameRate: { ideal: 30 } });
    } catch (e) { console.warn('eyes: no 60 a second,', words(e)); }
  }
  /** The camera's zoom: it cuts before it shrinks the picture, so more of its own pixels are on the face. Comes back with what it has now. */
  async function closer(track, want) {
    const can = zooms(track), s = track.getSettings ? track.getSettings() : {};
    if (!can) return 1;
    const one = unit(track.getCapabilities().zoom), now = () => (track.getSettings().zoom || one) / one;
    const zoom = Math.min(can[1], Math.max(can[0], want)), there = () => Math.abs(now() - zoom) < 0.05;
    const size = { width: { ideal: s.width }, height: { ideal: s.height }, frameRate: { ideal: s.frameRate } };
    // Safari wants all in one and forgets what is left out; Chrome does not take zoom together with the size.
    for (const ask of [{ ...size, zoom: { ideal: zoom * one } }, { advanced: [{ zoom: zoom * one }] }]) {
      if (there()) break;
      try { await track.applyConstraints(ask); } catch (e) { console.warn('eyes: zoom', zoom, words(e)); }
    }
    return now();
  }
  /** Phones count 1, 2, 3; some cameras 100, 200, 300. */
  const unit = (z) => (z.min >= 10 ? z.min : 1);
  /** Least and most, if this camera can zoom. */
  function zooms(track) {
    const z = track && track.getCapabilities && track.getCapabilities().zoom;
    return z && z.min > 0 && z.max > z.min ? [z.min / unit(z), z.max / unit(z)] : null;
  }
  /** What the camera says it does (size, pictures a second) and what it could: the most of both, closer (zoom), the time light falls on a picture (ms). */
  function facts(track) {
    const s = track.getSettings ? track.getSettings() : {}, c = track.getCapabilities ? track.getCapabilities() : {};
    const short = (v) => +v.toFixed(1), can = [];
    if (c.width && c.height) can.push(`${c.width.max}x${c.height.max}`);
    can.push(c.zoom ? `zoom ${short(c.zoom.min)} to ${short(c.zoom.max)}` : 'no zoom');
    // The browser counts it in tenths of a millisecond.
    can.push(c.exposureTime ? `light ${short(c.exposureTime.min / 10)} to ${short(c.exposureTime.max / 10)} ms` : 'light not ours to set');
    return `${s.width}x${s.height}, ${Math.round(s.frameRate)} a second, at most ${c.frameRate ? Math.round(c.frameRate.max) : '?'}; ${can.join(', ')}`;
  }

  function make({ host, on, send, state }) {
    let tool = null, sent = 0, seen = 0, sentAt = 0, aim = null, sharp = 0, known = false;
    let net = null, way = 0, stream = null, video = null, run = 0, rate = 30, want = 1, zoom = 1, turning = false;

    /** The tracker, tried on a real picture. Goes on from the last way that worked. */
    async function tracker(still) {
      const why = [];
      for (; way < WAYS.length; way++) {
        try {
          net = net || await open(WAYS[way]);
          if (!still()) return;
          await within(20000, 'the first picture', net.look(video, performance.now()));
          return;
        } catch (e) {
          if (!still()) return;
          console.warn('eyes:', WAYS[way].join(' '), words(e));
          why.push(WAYS[way].join(' ') + ': ' + words(e).slice(0, 80));
          drop();
        }
      }
      way = 0;
      throw new Error(why.join(' | '));
    }
    function drop() { if (net) net.close(); net = null; }

    /** Every new picture goes to the PC, unless too many are still on the way. */
    async function deliver(still, fail) {
      let way = 'worker', busy = false, bad = 0, n = 0, since = performance.now(), fps = 30, last = 0;
      sent = seen = 0; aim = null; sharp = 0; known = false;
      const shoot = async (taken) => {
        const full = [video.videoWidth, video.videoHeight], box = part(aim, ...full), by = zoom, { most, quality } = aim ? FACE : ALL;
        const k = Math.min(1, (aim && sharp || most) / Math.max(box[2], box[3]));
        const jpeg = await within(5000, 'a picture', tool.shoot(video, box, Math.round(box[2] * k), Math.round(box[3] * k), quality));
        return pack(jpeg, sent + 1, fps, taken, full, box, by);
      };
      const other = (e) => { if (!still()) throw e; console.warn('eyes:', way, words(e)); if (tool) tool.close(); tool = null; if (way === 'page') throw e; way = 'page'; tool = press(way); };
      try { tool = press(way); await shoot(performance.now()); } catch (e) {
        try { other(e); await shoot(performance.now()); } catch (e2) { fail('failed', 'picture', e2); return; }
      }
      if (!still()) return;
      const track = stream.getVideoTracks()[0];
      state('on', 'pictures, ' + way + ', ' + facts(track), undefined, zooms(track));
      const step = async (now, meta) => {
        if (!still()) return;
        next();
        const t = performance.now();
        if (++n && t - since > 1000) { fps = Math.round(n * 1000 / (t - since)); n = 0; since = t; }
        const waited = t - sentAt;
        if (now - last < 1000 / rate - 5) return;
        if (busy || (sent - seen >= AWAY && waited < LOST) || (!known && waited < 60)) return;
        busy = true;
        const taken = meta && meta.captureTime && meta.captureTime <= now && now - meta.captureTime < 500 ? meta.captureTime : now;
        try {
          const bytes = await shoot(taken);
          if (still() && send(bytes)) { sent++; sentAt = performance.now(); last = now; }
          bad = 0;
        } catch (e) {
          if (still() && ++bad > 20) { bad = 0; try { other(e); } catch { fail('failed', 'picture', e); return; } }
        }
        busy = false;
      };
      const next = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(step) : requestAnimationFrame((t) => step(t)));
      next();
    }

    /** The PC wants it closer or wider: one change after the other, the newest wish last. The face is then somewhere else. */
    async function turn() {
      if (turning || !stream) return;
      turning = true;
      for (let asked, mine; stream && (asked !== want || mine !== stream);) {
        asked = want; mine = stream;
        const got = await closer(mine.getVideoTracks()[0], asked);
        if (stream === mine && got !== zoom) { zoom = got; aim = null; }
      }
      turning = false;
    }

    async function start(side, pics, close) {
      stop(true);
      const me = ++run, still = () => me === run;
      const fail = (s, part, e) => { console.error(e); if (still()) { stop(true); state(s, words(e), part); } };
      state('loading', 'Starting the camera');
      let got;
      try { got = await camera(side, still); } catch (e) { fail(e.name === 'NotAllowedError' ? 'denied' : 'failed', 'camera', e); return; }
      if (!still()) { got.getTracks().forEach((t) => t.stop()); return; }
      stream = got;
      stream.getVideoTracks()[0].onended = () => { if (still()) stop(); };
      await quicken(stream.getVideoTracks()[0]);
      if (!still()) return;
      video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
      // Outside the page some phones stop decoding: keep it in, one pixel big. The page shows it when it wants to.
      video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none';
      (host || document.body).append(video);
      try {
        await within(10000, 'the first picture', video.play());
        for (let i = 0; still() && !(video.readyState >= 2 && video.videoWidth); i++) { if (i > 100) throw new Error('no picture came'); await wait(50); }
      } catch (e) {
        // A phone that saves power plays nothing before a tap: back to the button.
        if (e.name === 'NotAllowedError' && still()) stop(); else fail('failed', 'picture', e);
        return;
      }
      if (!still()) return;
      // Only for the PC: the finder here knows nothing of it and would think you are closer.
      zoom = 1;
      if (pics) { rate = pics; want = close || 1; await turn(); if (still()) deliver(still, fail); return; }
      state('loading', 'Loading the eye tracking, once');
      try { await tracker(still); } catch (e) { fail('failed', 'tracking', e); return; }
      if (!still()) return;
      state('on', WAYS[way].join(' '));
      let busy = false, bad = 0, n = 0, since = performance.now(), fps = 0;
      const step = async (now, meta) => {
        if (!still()) return;
        next();
        if (busy) return;                               // the newest picture only: never a queue
        busy = true;
        const taken = meta && meta.captureTime && meta.captureTime <= now && now - meta.captureTime < 500 ? meta.captureTime : now;
        try {
          const got = await net.look(video, now);
          if (!still()) return;
          bad = 0; n++;
          const t = performance.now();
          if (t - since > 1000) { fps = Math.round(n * 1000 / (t - since)); n = 0; since = t; }
          on(got.v, t - taken, got.light, fps);
        } catch (e) {
          if (!still()) return;
          console.warn('eyes:', words(e));
          if (++bad > 20) {                             // it worked before: the next way
            bad = 0; drop(); way++;
            state('loading', 'Starting the eye tracking again');
            try { await tracker(still); } catch (e2) { fail('failed', 'tracking', new Error(words(e) + ' | ' + words(e2))); return; }
            if (!still()) return;
            state('on', WAYS[way].join(' '));
          }
        }
        busy = false;
      };
      const next = () => (video.requestVideoFrameCallback ? video.requestVideoFrameCallback(step) : requestAnimationFrame((t) => step(t)));
      next();
    }

    function stop(quiet) {
      run++;
      if (stream) stream.getTracks().forEach((t) => t.stop());
      if (video) video.remove();
      if (tool) tool.close();
      stream = video = tool = null;
      if (!quiet) state('off', '');
    }
    /** The PC has dealt with the pictures up to `nr`; `to`: the part it wants from now on;
     *  `most`: its longest side (px), when the usual size is too small. */
    function answered(nr, face, to, most) { sharp = most > 0 ? Math.min(SHARPEST, Math.max(FACE.most, Math.round(most))) : 0; seen = Math.max(seen, Math.min(nr, sent)); known = face; aim = Array.isArray(to) && to.length === 4 ? to : null; }
    return { start, stop, pace(pics) { rate = pics; }, zoom(z) { if (z !== want) { want = z; turn(); } }, seen: answered, get running() { return !!stream; } };
  }
  return { make };
})();
