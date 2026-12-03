/* Skelett-Kern des 3D-Studios — gibt einer Figur aus EINEM Netz Knochen.
 *
 * Zwei Schritte, beide ohne three.js (läuft im Studio wie in node):
 *   1. guessJoints: schätzt aus der Form, wo Hüfte, Knie, Hals … sitzen.
 *   2. bindWeights: hängt jede Ecke des Netzes an die Knochen in ihrer Nähe.
 *      "Nähe" wird DURCH den Körper gemessen, nicht durch die Luft — eine Hand,
 *      die neben dem Oberschenkel hängt, gehört deshalb trotzdem zum Arm.
 *
 * Achsen wie überall im Studio: y nach oben, die Figur schaut nach +z, ihr
 * linker Arm liegt damit bei +x. Alle Knochen stehen ungedreht im Raum (nur
 * verschoben): "um X drehen" heißt bei jedem Knochen nach vorn/hinten kippen. */

/* Name, Elternknochen. Die Reihenfolge ist die der Datei: Eltern vor Kindern. */
export const BIPED = [
  ["Huefte", null], ["Bauch", "Huefte"], ["Brust", "Bauch"], ["Hals", "Brust"], ["Kopf", "Hals"],
  ["Oberarm_L", "Brust"], ["Unterarm_L", "Oberarm_L"], ["Hand_L", "Unterarm_L"],
  ["Oberarm_R", "Brust"], ["Unterarm_R", "Oberarm_R"], ["Hand_R", "Unterarm_R"],
  ["Oberschenkel_L", "Huefte"], ["Unterschenkel_L", "Oberschenkel_L"], ["Fuss_L", "Unterschenkel_L"],
  ["Oberschenkel_R", "Huefte"], ["Unterschenkel_R", "Oberschenkel_R"], ["Fuss_R", "Unterschenkel_R"],
];

/* Anzeigename: "Oberarm_L" → "Oberarm links", "Huefte" → "Hüfte". */
export function boneLabel(name) {
  return String(name || "")
    .replace(/_L(?=$|_)/, " links").replace(/_R(?=$|_)/, " rechts")
    .replace(/_/g, " ").replace(/ue/g, "ü").replace(/Fuss/g, "Fuß");
}

/* ── Raster ──
   Die Figur wird in kleine Würfel zerlegt: erst die Oberfläche, dann wird von
   außen her "geflutet" — was das Wasser nicht erreicht, ist das Innere. */
export function voxelize(pos, index, res) {
  const n = pos.length / 3;
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) {
    const v = pos[i * 3 + k];
    if (v < min[k]) min[k] = v;
    if (v > max[k]) max[k] = v;
  }
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const h = Math.max(size[0], size[1], size[2], 1e-6) / (res || 110);
  const pad = 2;
  const org = [min[0] - pad * h, min[1] - pad * h, min[2] - pad * h];
  const nx = Math.ceil(size[0] / h) + 2 * pad + 1, ny = Math.ceil(size[1] / h) + 2 * pad + 1, nz = Math.ceil(size[2] / h) + 2 * pad + 1;
  const total = nx * ny * nz;
  const solid = new Uint8Array(total);            // 1 = Oberfläche, 2 = Inneres
  const cell = (x, y, z) => {
    const ix = Math.floor((x - org[0]) / h), iy = Math.floor((y - org[1]) / h), iz = Math.floor((z - org[2]) / h);
    if (ix < 0 || iy < 0 || iz < 0 || ix >= nx || iy >= ny || iz >= nz) return -1;
    return ix + nx * (iy + ny * iz);
  };
  const tris = index ? index.length / 3 : n / 3;
  for (let t = 0; t < tris; t++) {
    const a = (index ? index[t * 3] : t * 3) * 3, b = (index ? index[t * 3 + 1] : t * 3 + 1) * 3, c = (index ? index[t * 3 + 2] : t * 3 + 2) * 3;
    const ax = pos[a], ay = pos[a + 1], az = pos[a + 2];
    const ux = pos[b] - ax, uy = pos[b + 1] - ay, uz = pos[b + 2] - az;
    const vx = pos[c] - ax, vy = pos[c + 1] - ay, vz = pos[c + 2] - az;
    const longest = Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz), Math.hypot(ux - vx, uy - vy, uz - vz));
    const steps = Math.min(400, Math.max(1, Math.ceil(longest / (h * 0.45))));
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
      const s = i / steps, r = j / steps;
      const id = cell(ax + ux * s + vx * r, ay + uy * s + vy * r, az + uz * s + vz * r);
      if (id >= 0) solid[id] = 1;
    }
  }
  // Fluten von einer Ecke aus (die liegt wegen des Rands sicher draußen).
  const outside = new Uint8Array(total);
  const stack = new Int32Array(total);
  let top = 0;
  stack[top++] = 0; outside[0] = 1;
  const sxy = nx * ny;
  while (top) {
    const id = stack[--top];
    const ix = id % nx, iy = ((id - ix) / nx) % ny, iz = (id - ix - iy * nx) / sxy;
    const visit = (j) => { if (!outside[j] && !solid[j]) { outside[j] = 1; stack[top++] = j; } };
    if (ix > 0) visit(id - 1);
    if (ix < nx - 1) visit(id + 1);
    if (iy > 0) visit(id - nx);
    if (iy < ny - 1) visit(id + nx);
    if (iz > 0) visit(id - sxy);
    if (iz < nz - 1) visit(id + sxy);
  }
  let surface = 0, inner = 0;
  for (let i = 0; i < total; i++) {
    if (solid[i]) surface++;
    else if (!outside[i]) { solid[i] = 2; inner++; }
  }
  return { nx, ny, nz, h, org, min, max, size, solid, cell, surface, inner };
}

/* Mitte des Körpers entlang einer Achse durch den Punkt: der zusammenhängende
   Lauf fester Würfel, der dem Punkt am nächsten liegt. axis 0 = x, 2 = z.
   Liefert [von, bis] in Raummaßen oder null. */
export function solidRun(vox, p, axis) {
  const { nx, ny, nz, h, org, solid } = vox;
  const dims = [nx, ny, nz];
  const c = [0, 1, 2].map((k) => Math.floor((p[k] - org[k]) / h));
  for (let k = 0; k < 3; k++) if (k !== axis && (c[k] < 0 || c[k] >= dims[k])) return null;
  const at = (i) => { const q = c.slice(); q[axis] = i; return solid[q[0] + nx * (q[1] + ny * q[2])]; };
  let best = null, bestGap = Infinity;
  for (let i = 0; i < dims[axis]; i++) {
    if (!at(i)) continue;
    let j = i;
    while (j + 1 < dims[axis] && at(j + 1)) j++;
    const gap = c[axis] < i ? i - c[axis] : c[axis] > j ? c[axis] - j : 0;
    if (gap < bestGap) { bestGap = gap; best = [i, j]; }
    i = j;
  }
  return best ? [org[axis] + best[0] * h, org[axis] + (best[1] + 1) * h] : null;
}
/* Punkt in die Mitte des Körperteils rücken, in dem (oder vor/hinter dem) er
   liegt — erst in der Tiefe, auf Wunsch auch quer. */
export function centerIn(vox, p, alsoX) {
  const out = p.slice();
  const rz = solidRun(vox, out, 2);
  if (rz) out[2] = (rz[0] + rz[1]) / 2;
  if (alsoX) {
    const rx = solidRun(vox, out, 0);
    if (rx) out[0] = (rx[0] + rx[1]) / 2;
  }
  return out;
}

/* Zusammenhängende Flecken einer waagerechten Scheibe. */
function sliceBlobs(vox, iy) {
  const { nx, nz, ny, solid, h, org } = vox;
  const label = new Int32Array(nx * nz).fill(-1);
  const blobs = [];
  const queue = new Int32Array(nx * nz);
  const filled = (ix, iz) => solid[ix + nx * (iy + ny * iz)] !== 0;
  for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
    if (label[ix + nx * iz] >= 0 || !filled(ix, iz)) continue;
    const id = blobs.length;
    let head = 0, tail = 0, sx = 0, sz = 0, x0 = ix, x1 = ix, z0 = iz, z1 = iz;
    queue[tail++] = ix + nx * iz; label[ix + nx * iz] = id;
    while (head < tail) {
      const q = queue[head++], qx = q % nx, qz = (q - qx) / nx;
      sx += qx; sz += qz;
      if (qx < x0) x0 = qx; if (qx > x1) x1 = qx; if (qz < z0) z0 = qz; if (qz > z1) z1 = qz;
      const tryCell = (ax, az) => {
        if (ax < 0 || az < 0 || ax >= nx || az >= nz) return;
        const k = ax + nx * az;
        if (label[k] < 0 && filled(ax, az)) { label[k] = id; queue[tail++] = k; }
      };
      tryCell(qx - 1, qz); tryCell(qx + 1, qz); tryCell(qx, qz - 1); tryCell(qx, qz + 1);
    }
    blobs.push({ area: tail, x: org[0] + (sx / tail + 0.5) * h, z: org[2] + (sz / tail + 0.5) * h,
      x0: org[0] + x0 * h, x1: org[0] + (x1 + 1) * h, z0: org[2] + z0 * h, z1: org[2] + (z1 + 1) * h });
  }
  blobs.sort((a, b) => b.area - a.area);
  return blobs;
}

/* ── Gelenke schätzen ──
   Liefert { Name: [x, y, z] } für alle Knochen aus BIPED sowie "Kopf_Ende".
   Beine und Rumpf findet das zuverlässig; Arme stehen je nach Pose überall —
   sie werden nur plausibel angesetzt und sind zum Nachrücken gedacht. */
export function guessJoints(vox) {
  const { h, org, ny, min, max } = vox;
  const H = max[1] - min[1], y0 = min[1];
  const layer = (y) => Math.max(0, Math.min(ny - 1, Math.floor((y - org[1]) / h)));
  const yOf = (iy) => org[1] + (iy + 0.5) * h;

  // Beine: von unten her zwei getrennte, ähnlich große Flecken — bis sie im
  // Schritt zusammenwachsen.
  const legs = [];                       // je Scheibe: [linker Fleck, rechter Fleck] oder null
  let crotch = -1, seen = 0;
  const from = layer(y0 + 0.03 * H), to = layer(y0 + 0.55 * H);
  for (let iy = from; iy <= to; iy++) {
    const blobs = sliceBlobs(vox, iy);
    const sum = blobs.reduce((a, b) => a + b.area, 0);
    const two = blobs.length >= 2 && blobs[1].area >= 0.12 * sum && blobs[1].area >= 0.2 * blobs[0].area;
    if (two) {
      const pair = blobs[0].x > blobs[1].x ? [blobs[0], blobs[1]] : [blobs[1], blobs[0]];
      legs[iy] = pair;
      seen++;
      crotch = iy;
    } else if (seen >= 3 || yOf(iy) > y0 + 0.3 * H) break;
  }
  const J = {};
  const midX = (min[0] + max[0]) / 2;
  let hipY, robe = false;
  if (seen >= 3) {
    const topPair = legs[crotch], crotchY = yOf(crotch);
    hipY = crotchY + 0.045 * H;
    const legAt = (y, side) => {
      let iy = Math.min(crotch, Math.max(from, layer(y)));
      while (iy < crotch && !legs[iy]) iy++;
      return (legs[iy] || topPair)[side];
    };
    ["L", "R"].forEach((s, side) => {
      const head = topPair[side];
      const ankleY = y0 + Math.min(0.07 * H, (crotchY - y0) * 0.3), kneeY = (crotchY + 0.01 * H + ankleY) / 2;
      const knee = legAt(kneeY, side), ankle = legAt(ankleY, side);
      J["Oberschenkel_" + s] = [head.x, crotchY + 0.01 * H, head.z];
      J["Unterschenkel_" + s] = [knee.x, kneeY, knee.z];
      // Der Fleck in Knöchelhöhe reicht bis in die Fußspitze: das Gelenk sitzt hinten.
      J["Fuss_" + s] = [ankle.x, ankleY, Math.min(ankle.z, knee.z)];
    });
  } else {
    // Rock, Robe, Gespenst: keine getrennten Beine. Sie werden unter dem Stoff angenommen.
    robe = true;
    hipY = y0 + 0.36 * H;
    const blob = sliceBlobs(vox, layer(hipY))[0] || { x: midX, z: 0, x0: midX - 0.1 * H, x1: midX + 0.1 * H };
    ["L", "R"].forEach((s, side) => {
      const x = blob.x + (side ? -1 : 1) * (blob.x1 - blob.x0) * 0.22;
      J["Oberschenkel_" + s] = [x, hipY - 0.03 * H, blob.z];
      J["Unterschenkel_" + s] = [x, y0 + 0.19 * H, blob.z];
      J["Fuss_" + s] = [x, y0 + 0.05 * H, blob.z];
    });
  }
  const axisX = (J.Oberschenkel_L[0] + J.Oberschenkel_R[0]) / 2;
  const hip = centerIn(vox, [axisX, hipY, (J.Oberschenkel_L[2] + J.Oberschenkel_R[2]) / 2]);
  J.Huefte = hip;

  // Hals: die schmalste Stelle zwischen Rumpf und Kopf, quer durch die Körperachse gemessen.
  let neckY = y0 + 0.62 * H, narrow = Infinity, zc = hip[2];
  const widths = [];
  for (let iy = layer(hipY + 0.14 * H); iy <= layer(y0 + 0.86 * H); iy++) {
    const y = yOf(iy);
    const rz = solidRun(vox, [axisX, y, zc], 2);
    if (!rz) { widths.push([y, 0, zc]); continue; }
    zc = zc * 0.5 + (rz[0] + rz[1]) / 4;                 // die Achse folgt dem Körper träge nach vorn/hinten
    const rx = solidRun(vox, [axisX, y, zc], 0);
    widths.push([y, rx ? (rx[1] - rx[0]) * Math.max(h, rz[1] - rz[0]) : 0, (rz[0] + rz[1]) / 2]);
  }
  for (let i = 2; i < widths.length - 2; i++) {
    const w = (widths[i - 2][1] + widths[i - 1][1] + widths[i][1] + widths[i + 1][1] + widths[i + 2][1]) / 5;
    if (w > 0 && w < narrow) { narrow = w; neckY = widths[i][0]; zc = widths[i][2]; }
  }
  const spine = (y, z) => centerIn(vox, [axisX, y, z]);
  J.Hals = spine(neckY - 0.02 * H, zc);
  J.Kopf = spine(neckY + 0.015 * H, zc);
  J.Kopf_Ende = [J.Kopf[0], Math.min(max[1], J.Kopf[1] + 0.3 * H), J.Kopf[2]];
  const up = J.Hals[1] - hip[1];
  J.Bauch = spine(hip[1] + up * 0.3, hip[2]);
  J.Brust = spine(hip[1] + up * 0.62, (hip[2] + J.Hals[2]) / 2);

  // Arme: Schultern knapp unter dem Hals, die Arme hängen leicht abgespreizt.
  const shoulderY = J.Hals[1] - 0.025 * H;
  const rx = solidRun(vox, [axisX, shoulderY, J.Brust[2]], 0);
  const half = Math.min(0.13 * H, rx ? Math.max(axisX - rx[0], rx[1] - axisX) * 0.7 : 0.1 * H);
  ["L", "R"].forEach((s, side) => {
    const d = side ? -1 : 1;
    const sh = [axisX + d * half, shoulderY, J.Brust[2]];
    J["Oberarm_" + s] = sh;
    J["Unterarm_" + s] = [sh[0] + d * 0.045 * H, sh[1] - 0.115 * H, sh[2]];
    J["Hand_" + s] = [sh[0] + d * 0.065 * H, sh[1] - 0.22 * H, sh[2] + 0.02 * H];
  });
  J._robe = robe;
  return J;
}

/* Knochenliste aus Gelenken: [{ name, parent, head, tail? }] in BIPED-Reihenfolge. */
export function bipedBones(J) {
  const bones = BIPED.map(([name, parent]) => ({ name, parent, head: J[name].slice(0, 3) }));
  const by = (n) => bones.find((b) => b.name === n);
  by("Kopf").tail = (J.Kopf_Ende || [J.Kopf[0], J.Kopf[1] + 0.3, J.Kopf[2]]).slice(0, 3);
  ["L", "R"].forEach((s) => {
    const foot = by("Fuss_" + s), knee = by("Unterschenkel_" + s);
    const len = Math.hypot(foot.head[0] - knee.head[0], foot.head[1] - knee.head[1], foot.head[2] - knee.head[2]);
    foot.tail = J["Fuss_" + s + "_Ende"] || [foot.head[0], foot.head[1] * 0.4, foot.head[2] + len * 0.6];
    if (J["Hand_" + s + "_Ende"]) by("Hand_" + s).tail = J["Hand_" + s + "_Ende"];
  });
  return bones;
}

/* ── Haut an Knochen binden ──
   bones: [{ name, parent (Name oder null), head: [x,y,z], tail?: [x,y,z] }],
   Eltern vor Kindern. Liefert je Ecke vier Knochen und ihre Anteile. */
export function bindWeights(pos, vox, bones, opts) {
  opts = opts || {};
  const { nx, ny, nz, h, org, solid, cell } = vox;
  const n = pos.length / 3, B = bones.length;
  const sxy = nx * ny, total = nx * ny * nz;
  const indexOf = new Map(bones.map((b, i) => [b.name, i]));
  // Strecken je Knochen: zu jedem Kind; ohne Kind bis zum Ende (oder ein Stück geradeaus weiter).
  const segs = bones.map(() => []);
  bones.forEach((b, i) => {
    const kids = bones.filter((c) => c.parent === b.name);
    kids.forEach((c) => segs[i].push([b.head, c.head]));
    if (b.tail) segs[i].push([b.head, b.tail]);
    else if (!kids.length) {
      const p = indexOf.has(b.parent) ? bones[indexOf.get(b.parent)].head : [b.head[0], b.head[1] - h, b.head[2]];
      segs[i].push([b.head, [0, 1, 2].map((k) => b.head[k] + (b.head[k] - p[k]) * 0.5)]);
    }
  });

  const vcell = new Int32Array(n);
  for (let i = 0; i < n; i++) vcell[i] = cell(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
  const D = new Float32Array(n * B).fill(Infinity);     // Weg durch den Körper, Ecke × Knochen
  const dist = new Float32Array(total);
  // Haufen (kleinster Weg zuerst)
  let heapD = new Float32Array(1 << 16), heapC = new Int32Array(1 << 16), size = 0;
  const push = (d, c) => {
    if (size === heapD.length) { const d2 = new Float32Array(size * 2), c2 = new Int32Array(size * 2); d2.set(heapD); c2.set(heapC); heapD = d2; heapC = c2; }
    let i = size++;
    while (i > 0) { const p = (i - 1) >> 1; if (heapD[p] <= d) break; heapD[i] = heapD[p]; heapC[i] = heapC[p]; i = p; }
    heapD[i] = d; heapC[i] = c;
  };
  const pop = () => {
    const d = heapD[--size], c = heapC[size];
    let i = 0;
    for (;;) {
      let k = 2 * i + 1;
      if (k >= size) break;
      if (k + 1 < size && heapD[k + 1] < heapD[k]) k++;
      if (heapD[k] >= d) break;
      heapD[i] = heapD[k]; heapC[i] = heapC[k]; i = k;
    }
    heapD[i] = d; heapC[i] = c;
  };
  const steps = [];
  for (let dz = -1; dz <= 1; dz++) for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    if (dx || dy || dz) steps.push([dx, dy, dz, Math.hypot(dx, dy, dz) * h]);
  }
  // Nur Verbesserungen ab EPS neu einreihen. Bei hohlen/dünnen Netzen (eine
  // Schale statt gefülltem Volumen) gibt es sonst unzählige fast gleich lange
  // Wege um die Schale, die jede Zelle millionenfach neu relaxieren — der
  // Aufwand explodiert (eine Figur: >88 s statt 0,3 s). EPS = 2 % einer
  // Voxelkante ändert die Gewichte praktisch nicht (<0,01 % der Ecken).
  const EPS = h * 0.02;
  const seed = (p) => {
    const ix = Math.floor((p[0] - org[0]) / h), iy = Math.floor((p[1] - org[1]) / h), iz = Math.floor((p[2] - org[2]) / h);
    // Liegt der Knochen in der Luft, zählt der nächste feste Würfel in der Umgebung.
    for (let r = 0; r <= 10; r++) {
      let best = -1, bd = Infinity;
      for (let dz = -r; dz <= r; dz++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dz)) !== r) continue;
        const x = ix + dx, y = iy + dy, z = iz + dz;
        if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
        const id = x + nx * (y + ny * z);
        if (!solid[id]) continue;
        const d = Math.hypot(dx, dy, dz) * h;
        if (d < bd) { bd = d; best = id; }
      }
      if (best >= 0) { if (bd < dist[best]) { dist[best] = bd; push(bd, best); } return; }
    }
  };
  for (let b = 0; b < B; b++) {
    dist.fill(Infinity);
    size = 0;
    segs[b].forEach(([p, q]) => {
      const len = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
      const count = Math.max(1, Math.ceil(len / (h * 0.5)));
      for (let i = 0; i <= count; i++) { const t = i / count; seed([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t]); }
    });
    while (size) {
      const d = heapD[0], id = heapC[0];
      pop();
      if (d > dist[id]) continue;
      const ix = id % nx, iy = ((id - ix) / nx) % ny, iz = (id - ix - iy * nx) / sxy;
      for (let s = 0; s < 26; s++) {
        const st = steps[s], x = ix + st[0], y = iy + st[1], z = iz + st[2];
        if (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz) continue;
        const j = x + nx * (y + ny * z);
        if (!solid[j]) continue;
        const nd = d + st[3];
        if (nd < dist[j] - EPS) { dist[j] = nd; push(nd, j); }
      }
    }
    for (let i = 0; i < n; i++) if (vcell[i] >= 0) D[i * B + b] = dist[vcell[i]];
  }
  // Lose Stücke (ein schwebendes Auge, ein Ohrring): dort zählt der gerade Abstand.
  const segDist = (px, py, pz, p, q) => {
    const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
    const l2 = ux * ux + uy * uy + uz * uz;
    let t = l2 ? ((px - p[0]) * ux + (py - p[1]) * uy + (pz - p[2]) * uz) / l2 : 0;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - p[0] - ux * t, py - p[1] - uy * t, pz - p[2] - uz * t);
  };
  let loose = 0;
  for (let i = 0; i < n; i++) {
    let any = false;
    for (let b = 0; b < B; b++) if (D[i * B + b] < Infinity) { any = true; break; }
    if (any) continue;
    loose++;
    for (let b = 0; b < B; b++) {
      let d = Infinity;
      segs[b].forEach(([p, q]) => { d = Math.min(d, segDist(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2], p, q)); });
      D[i * B + b] = d;
    }
  }

  // Anteile: der nächste Knochen bestimmt, entferntere fallen rasch ab.
  const alpha = opts.falloff === undefined ? 0.5 : opts.falloff;
  let W = new Float32Array(n * B);
  for (let i = 0; i < n; i++) {
    let dmin = Infinity;
    for (let b = 0; b < B; b++) if (D[i * B + b] < dmin) dmin = D[i * B + b];
    dmin += h;
    for (let b = 0; b < B; b++) {
      const r = (D[i * B + b] + h) / dmin;
      const f = (1 - alpha) * r + alpha * r * r;
      W[i * B + b] = r < Infinity ? 1 / (f * f * f * f) : 0;
    }
  }
  // Glätten über die Nachbarn im Netz. Ecken an derselben Stelle (Nähte der
  // Bemalung) zählen als eine — sonst risse die Haut dort beim Bewegen auf.
  if (opts.index) {
    const index = opts.index;
    const weld = new Int32Array(n), first = new Map();
    for (let i = 0; i < n; i++) {
      const key = Math.round(pos[i * 3] / h * 64) + "," + Math.round(pos[i * 3 + 1] / h * 64) + "," + Math.round(pos[i * 3 + 2] / h * 64);
      const f = first.get(key);
      if (f === undefined) { first.set(key, i); weld[i] = i; } else weld[i] = f;
    }
    const rounds = opts.smooth === undefined ? 3 : opts.smooth;
    for (let round = 0; round < rounds; round++) {
      const S = new Float32Array(n * B), count = new Float32Array(n);
      for (let i = 0; i < n; i++) if (weld[i] !== i) for (let b = 0; b < B; b++) W[weld[i] * B + b] = Math.max(W[weld[i] * B + b], W[i * B + b]);
      for (let t = 0; t < index.length; t += 3) {
        for (let e = 0; e < 3; e++) {
          const a = weld[index[t + e]], c = weld[index[t + (e + 1) % 3]];
          if (a === c) continue;
          for (let b = 0; b < B; b++) { S[a * B + b] += W[c * B + b]; S[c * B + b] += W[a * B + b]; }
          count[a]++; count[c]++;
        }
      }
      for (let i = 0; i < n; i++) {
        if (weld[i] !== i || !count[i]) continue;
        for (let b = 0; b < B; b++) W[i * B + b] = 0.5 * W[i * B + b] + 0.5 * S[i * B + b] / count[i];
      }
      for (let i = 0; i < n; i++) if (weld[i] !== i) for (let b = 0; b < B; b++) W[i * B + b] = W[weld[i] * B + b];
    }
  }
  // Die vier stärksten Knochen je Ecke, Summe 1.
  const joints = new Uint8Array(n * 4), weights = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const pick = [0, 0, 0, 0], val = [0, 0, 0, 0];
    for (let k = 0; k < 4; k++) {
      let best = -1, bv = 0;
      for (let b = 0; b < B; b++) {
        const w = W[i * B + b];
        if (w > bv && !(k > 0 && pick.slice(0, k).includes(b))) { bv = w; best = b; }
      }
      if (best < 0) break;
      pick[k] = best; val[k] = bv;
    }
    let sum = val[0] + val[1] + val[2] + val[3];
    if (!(sum > 0)) { val[0] = 1; sum = 1; pick[0] = 0; }
    for (let k = 0; k < 4; k++) {
      const w = val[k] / sum;
      weights[i * 4 + k] = w < 0.02 ? 0 : w;             // Krümel weglassen
    }
    sum = weights[i * 4] + weights[i * 4 + 1] + weights[i * 4 + 2] + weights[i * 4 + 3];
    for (let k = 0; k < 4; k++) { weights[i * 4 + k] /= sum; joints[i * 4 + k] = weights[i * 4 + k] > 0 ? pick[k] : 0; }
  }
  return { joints, weights, loose };
}
