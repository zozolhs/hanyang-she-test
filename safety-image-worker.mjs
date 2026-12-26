// 안전자료실 이미지 압축 (module worker, so the page never freezes while encoding).
// Picture -> scaled to a screen/print-readable size -> AVIF at the lowest quality whose text and
// edges still match the picture. The encoder is vendor/avif-enc (libavif + libaom, WebAssembly);
// if it cannot run, the browser's own WebP or JPEG encoder is searched the same way.
// Nothing is sent anywhere from here. EXIF (GPS position, device) is dropped by re-encoding.
import avifEncoder from "./vendor/avif-enc-2.1.1.js";

const LONG_SIDE = 1920, SHORT_SIDE = 1080, MAX_PIXELS = 12_000_000, SOURCE_PIXELS = 60_000_000;
const THUMB_SIDE = 360;
// Lowest acceptable likeness (structural similarity, 1 = identical). "worst" is the level 95% of the
// high-contrast blocks (letters, lines, signs) must reach. Calibrated by eye on small Korean text;
// 0.90/0.86 is the smallest still-readable setting, and the person chose one step clearer (2026-12-26).
export const LIMIT = {mean: 0.96, worst: 0.95};

/** Longest side 1920, but the short side of long scroll-type sheets stays at 1080 so text survives. */
export function targetSize(w, h) {
  let scale = Math.min(1, Math.max(LONG_SIDE / Math.max(w, h), SHORT_SIDE / Math.min(w, h)));
  scale = Math.min(scale, Math.sqrt(MAX_PIXELS / (w * h)));
  return [Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale))];
}
function luma(rgba) {
  const out = new Uint8Array(rgba.length / 4);
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (77 * rgba[i] + 150 * rgba[i + 1] + 29 * rgba[i + 2]) >> 8;
  return out;
}
/** SSIM over 8x8 blocks: {mean, worst}. worst = 5th percentile of blocks that carry strong edges. */
export function likeness(a, b, w, h) {
  let sum = 0, n = 0; const strong = [];
  for (let y = 0; y + 8 <= h; y += 8) for (let x = 0; x + 8 <= w; x += 8) {
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
    for (let v = 0; v < 8; v++) for (let u = 0, i = (y + v) * w + x; u < 8; u++, i++) {
      const p = a[i], q = b[i]; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q;
    }
    const ma = sa / 64, mb = sb / 64, va = saa / 64 - ma * ma, vb = sbb / 64 - mb * mb, cov = sab / 64 - ma * mb;
    const s = (2 * ma * mb + 6.5) * (2 * cov + 58.5) / ((ma * ma + mb * mb + 6.5) * (va + vb + 58.5));
    sum += s; n++; if (va > 900) strong.push(s);
  }
  if (!n) return {mean: 1, worst: 1};
  strong.sort((p, q) => p - q);
  return {mean: sum / n, worst: strong.length ? strong[Math.floor(strong.length * 0.05)] : 1};
}
const good = s => s.mean >= LIMIT.mean && s.worst >= LIMIT.worst;

function draw(source, w, h) {
  // Halve step by step first: one big reduction would skip pixels and break thin letters.
  let cur = source, cw = source.width, ch = source.height;
  while (cw > w * 2 && ch > h * 2) {
    cw = Math.ceil(cw / 2); ch = Math.ceil(ch / 2);
    const c = new OffscreenCanvas(cw, ch), x = c.getContext("2d");
    x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, cw, ch); cur = c;
  }
  const c = new OffscreenCanvas(w, h), x = c.getContext("2d", {willReadFrequently: true});
  x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); // transparent PNG: white paper, not black
  x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, w, h);
  return c;
}
async function lumaOf(blob, w, h) {
  const bmp = await createImageBitmap(blob);
  try {
    if (bmp.width !== w || bmp.height !== h) throw Error("size");
    const c = new OffscreenCanvas(w, h), x = c.getContext("2d", {willReadFrequently: true});
    x.drawImage(bmp, 0, 0); return luma(x.getImageData(0, 0, w, h).data);
  } finally { bmp.close(); }
}
/** Lowest quality in [lo, hi] that still passes; hi is used when none does. */
async function search(encode, lo, hi, ref, w, h, step) {
  let best = null, tries = 0;
  while (lo <= hi) {
    const q = best === null && tries === 0 ? Math.round(lo + (hi - lo) / 3) : (lo + hi) >> 1;
    step(++tries);
    const blob = await encode(q), s = likeness(ref, await lumaOf(blob, w, h), w, h);
    if (good(s)) { best = {q, blob, s}; hi = q - 1; } else lo = q + 1;
  }
  return best;
}
let encoder = null;
const avifModule = () => encoder ||= avifEncoder({noInitialRun: true, locateFile: () => new URL("./vendor/avif-enc-2.1.1.wasm", import.meta.url).href});
const AVIF = {qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, subsample: 1, chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless: false};
async function avifBlob(pixels, w, h, quality, speed) {
  const m = await avifModule(), out = m.encode(new Uint8Array(pixels.buffer), w, h, {...AVIF, quality, speed});
  if (!out) throw Error("encode");
  return new Blob([out], {type: "image/avif"});
}

export async function compress(file, step = () => {}) {
  let src;
  try { src = await createImageBitmap(file); } catch { throw Error("이미지를 읽을 수 없습니다. PNG, JPG, WebP 파일로 등록하세요."); }
  try {
    if (src.width * src.height > SOURCE_PIXELS) throw Error("이미지 해상도가 너무 큽니다. 6천만 픽셀 이하로 등록하세요.");
    const [w, h] = targetSize(src.width, src.height);
    const canvas = draw(src, w, h), pixels = canvas.getContext("2d").getImageData(0, 0, w, h).data, ref = luma(pixels);
    let blob = null, quality = null;
    try {
      // Fast encodes find the limit; then up to three slower, tighter encodes go just below it.
      const hit = await search(q => avifBlob(pixels, w, h, q, 8), 8, 71, ref, w, h, step);
      quality = hit ? hit.q : 75; blob = hit ? hit.blob : await avifBlob(pixels, w, h, 75, 8);
      for (let q = quality, n = 0; n < 3 && q >= 6; q -= 2, n++) {
        step(0);
        const fine = await avifBlob(pixels, w, h, q, 6);
        if (hit && !good(likeness(ref, await lumaOf(fine, w, h), w, h))) break;
        if (fine.size < blob.size) { blob = fine; quality = q; }
        if (!hit) break;
      }
    } catch (e) {
      console.warn("AVIF unavailable, using the browser encoder", e?.message);
      for (const type of ["image/webp", "image/jpeg"]) {
        const encode = q => canvas.convertToBlob({type, quality: q / 100});
        if ((await encode(50)).type !== type) continue;
        const hit = await search(encode, 10, 90, ref, w, h, step);
        blob = hit ? hit.blob : await encode(90); quality = hit ? hit.q : 90; break;
      }
    }
    if (!blob) throw Error("이 브라우저에서는 이미지를 압축할 수 없습니다.");
    // Already smaller than anything we can make: keep the picture as it is.
    const kept = file.size <= blob.size && /^image\/(png|jpeg|webp|avif)$/.test(file.type);
    const k = Math.min(1, THUMB_SIDE / Math.max(w, h)), thumb = draw(canvas, Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k)));
    let small = await thumb.convertToBlob({type: "image/webp", quality: 0.5});
    if (small.type !== "image/webp") small = await thumb.convertToBlob({type: "image/jpeg", quality: 0.5});
    return {blob: kept ? file : blob, thumb: small, width: kept ? src.width : w, height: kept ? src.height : h, sourceWidth: src.width, sourceHeight: src.height, quality, kept};
  } finally { src.close(); }
}
self.onmessage = async e => {
  const {id, file} = e.data;
  try { self.postMessage({id, result: await compress(file, n => self.postMessage({id, step: n}))}); }
  catch (error) { self.postMessage({id, error: error?.message || "압축 실패"}); }
};
