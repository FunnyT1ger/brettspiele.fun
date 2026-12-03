/* Umrisse aus Bildern — gemeinsam für den Karten-Editor (Zauberstab) und das
 * 3D-Studio (Figur aus einem Bild ausschneiden). */

/* Douglas-Peucker: überzählige Ecken entfernen (Kurven, abgetastete Bildränder). */
export function simplify(ring, tolerance) {
  if (ring.length < 8) return ring;
  const keep = new Array(ring.length).fill(false);
  keep[0] = keep[ring.length - 1] = true;
  const stack = [[0, ring.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = 0, at = -1;
    const ax = ring[a][0], ay = ring[a][1], dx = ring[b][0] - ax, dy = ring[b][1] - ay, len = Math.hypot(dx, dy) || 1e-9;
    for (let k = a + 1; k < b; k++) {
      const dist = Math.abs((ring[k][0] - ax) * dy - (ring[k][1] - ay) * dx) / len;
      if (dist > worst) { worst = dist; at = k; }
    }
    if (worst > tolerance) { keep[at] = true; stack.push([a, at], [at, b]); }
  }
  const out = ring.filter((p, k) => keep[k]);
  return out.length >= 3 ? out : ring;
}

/* Rand einer gefüllten Fläche ablaufen (Moore-Nachbarschaft). Start ist der
   erste gefüllte Punkt in Leserichtung — links und über ihm ist also nichts. */
export function traceMask(mask, w, h) {
  const start = mask.indexOf(1);
  if (start < 0) return [];
  const sx = start % w, sy = (start / w) | 0;
  const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  const out = [[sx, sy]];
  let x = sx, y = sy, back = 4;
  for (let guard = w * h * 4; guard > 0; guard--) {
    let moved = false;
    for (let k = 1; k <= 8; k++) {
      const d = (back + k) % 8, nx = x + dirs[d][0], ny = y + dirs[d][1];
      if (!at(nx, ny)) continue;
      const pd = (back + k - 1) % 8, bx = x + dirs[pd][0], by = y + dirs[pd][1];
      x = nx; y = ny;
      back = dirs.findIndex((v) => v[0] === bx - x && v[1] === by - y);
      if (back < 0) back = (d + 4) % 8;
      moved = true;
      break;
    }
    if (!moved || (x === sx && y === sy)) break;
    out.push([x, y]);
  }
  return out;
}
