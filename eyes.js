/* The camera, and where the eyes point. The picture stays in this page: numbers come out.
 *   const eyes = Eyes.make({ on: (v, age, light, fps) => .., state: ('loading' | 'on' | 'denied' | 'failed' | 'off', words) => .. });
 *   eyes.start('front' | 'rear');  eyes.stop();
 * `age`: ms from the picture being taken to `on`. `v` as in README.md, [] = no face.
 */
window.Eyes = (() => {
  'use strict';
  const base = document.currentScript.src;
  const at = (f) => new URL(f, base).href;

  /** The tracker in a worker, or on this thread if the browser has no way to run it there. */
  function tracker() {
    const inWorker = () => new Promise((ok, no) => {
      const w = new Worker(at('eyes-worker.js'), { type: 'module' });
      let got = null;
      w.onmessage = ({ data }) => {
        if (data.ready) ok(async (video, ms) => {
          const frame = await createImageBitmap(video);
          return new Promise((yes, not) => { got = [yes, not]; w.postMessage({ frame, w: frame.width, h: frame.height, at: ms }, [frame]); });
        });
        else if (got) { const [yes, not] = got; got = null; if (data.error) not(new Error(data.error)); else yes(data); }
        else no(new Error(data.error));
      };
      w.onerror = (e) => { no(new Error(e.message || 'worker')); if (got) got[1](new Error('worker')); };
      w.postMessage({ load: true });
    });
    return inWorker().catch(async (e) => {
      console.warn('eyes: no worker,', e);
      const see = await (await import(at('eyes-core.js'))).open();
      return async (video, ms) => ({ at: ms, ...see(video, video.videoWidth, video.videoHeight, ms) });
    });
  }

  function make({ on, state }) {
    let look = null, stream = null, video = null, run = 0;

    async function start(side) {
      stop(true);
      const me = ++run;
      state('loading', 'Starting the camera');
      let got;
      try {
        const size = side === 'rear' ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
        got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: side === 'rear' ? 'environment' : 'user' }, frameRate: { ideal: 60 }, ...size } });
      } catch (e) { console.error(e); if (me === run) state(e.name === 'NotAllowedError' ? 'denied' : 'failed', e.message); return; }
      if (me !== run) { got.getTracks().forEach((t) => t.stop()); return; }
      stream = got;
      stream.getVideoTracks()[0].onended = () => { if (me === run) { stop(); } };
      video = Object.assign(document.createElement('video'), { srcObject: stream, muted: true, playsInline: true });
      // Outside the page some phones stop decoding: keep it in, one pixel big.
      video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none';
      document.body.append(video);
      try {
        await video.play();
        state('loading', 'Loading the eye tracking, once');
        look = look || await tracker();
      } catch (e) { console.error(e); if (me === run) { stop(true); state('failed', String(e.message || e)); } return; }
      if (me !== run) return;
      state('on', '');
      let busy = false, bad = 0, n = 0, since = performance.now(), fps = 0;
      const step = async (now, meta) => {
        if (me !== run) return;
        next();
        if (busy) return;                               // the newest picture only: never a queue
        busy = true;
        const taken = meta && meta.captureTime && meta.captureTime <= now && now - meta.captureTime < 500 ? meta.captureTime : now;
        try {
          const got = await look(video, now);
          if (me !== run) return;
          bad = 0; n++;
          const t = performance.now();
          if (t - since > 1000) { fps = Math.round(n * 1000 / (t - since)); n = 0; since = t; }
          on(got.v, t - taken, got.light, fps);
        } catch (e) { console.error(e); if (++bad > 20) { stop(true); state('failed', String(e.message || e)); } }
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
