/* The face tracking on its own thread, so the dashboard's rev lights never wait for it. */
import { open } from './eyes-core.js?v=10';

let see;
onmessage = async ({ data }) => {
  try {
    if (data.load) { see = await open(data.load); postMessage({ ready: true }); return; }
    const out = see(data.frame, data.w, data.h, data.at);
    data.frame.close();
    postMessage({ at: data.at, ...out });
  } catch (e) { postMessage({ error: String(e && e.message || e) }); }
};
