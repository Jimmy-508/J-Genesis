import * as THREE from 'three';

/**
 * Interior toon lines — geometry-derived crease metric.
 *
 * The renderer has no post-processing composer (plain direct rendering), so
 * interior lines are NOT produced by a screen-space edge pass. Instead each
 * vertex carries an `aCrease` value in [0, 1] derived purely from the mesh's
 * own geometry: the maximum dihedral angle over the edges incident to the
 * vertex (normalised by `DIHEDRAL_FULL_DEG`). The inverted-hull outline
 * material reads the attribute and adds a thresholded expansion term, so
 * sharp interior folds (garment rims, nose/lip folds, pec edges, muscle
 * grooves) grow an ink line from the SAME hull pass and the SAME thickness
 * uniform as the silhouette outline — one visual language, zero extra passes.
 *
 * Boundary edges (open strips such as hair ribbons) optionally count as full
 * creases; for closed solids they do not occur.
 */
export const DIHEDRAL_FULL_DEG = 110;

interface WeldedMesh {
  positions: Float32Array;
  /** per original vertex -> welded vertex index */
  remap: Uint32Array;
  indices: Uint32Array;
}

function weldGeometry(geometry: THREE.BufferGeometry): WeldedMesh | null {
  const pos = geometry.getAttribute('position');
  if (!pos) return null;
  const count = pos.count;
  const srcIndex = geometry.getIndex();
  const keyToIdx = new Map<string, number>();
  const remap = new Uint32Array(count);
  const welded: number[] = [];
  for (let i = 0; i < count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    // 0.1mm weld tolerance — merges duplicated seam vertices without
    // collapsing distinct nearby detail.
    const key = `${Math.round(x * 10000)},${Math.round(y * 10000)},${Math.round(z * 10000)}`;
    let idx = keyToIdx.get(key);
    if (idx === undefined) {
      idx = welded.length / 3;
      keyToIdx.set(key, idx);
      welded.push(x, y, z);
    }
    remap[i] = idx;
  }
  const triCount = srcIndex ? srcIndex.count / 3 : count / 3;
  const indices = new Uint32Array(triCount * 3);
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = srcIndex ? srcIndex.getX(t * 3 + k) : t * 3 + k;
      indices[t * 3 + k] = remap[vi];
    }
  }
  return { positions: new Float32Array(welded), remap, indices };
}

/**
 * Computes the per-vertex crease metric for a geometry's CURRENT positions.
 * Returns a Float32Array aligned with the geometry's position attribute.
 * `boundaryBoost`: open boundary edges count as full creases (1.0).
 */
export function computeCreaseValues(
  geometry: THREE.BufferGeometry,
  opts: { boundaryBoost?: boolean } = {}
): Float32Array | null {
  const welded = weldGeometry(geometry);
  const pos = geometry.getAttribute('position');
  if (!welded || !pos) return null;
  const { positions, remap, indices } = welded;
  const wCount = positions.length / 3;
  const triCount = indices.length / 3;

  // Face normals (welded space)
  const faceNormals = new Float32Array(triCount * 3);
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  for (let t = 0; t < triCount; t++) {
    a.fromArray(positions, indices[t * 3] * 3);
    b.fromArray(positions, indices[t * 3 + 1] * 3);
    c.fromArray(positions, indices[t * 3 + 2] * 3);
    ab.subVectors(b, a);
    ac.subVectors(c, a);
    ab.cross(ac);
    const len = ab.length();
    if (len > 1e-12) ab.multiplyScalar(1 / len);
    else ab.set(0, 0, 0);
    faceNormals[t * 3] = ab.x;
    faceNormals[t * 3 + 1] = ab.y;
    faceNormals[t * 3 + 2] = ab.z;
  }

  // Edge -> adjacent faces
  const edgeFaces = new Map<string, number[]>();
  const addEdge = (v0: number, v1: number, face: number) => {
    const key = v0 < v1 ? `${v0}_${v1}` : `${v1}_${v0}`;
    let arr = edgeFaces.get(key);
    if (!arr) {
      arr = [];
      edgeFaces.set(key, arr);
    }
    arr.push(face);
  };
  for (let t = 0; t < triCount; t++) {
    addEdge(indices[t * 3], indices[t * 3 + 1], t);
    addEdge(indices[t * 3 + 1], indices[t * 3 + 2], t);
    addEdge(indices[t * 3 + 2], indices[t * 3], t);
  }

  // Per-edge dihedral -> per-vertex max (hard folds: rims, seams, lip line)
  const dihedralVal = new Float32Array(wCount);
  const weldedCrease = new Float32Array(wCount);
  const adjacency = new Map<number, Set<number>>();
  const link = (a2: number, b2: number) => {
    let s = adjacency.get(a2);
    if (!s) { s = new Set(); adjacency.set(a2, s); }
    s.add(b2);
  };
  const n1 = new THREE.Vector3();
  const n2 = new THREE.Vector3();
  for (const [key, faces] of edgeFaces.entries()) {
    const [s0, s1] = key.split('_');
    const v0 = Number(s0);
    const v1 = Number(s1);
    link(v0, v1);
    link(v1, v0);
    let deg = 0;
    if (faces.length >= 2) {
      n1.fromArray(faceNormals, faces[0] * 3);
      n2.fromArray(faceNormals, faces[1] * 3);
      const d = Math.max(-1, Math.min(1, n1.dot(n2)));
      deg = THREE.MathUtils.radToDeg(Math.acos(d));
    } else if (opts.boundaryBoost) {
      deg = DIHEDRAL_FULL_DEG;
    }
    if (deg <= 0) continue;
    const val = Math.min(1, deg / DIHEDRAL_FULL_DEG);
    if (val > dihedralVal[v0]) dihedralVal[v0] = val;
    if (val > dihedralVal[v1]) dihedralVal[v1] = val;
    if (val > weldedCrease[v0]) weldedCrease[v0] = val;
    if (val > weldedCrease[v1]) weldedCrease[v1] = val;
  }

  // Bend metric (soft grooves: abs/pec/muscle separations on coarse
  // tessellation, where the per-edge dihedral is only a few degrees):
  // angle between the vertex normal and the mean normal of its 1-ring
  // neighbours. Peaks at groove shoulders / fold lines, ~0 on smooth skin.
  const vertNormals = new Float32Array(wCount * 3);
  for (let t = 0; t < triCount; t++) {
    for (let k = 0; k < 3; k++) {
      const vi = indices[t * 3 + k];
      vertNormals[vi * 3] += faceNormals[t * 3];
      vertNormals[vi * 3 + 1] += faceNormals[t * 3 + 1];
      vertNormals[vi * 3 + 2] += faceNormals[t * 3 + 2];
    }
  }
  for (let i = 0; i < wCount; i++) {
    const l = Math.hypot(vertNormals[i * 3], vertNormals[i * 3 + 1], vertNormals[i * 3 + 2]);
    if (l > 1e-12) {
      vertNormals[i * 3] /= l;
      vertNormals[i * 3 + 1] /= l;
      vertNormals[i * 3 + 2] /= l;
    }
  }
  const BEND_FULL_DEG = 30;
  const avg = new THREE.Vector3();
  const nv = new THREE.Vector3();
  for (const [v, neighbors] of adjacency.entries()) {
    if (neighbors.size === 0) continue;
    // 2-ring neighbourhood: a symmetric fan of normals averages back to the
    // centre normal (smooth limbs stay clean), while a groove shoulder —
    // where the normal field turns asymmetrically — stands out.
    const wide = new Set<number>(neighbors);
    for (const nb of neighbors) {
      const ring2 = adjacency.get(nb);
      if (ring2) for (const w of ring2) if (w !== v) wide.add(w);
    }
    avg.set(0, 0, 0);
    for (const nb of wide) {
      avg.x += vertNormals[nb * 3];
      avg.y += vertNormals[nb * 3 + 1];
      avg.z += vertNormals[nb * 3 + 2];
    }
    if (avg.lengthSq() < 1e-12) continue;
    avg.normalize();
    nv.fromArray(vertNormals, v * 3);
    const d = Math.max(-1, Math.min(1, nv.dot(avg)));
    const bend = Math.min(1, THREE.MathUtils.radToDeg(Math.acos(d)) / BEND_FULL_DEG);
    if (bend > weldedCrease[v]) weldedCrease[v] = bend;
  }

  // Local-excess sharpening: on this base mesh ordinary anatomy already
  // scores 0.2–0.3 of absolute curvature, so a line is the amount a vertex's
  // curvature EXCEEDS its neighbourhood (groove shoulders, fold lines),
  // while uniform rolls cancel out. Hard dihedral folds (garment rims, lip
  // seam) keep their absolute term — their neighbours score high too.
  for (const [v, neighbors] of adjacency.entries()) {
    if (neighbors.size === 0) continue;
    let sum = 0;
    for (const nb of neighbors) sum += weldedCrease[nb];
    const localAvg = sum / neighbors.size;
    const excess = Math.max(0, Math.min(1, (weldedCrease[v] - localAvg * 0.92) * 3.0));
    weldedCrease[v] = Math.max(dihedralVal[v], excess);
  }

  // One smoothing pass: isolated single-vertex spikes (tessellation noise on
  // the cheeks/forehead) drop sharply, while coherent lines — whose
  // neighbours along the line are also high — survive.
  const smoothed = new Float32Array(weldedCrease);
  for (const [v, neighbors] of adjacency.entries()) {
    if (neighbors.size === 0) continue;
    let sum = 0;
    for (const nb of neighbors) sum += weldedCrease[nb];
    smoothed[v] = weldedCrease[v] * 0.62 + (sum / neighbors.size) * 0.38;
  }
  weldedCrease.set(smoothed);

  const out = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) out[i] = weldedCrease[remap[i]];
  return out;
}

/** Writes (or replaces) the `aCrease` attribute on a geometry from its current positions. */
export function refreshCreaseAttribute(
  geometry: THREE.BufferGeometry,
  opts: { boundaryBoost?: boolean } = {}
): boolean {
  const values = computeCreaseValues(geometry, opts);
  if (!values) return false;
  const existing = geometry.getAttribute('aCrease') as THREE.BufferAttribute | undefined;
  if (existing && existing.array.length === values.length) {
    (existing.array as Float32Array).set(values);
    existing.needsUpdate = true;
  } else {
    geometry.setAttribute('aCrease', new THREE.BufferAttribute(values, 1));
  }
  return true;
}
