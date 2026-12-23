// Phone photos are often 3-8 MB each; hosts cap one upload at about 4.5 MB.
// Photos are resized so text stays readable; other files are sent as they are.
window.UPLOAD_LIMIT = 4.2 * 1024 * 1024; // characters of the request body
window.readUpload = async function readUpload(file) {
  const original = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(new Error('That file could not be read. Please choose it again.'));
    r.readAsDataURL(file);
  });
  if (!/^image\//.test(file.type) || original.length < 900 * 1024) return original;
  try {
    const img = new Image();
    img.src = original;
    await img.decode();
    for (const [side, quality] of [[2200, 0.85], [1800, 0.8], [1500, 0.7]]) {
      const scale = Math.min(1, side / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * scale);
      c.height = Math.round(img.naturalHeight * scale);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const out = c.toDataURL('image/jpeg', quality);
      if (out.length < 1.3 * 1024 * 1024) return out;
    }
  } catch { /* a format this browser cannot draw: send the original */ }
  return original;
};
