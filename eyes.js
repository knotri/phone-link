/* The camera, and where the eyes point. The picture stays in this page: numbers come out.
 *   const eyes = Eyes.make({ on: (v, age, light, fps) => .., state: ('loading' | 'on' | 'denied' | 'failed' | 'off', words, part) => .. });
 *   eyes.start('front' | 'rear');  eyes.stop();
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
      const see = await within(90000, 'loading', import(at('eyes-core.js?v=4')).then((m) => m.open(chip)));
      return { look: async (video, ms) => ({ at: ms, ...see(video, video.videoWidth, video.videoHeight, ms) }), close() {} };
    }
    const w = new Worker(at('eyes-worker.js?v=4'), { type: 'module' });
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

  function make({ on, state }) {
    let net = null, way = 0, stream = null, video = null, run = 0;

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

    async function start(side) {
      stop(true);
      const me = ++run, still = () => me === run;
      const fail = (s, part, e) => { console.error(e); if (still()) { stop(true); state(s, words(e), part); } };
      state('loading', 'Starting the camera');
      let got;
      try { got = await camera(side, still); } catch (e) { fail(e.name === 'NotAllowedError' ? 'denied' : 'failed', 'camera', e); return; }
      if (!still()) { got.getTracks().forEach((t) => t.stop()); return; }
      stream = got;
      stream.getVideoTracks()[0].onended = () => { if (still()) stop(); };
      video = Object.assign(document.createElement('video'), { muted: true, playsInline: true, srcObject: stream });
      // Outside the page some phones stop decoding: keep it in, one pixel big.
      video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.append(video);
      try {
        await within(10000, 'the first picture', video.play());
        for (let i = 0; still() && !(video.readyState >= 2 && video.videoWidth); i++) { if (i > 100) throw new Error('no picture came'); await wait(50); }
      } catch (e) {
        // A phone that saves power plays nothing before a tap: back to the button.
        if (e.name === 'NotAllowedError' && still()) stop(); else fail('failed', 'picture', e);
        return;
      }
      if (!still()) return;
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
      stream = video = null;
      if (!quiet) state('off', '');
    }
    return { start, stop, get running() { return !!stream; } };
  }
  return { make };
})();
