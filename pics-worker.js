/* Camera pictures into JPEGs, beside the page's own work: the dashboard's rev lights never wait for it. */
let canvas, pen;
onmessage = async ({ data: { frame, w, h, quality } }) => {
  try {
    if (!canvas) { canvas = new OffscreenCanvas(w, h); pen = canvas.getContext('2d', { alpha: false }); }
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    pen.imageSmoothingQuality = 'high';
    pen.drawImage(frame, 0, 0, w, h);
    frame.close();
    const jpeg = await (await canvas.convertToBlob({ type: 'image/jpeg', quality })).arrayBuffer();
    postMessage({ jpeg }, [jpeg]);
  } catch (e) { postMessage({ error: String(e && e.message || e) }); }
};
