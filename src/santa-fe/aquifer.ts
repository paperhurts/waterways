// The Upper Floridan aquifer's packed surfaces. What water does on them is shared/surface.ts.

/** Each cell is one byte of half-feet: 0–127.5 ft above sea level. */
export function decodeGrid(b64: string): Float32Array {
  const bin = atob(b64);
  const out = new Float32Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) / 2;
  return out;
}
