// Contour lines of a grid by marching squares, joined into long lines so they stroke smoothly.

export interface Contour {
  level: number;
  /** Lines of [column, row] points, in grid units. */
  lines: [number, number][][];
}

/** Which cell sides a contour crosses, by which corners are above it (1 SW, 2 SE, 4 NE, 8 NW). Sides: 0 south, 1 east, 2 north, 3 west. */
const CROSSINGS: [number, number][][] = [
  [], [[3, 0]], [[0, 1]], [[3, 1]], [[1, 2]], [[3, 0], [1, 2]], [[0, 2]], [[3, 2]],
  [[3, 2]], [[0, 2]], [[0, 1], [3, 2]], [[1, 2]], [[3, 1]], [[0, 1]], [[3, 0]], [],
];

export function contours(z: Float32Array, cols: number, rows: number, step: number): Contour[] {
  let low = Infinity;
  let high = -Infinity;
  for (const v of z) {
    if (v < low) low = v;
    if (v > high) high = v;
  }
  const out: Contour[] = [];
  for (let level = Math.ceil(low / step) * step; level <= high; level += step) {
    // Just off the round number, so no grid point sits exactly on the line.
    out.push({ level, lines: linesAt(z, cols, rows, level + 0.013 * step * 10) });
  }
  return out;
}

function linesAt(z: Float32Array, cols: number, rows: number, at: number): [number, number][][] {
  // Each grid edge has a number: twice its lower-left point, plus 1 if it runs north.
  const segments: [number, number][] = [];
  const touching = new Map<number, number[]>();
  const add = (a: number, b: number) => {
    for (const k of [a, b]) {
      const list = touching.get(k);
      if (list) list.push(segments.length);
      else touching.set(k, [segments.length]);
    }
    segments.push([a, b]);
  };
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < cols - 1; c++) {
      const i = r * cols + c;
      const which = (z[i] > at ? 1 : 0) | (z[i + 1] > at ? 2 : 0) | (z[i + cols + 1] > at ? 4 : 0) | (z[i + cols] > at ? 8 : 0);
      const sides = [i * 2, (i + 1) * 2 + 1, (i + cols) * 2, i * 2 + 1];
      for (const [a, b] of CROSSINGS[which]) add(sides[a], sides[b]);
    }
  }
  const point = (edge: number): [number, number] => {
    const i = edge >> 1;
    const c = i % cols;
    const r = Math.floor(i / cols);
    return edge & 1 ? [c, r + (at - z[i]) / (z[i + cols] - z[i])] : [c + (at - z[i]) / (z[i + 1] - z[i]), r];
  };
  const used = new Uint8Array(segments.length);
  const follow = (first: number, from: number) => {
    const line = [from];
    let s: number | undefined = first;
    let edge = from;
    while (s !== undefined) {
      used[s] = 1;
      edge = segments[s][0] === edge ? segments[s][1] : segments[s][0];
      line.push(edge);
      s = touching.get(edge)!.find((q) => !used[q]);
    }
    return line.map(point);
  };
  const lines: [number, number][][] = [];
  // Open lines from their ends first, then the closed loops.
  for (const [edge, list] of touching) if (list.length === 1 && !used[list[0]]) lines.push(follow(list[0], edge));
  for (let s = 0; s < segments.length; s++) if (!used[s]) lines.push(follow(s, segments[s][0]));
  return lines;
}
