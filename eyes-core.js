/* One picture of a face in, a handful of numbers out: where the head is and points, and where the eyes point in it.
 * Runs in a worker (eyes-worker.js), or on the page itself where a browser cannot do that. The face tracking is Google's
 * MediaPipe (eyes/, Apache 2.0), unchanged. It wants to send statistics about its speed to Google once a minute; this
 * page promises that nothing leaves your network, so whatever does not come from our own address is refused here.
 */
const real = globalThis.fetch.bind(globalThis);
globalThis.fetch = (what, how) => {
  const url = new URL(typeof what === 'string' ? what : what.url || what.href, location.href);
  return url.origin === location.origin || url.protocol === 'blob:' ? real(what, how) : Promise.reject(new TypeError('not allowed: ' + url.host));
};

const here = new URL('eyes/', import.meta.url).href;
const DEG = 180 / Math.PI;
/** [corner left in the picture, corner right, upper lid, lower lid, iris]: the person's right eye is on the left. */
const EYES = [[33, 133, 159, 145, 468], [362, 263, 386, 374, 473]];
const r = (x, digits) => { const k = 10 ** digits; return Math.round(x * k) / k; };

export async function load(delegate) {
  const { FaceLandmarker, FilesetResolver } = await import(here + 'vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(here.replace(/\/$/, ''), true);
  if (typeof importScripts === 'undefined') {
    // On the page itself the library loads this file as an old-style script, which it is not ("ModuleFactory not set"):
    // hand it over loaded.
    globalThis.ModuleFactory = (await import(files.wasmLoaderPath)).default;
    delete files.wasmLoaderPath;
  }
  const net = await FaceLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: here + 'face_landmarker.task', delegate },
    runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true, outputFacialTransformationMatrixes: true,
  });
  let ms = 0;
  return {
    /** [] = no face. Else the numbers of README.md, "Eyes". */
    see(frame, w, h, at) {
      ms = Math.max(ms + 1, Math.round(at));          // must grow, or the library throws
      const got = net.detectForVideo(frame, ms);
      const p = got.faceLandmarks[0], m = got.facialTransformationMatrixes[0]?.data, b = got.faceBlendshapes[0]?.categories;
      if (!p || !m || !b) return { v: [] };
      const part = {}; for (const c of b) part[c.categoryName] = c.score;
      const eye = ([a, c, top, low, iris]) => {
        const x = (i) => p[i].x * w, y = (i) => p[i].y * h;
        const ux = x(c) - x(a), uy = y(c) - y(a), l = Math.hypot(ux, uy) || 1;
        const dx = x(iris) - (x(a) + x(c)) / 2, dy = y(iris) - (y(a) + y(c)) / 2;
        // Along the eye and across it, in eye widths: a tilted head changes nothing.
        return [r((dx * ux + dy * uy) / l / l, 4), r((dy * ux - dx * uy) / l / l, 4), r(Math.hypot(x(top) - x(low), y(top) - y(low)) / l, 4)];
      };
      const [er, el] = EYES.map(eye);
      // Columns of the matrix: the head's own right, up and forward (out of the face), then its place in cm.
      const yaw = Math.atan2(m[8], m[10]) * DEG, pitch = Math.atan2(m[9], Math.hypot(m[8], m[10])) * DEG, roll = Math.atan2(m[1], m[0]) * DEG;
      let lo = [1, 1], hi = [0, 0];
      for (const q of p) { lo = [Math.min(lo[0], q.x), Math.min(lo[1], q.y)]; hi = [Math.max(hi[0], q.x), Math.max(hi[1], q.y)]; }
      return {
        v: [
          r(yaw, 2), r(pitch, 2), r(roll, 2), r(m[12], 2), r(m[13], 2), r(m[14], 2),
          er[0], er[1], er[2], el[0], el[1], el[2],
          r(part.eyeLookInRight - part.eyeLookOutRight, 4), r(part.eyeLookUpRight - part.eyeLookDownRight, 4),
          r(part.eyeLookOutLeft - part.eyeLookInLeft, 4), r(part.eyeLookUpLeft - part.eyeLookDownLeft, 4),
          r(Math.max(part.eyeBlinkLeft, part.eyeBlinkRight), 3),
        ],
        box: [lo[0], lo[1], hi[0], hi[1]],
      };
    },
  };
}

let small = null;
/** Mean brightness 0..1 of the face, from a tiny copy of it. */
export function brightness(frame, w, h, box) {
  if (!small) small = (typeof OffscreenCanvas === 'undefined' ? Object.assign(document.createElement('canvas'), { width: 24, height: 24 }) : new OffscreenCanvas(24, 24)).getContext('2d', { willReadFrequently: true });
  const [a, b, c, d] = box;
  small.drawImage(frame, a * w, b * h, Math.max(1, (c - a) * w), Math.max(1, (d - b) * h), 0, 0, 24, 24);
  const px = small.getImageData(0, 0, 24, 24).data;
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += px[i] * 0.2126 + px[i + 1] * 0.7152 + px[i + 2] * 0.0722;
  return r(sum / 576 / 255, 3);
}

/** `chip`: 'GPU' or 'CPU'. */
export async function open(chip) {
  const net = await load(chip);
  let n = 0, light = null;
  return (frame, w, h, at) => {
    const { v, box } = net.see(frame, w, h, at);
    if (box && n++ % 15 === 0) light = brightness(frame, w, h, box);
    return { v, light };
  };
}
