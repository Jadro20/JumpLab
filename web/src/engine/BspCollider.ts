/**
 * Pure-TypeScript Flat Binned-SAH Triangle BVH for Source BSP collision & visibility queries.
 * Zero Three.js dependencies, worker-transferable typed arrays, and zero heap allocations per query.
 */

export const TRI_COLLIDE = 1 << 0;
export const TRI_BLOCK_LOS = 1 << 1;
export const TRI_SOFT_LOS = 1 << 2;
const TRI_SOLID_OPAQUE = 1 << 3;

export const POINT_OPEN = 0;
export const POINT_SOLID = 1;
export const POINT_VOID = 2;

export interface BspColliderMaterialInfo {
  name?: string;
  translucent: boolean;
  alphaTest: boolean;
  shaderKind?: 'standard' | 'water' | 'unlit';
}

function isWaterMaterial(mat: BspColliderMaterialInfo | undefined): boolean {
  if (!mat) return false;
  if (mat.shaderKind === 'water') return true;
  if (mat.name) {
    const lower = mat.name.toLowerCase();
    if (
      mat.translucent &&
      /(?:^|[/_-])(water|slime|waterfall|liquid|puddle|pool|river|ocean|lava)/.test(lower)
    ) {
      return true;
    }
    if (lower.startsWith('water/') || lower.includes('/water_') || lower.includes('/water')) {
      return true;
    }
  }
  return false;
}

export interface BspColliderGroupInfo {
  door?: number;
  nonSolid?: boolean;
  softSightline?: boolean;
  materialId: number;
  indexOffset: number;
  indexCount: number;
}

export interface BspColliderBuildInput {
  positions: Float32Array;
  indices: Uint32Array;
  meshGroups: BspColliderGroupInfo[];
  materials: BspColliderMaterialInfo[];
  boundsMinThree: [number, number, number];
  boundsMaxThree: [number, number, number];
}

export interface SerializedBspCollider {
  triV0E1E2: Float32Array;
  triN: Float32Array;
  triFlags: Uint8Array;
  nodeBox: Float32Array;
  nodeData: Uint32Array;
  triCount: number;
  nodeCount: number;
  boundsMin: [number, number, number];
  boundsMax: [number, number, number];
}

export interface RayHit {
  t: number;
  tri: number;
  backface: boolean;
  nx: number;
  ny: number;
  nz: number;
  flags: number;
}

export interface ClosestPointHit {
  x: number;
  y: number;
  z: number;
  dist: number;
  tri: number;
  front: boolean;
  nx: number;
  ny: number;
  nz: number;
  flags: number;
}

export function createRayHit(): RayHit {
  return { t: 0, tri: -1, backface: false, nx: 0, ny: 1, nz: 0, flags: 0 };
}

export function createClosestPointHit(): ClosestPointHit {
  return { x: 0, y: 0, z: 0, dist: Infinity, tri: -1, front: true, nx: 0, ny: 1, nz: 0, flags: 0 };
}

const MAX_LEAF_TRIS = 6;
const MAX_BVH_DEPTH = 64;
const NUM_BINS = 12;
const INTERNAL_FLAG = 0x80000000;

// Hoisted 6-axis ray directions for allocation-free `classifyPoint`
const CLASSIFY_DX = new Float32Array([1, -1, 0, 0, 0, 0]);
const CLASSIFY_DY = new Float32Array([0, 0, 0, 0, 1, -1]);
const CLASSIFY_DZ = new Float32Array([0, 0, 1, -1, 0, 0]);

export class BspCollider {
  readonly triV0E1E2: Float32Array;
  readonly triN: Float32Array;
  readonly triFlags: Uint8Array;
  readonly nodeBox: Float32Array;
  readonly nodeData: Uint32Array;
  readonly triCount: number;
  readonly nodeCount: number;
  readonly boundsMin: [number, number, number];
  readonly boundsMax: [number, number, number];

  // Reusable scratch buffers for zero-allocation queries
  private readonly stack = new Int32Array(128);
  private readonly stackDist = new Float32Array(128);
  private overlapTris = new Int32Array(512);
  private readonly classifyHit: RayHit = createRayHit();
  private readonly cpScratch: ClosestPointHit = createClosestPointHit();

  constructor(data: SerializedBspCollider) {
    this.triV0E1E2 = data.triV0E1E2;
    this.triN = data.triN;
    this.triFlags = data.triFlags;
    this.nodeBox = data.nodeBox;
    this.nodeData = data.nodeData;
    this.triCount = data.triCount;
    this.nodeCount = data.nodeCount;
    this.boundsMin = data.boundsMin;
    this.boundsMax = data.boundsMax;
  }

  serialize(): SerializedBspCollider {
    return {
      triV0E1E2: this.triV0E1E2,
      triN: this.triN,
      triFlags: this.triFlags,
      nodeBox: this.nodeBox,
      nodeData: this.nodeData,
      triCount: this.triCount,
      nodeCount: this.nodeCount,
      boundsMin: [this.boundsMin[0], this.boundsMin[1], this.boundsMin[2]],
      boundsMax: [this.boundsMax[0], this.boundsMax[1], this.boundsMax[2]],
    };
  }

  static fromSerialized(data: SerializedBspCollider): BspCollider {
    return new BspCollider(data);
  }

  /**
   * Builds a flat depth-first Binned-SAH BVH from Three.js Y-up BSP triangles.
   * Excludes water surfaces; marks translucent/alphaTest surfaces as soft LOS.
   */
  static build(input: BspColliderBuildInput): BspCollider {
    const { positions, indices, meshGroups, materials, boundsMinThree, boundsMaxThree } = input;

    // Pass 1: count valid non-water non-degenerate triangles
    let maxTris = 0;
    for (let g = 0; g < meshGroups.length; g++) {
      const grp = meshGroups[g];
      const mat = materials[grp.materialId];
      if (isWaterMaterial(mat)) continue;
      maxTris += Math.floor(grp.indexCount / 3);
    }

    const rawV0E1E2 = new Float32Array(maxTris * 9);
    const rawN = new Float32Array(maxTris * 3);
    const rawFlags = new Uint8Array(maxTris);
    const triBounds = new Float32Array(maxTris * 6);
    const triCentroids = new Float32Array(maxTris * 3);

    let T = 0;
    for (let g = 0; g < meshGroups.length; g++) {
      const grp = meshGroups[g];
      const mat = materials[grp.materialId];
      if (isWaterMaterial(mat)) continue;

      const soft = grp.softSightline || mat?.translucent || mat?.alphaTest;
      const flags = (soft ? TRI_SOFT_LOS : TRI_BLOCK_LOS)
        | (grp.nonSolid ? 0 : TRI_COLLIDE)
        | (!grp.nonSolid && !soft ? TRI_SOLID_OPAQUE : 0);

      const start = grp.indexOffset;
      const end = start + grp.indexCount - 2;
      for (let i = start; i < end; i += 3) {
        const i0 = indices[i] * 3;
        const i1 = indices[i + 1] * 3;
        const i2 = indices[i + 2] * 3;

        const x0 = positions[i0];
        const y0 = positions[i0 + 1];
        const z0 = positions[i0 + 2];
        const x1 = positions[i1];
        const y1 = positions[i1 + 1];
        const z1 = positions[i1 + 2];
        const x2 = positions[i2];
        const y2 = positions[i2 + 1];
        const z2 = positions[i2 + 2];

        const e1x = x1 - x0;
        const e1y = y1 - y0;
        const e1z = z1 - z0;
        const e2x = x2 - x0;
        const e2y = y2 - y0;
        const e2z = z2 - z0;

        const nx = e1y * e2z - e1z * e2y;
        const ny = e1z * e2x - e1x * e2z;
        const nz = e1x * e2y - e1y * e2x;
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen < 1e-4) continue;

        const invLen = 1.0 / nLen;
        const o9 = T * 9;
        rawV0E1E2[o9] = x0;
        rawV0E1E2[o9 + 1] = y0;
        rawV0E1E2[o9 + 2] = z0;
        rawV0E1E2[o9 + 3] = e1x;
        rawV0E1E2[o9 + 4] = e1y;
        rawV0E1E2[o9 + 5] = e1z;
        rawV0E1E2[o9 + 6] = e2x;
        rawV0E1E2[o9 + 7] = e2y;
        rawV0E1E2[o9 + 8] = e2z;

        const o3 = T * 3;
        rawN[o3] = nx * invLen;
        rawN[o3 + 1] = ny * invLen;
        rawN[o3 + 2] = nz * invLen;
        rawFlags[T] = flags;

        const minX = x0 < x1 ? (x0 < x2 ? x0 : x2) : x1 < x2 ? x1 : x2;
        const minY = y0 < y1 ? (y0 < y2 ? y0 : y2) : y1 < y2 ? y1 : y2;
        const minZ = z0 < z1 ? (z0 < z2 ? z0 : z2) : z1 < z2 ? z1 : z2;
        const maxX = x0 > x1 ? (x0 > x2 ? x0 : x2) : x1 > x2 ? x1 : x2;
        const maxY = y0 > y1 ? (y0 > y2 ? y0 : y2) : y1 > y2 ? y1 : y2;
        const maxZ = z0 > z1 ? (z0 > z2 ? z0 : z2) : z1 > z2 ? z1 : z2;

        const o6 = T * 6;
        triBounds[o6] = minX;
        triBounds[o6 + 1] = minY;
        triBounds[o6 + 2] = minZ;
        triBounds[o6 + 3] = maxX;
        triBounds[o6 + 4] = maxY;
        triBounds[o6 + 5] = maxZ;

        triCentroids[o3] = (minX + maxX) * 0.5;
        triCentroids[o3 + 1] = (minY + maxY) * 0.5;
        triCentroids[o3 + 2] = (minZ + maxZ) * 0.5;
        T++;
      }
    }

    if (T === 0) {
      return new BspCollider({
        triV0E1E2: new Float32Array(0),
        triN: new Float32Array(0),
        triFlags: new Uint8Array(0),
        nodeBox: new Float32Array(0),
        nodeData: new Uint32Array(0),
        triCount: 0,
        nodeCount: 0,
        boundsMin: [...boundsMinThree],
        boundsMax: [...boundsMaxThree],
      });
    }

    const triOrder = new Uint32Array(T);
    for (let i = 0; i < T; i++) triOrder[i] = i;

    const maxNodes = Math.max(4, T * 2 + 2);
    const nodeBox = new Float32Array(maxNodes * 6);
    const nodeData = new Uint32Array(maxNodes * 2);

    // Scratch arrays for 12-bin SAH
    const binCounts = new Int32Array(NUM_BINS);
    const binBox = new Float32Array(NUM_BINS * 6);
    const leftArea = new Float32Array(NUM_BINS - 1);
    const leftCount = new Int32Array(NUM_BINS - 1);
    const rightArea = new Float32Array(NUM_BINS - 1);
    const rightCount = new Int32Array(NUM_BINS - 1);

    let nextNode = 0;

    // Iterative depth-first build stack: [start, count, parentRightSlot, depth]
    const buildStart = new Int32Array(128);
    const buildCount = new Int32Array(128);
    const buildParent = new Int32Array(128);
    const buildDepth = new Int32Array(128);
    let sp = 0;
    buildStart[sp] = 0;
    buildCount[sp] = T;
    buildParent[sp] = -1;
    buildDepth[sp] = 0;
    sp++;

    while (sp > 0) {
      sp--;
      const start = buildStart[sp];
      const count = buildCount[sp];
      const parentIdx = buildParent[sp];
      const depth = buildDepth[sp];
      const nodeIdx = nextNode++;

      if (parentIdx >= 0) {
        // Fill parent's rightChild slot now that we know this right child's depth-first index
        nodeData[parentIdx * 2] = nodeIdx;
      }

      // Compute tight geometry bounds + centroid bounds
      let bMinX = Infinity, bMinY = Infinity, bMinZ = Infinity;
      let bMaxX = -Infinity, bMaxY = -Infinity, bMaxZ = -Infinity;
      let cMinX = Infinity, cMinY = Infinity, cMinZ = Infinity;
      let cMaxX = -Infinity, cMaxY = -Infinity, cMaxZ = -Infinity;

      const end = start + count;
      for (let i = start; i < end; i++) {
        const ti = triOrder[i];
        const o6 = ti * 6;
        if (triBounds[o6] < bMinX) bMinX = triBounds[o6];
        if (triBounds[o6 + 1] < bMinY) bMinY = triBounds[o6 + 1];
        if (triBounds[o6 + 2] < bMinZ) bMinZ = triBounds[o6 + 2];
        if (triBounds[o6 + 3] > bMaxX) bMaxX = triBounds[o6 + 3];
        if (triBounds[o6 + 4] > bMaxY) bMaxY = triBounds[o6 + 4];
        if (triBounds[o6 + 5] > bMaxZ) bMaxZ = triBounds[o6 + 5];

        const o3 = ti * 3;
        const cx = triCentroids[o3];
        const cy = triCentroids[o3 + 1];
        const cz = triCentroids[o3 + 2];
        if (cx < cMinX) cMinX = cx;
        if (cy < cMinY) cMinY = cy;
        if (cz < cMinZ) cMinZ = cz;
        if (cx > cMaxX) cMaxX = cx;
        if (cy > cMaxY) cMaxY = cy;
        if (cz > cMaxZ) cMaxZ = cz;
      }

      const nb = nodeIdx * 6;
      nodeBox[nb] = bMinX - 1e-3;
      nodeBox[nb + 1] = bMinY - 1e-3;
      nodeBox[nb + 2] = bMinZ - 1e-3;
      nodeBox[nb + 3] = bMaxX + 1e-3;
      nodeBox[nb + 4] = bMaxY + 1e-3;
      nodeBox[nb + 5] = bMaxZ + 1e-3;

      // Make leaf if small enough or max depth reached (guarantees traversal stack <= 128)
      if (count <= MAX_LEAF_TRIS || depth >= MAX_BVH_DEPTH || sp >= 124) {
        nodeData[nodeIdx * 2] = start;
        nodeData[nodeIdx * 2 + 1] = count;
        continue;
      }

      const exX = cMaxX - cMinX;
      const exY = cMaxY - cMinY;
      const exZ = cMaxZ - cMinZ;
      const maxEx = Math.max(exX, exY, exZ);
      if (maxEx < 1e-4) {
        nodeData[nodeIdx * 2] = start;
        nodeData[nodeIdx * 2 + 1] = count;
        continue;
      }

      // Evaluate binned SAH on up to 3 non-degenerate axes
      const pDx = bMaxX - bMinX;
      const pDy = bMaxY - bMinY;
      const pDz = bMaxZ - bMinZ;
      const parentArea = pDx * pDy + pDy * pDz + pDz * pDx;

      let bestCost = count * parentArea; // Leaf cost baseline
      let bestAxis = -1;
      let bestSplitPos = 0;

      for (let axis = 0; axis < 3; axis++) {
        const cMin = axis === 0 ? cMinX : axis === 1 ? cMinY : cMinZ;
        const cMax = axis === 0 ? cMaxX : axis === 1 ? cMaxY : cMaxZ;
        const span = cMax - cMin;
        if (span < maxEx * 0.05 || span < 1e-4) continue;

        binCounts.fill(0);
        for (let b = 0; b < NUM_BINS; b++) {
          const bo = b * 6;
          binBox[bo] = Infinity;
          binBox[bo + 1] = Infinity;
          binBox[bo + 2] = Infinity;
          binBox[bo + 3] = -Infinity;
          binBox[bo + 4] = -Infinity;
          binBox[bo + 5] = -Infinity;
        }

        const scale = NUM_BINS / span;
        for (let i = start; i < end; i++) {
          const ti = triOrder[i];
          const c = triCentroids[ti * 3 + axis];
          let b = Math.floor((c - cMin) * scale);
          if (b >= NUM_BINS) b = NUM_BINS - 1;
          else if (b < 0) b = 0;
          binCounts[b]++;
          const bo = b * 6;
          const o6 = ti * 6;
          if (triBounds[o6] < binBox[bo]) binBox[bo] = triBounds[o6];
          if (triBounds[o6 + 1] < binBox[bo + 1]) binBox[bo + 1] = triBounds[o6 + 1];
          if (triBounds[o6 + 2] < binBox[bo + 2]) binBox[bo + 2] = triBounds[o6 + 2];
          if (triBounds[o6 + 3] > binBox[bo + 3]) binBox[bo + 3] = triBounds[o6 + 3];
          if (triBounds[o6 + 4] > binBox[bo + 4]) binBox[bo + 4] = triBounds[o6 + 4];
          if (triBounds[o6 + 5] > binBox[bo + 5]) binBox[bo + 5] = triBounds[o6 + 5];
        }

        // Prefix sweep
        let lMinX = Infinity, lMinY = Infinity, lMinZ = Infinity;
        let lMaxX = -Infinity, lMaxY = -Infinity, lMaxZ = -Infinity;
        let lCnt = 0;
        for (let b = 0; b < NUM_BINS - 1; b++) {
          const cnt = binCounts[b];
          if (cnt > 0) {
            const bo = b * 6;
            if (binBox[bo] < lMinX) lMinX = binBox[bo];
            if (binBox[bo + 1] < lMinY) lMinY = binBox[bo + 1];
            if (binBox[bo + 2] < lMinZ) lMinZ = binBox[bo + 2];
            if (binBox[bo + 3] > lMaxX) lMaxX = binBox[bo + 3];
            if (binBox[bo + 4] > lMaxY) lMaxY = binBox[bo + 4];
            if (binBox[bo + 5] > lMaxZ) lMaxZ = binBox[bo + 5];
            lCnt += cnt;
          }
          leftCount[b] = lCnt;
          if (lCnt > 0) {
            const dx = lMaxX - lMinX, dy = lMaxY - lMinY, dz = lMaxZ - lMinZ;
            leftArea[b] = dx * dy + dy * dz + dz * dx;
          } else {
            leftArea[b] = 0;
          }
        }

        // Suffix sweep
        let rMinX = Infinity, rMinY = Infinity, rMinZ = Infinity;
        let rMaxX = -Infinity, rMaxY = -Infinity, rMaxZ = -Infinity;
        let rCnt = 0;
        for (let b = NUM_BINS - 1; b >= 1; b--) {
          const cnt = binCounts[b];
          if (cnt > 0) {
            const bo = b * 6;
            if (binBox[bo] < rMinX) rMinX = binBox[bo];
            if (binBox[bo + 1] < rMinY) rMinY = binBox[bo + 1];
            if (binBox[bo + 2] < rMinZ) rMinZ = binBox[bo + 2];
            if (binBox[bo + 3] > rMaxX) rMaxX = binBox[bo + 3];
            if (binBox[bo + 4] > rMaxY) rMaxY = binBox[bo + 4];
            if (binBox[bo + 5] > rMaxZ) rMaxZ = binBox[bo + 5];
            rCnt += cnt;
          }
          const slot = b - 1;
          rightCount[slot] = rCnt;
          if (rCnt > 0) {
            const dx = rMaxX - rMinX, dy = rMaxY - rMinY, dz = rMaxZ - rMinZ;
            rightArea[slot] = dx * dy + dy * dz + dz * dx;
          } else {
            rightArea[slot] = 0;
          }
        }

        for (let s = 0; s < NUM_BINS - 1; s++) {
          const lc = leftCount[s];
          const rc = rightCount[s];
          if (lc === 0 || rc === 0) continue;
          const cost = 0.5 * parentArea + lc * leftArea[s] + rc * rightArea[s];
          if (cost < bestCost) {
            bestCost = cost;
            bestAxis = axis;
            bestSplitPos = cMin + ((s + 1) / NUM_BINS) * span;
          }
        }
      }

      // Fallback midpoint split on longest axis if SAH preferred leaf on large cluster
      if (bestAxis < 0) {
        if (count <= MAX_LEAF_TRIS * 2) {
          nodeData[nodeIdx * 2] = start;
          nodeData[nodeIdx * 2 + 1] = count;
          continue;
        }
        bestAxis = exX >= exY && exX >= exZ ? 0 : exY >= exZ ? 1 : 2;
        const cMin = bestAxis === 0 ? cMinX : bestAxis === 1 ? cMinY : cMinZ;
        const cMax = bestAxis === 0 ? cMaxX : bestAxis === 1 ? cMaxY : cMaxZ;
        bestSplitPos = (cMin + cMax) * 0.5;
      }

      // Partition triOrder[start..end) in place
      let left = start;
      let right = end - 1;
      while (left <= right) {
        const ti = triOrder[left];
        if (triCentroids[ti * 3 + bestAxis] < bestSplitPos) {
          left++;
        } else {
          triOrder[left] = triOrder[right];
          triOrder[right] = ti;
          right--;
        }
      }

      let leftLen = left - start;
      if (leftLen === 0 || leftLen === count) {
        leftLen = count >> 1;
      }

      // Mark internal node (leftChild = nodeIdx + 1; rightChild filled when popped)
      nodeData[nodeIdx * 2] = 0;
      nodeData[nodeIdx * 2 + 1] = (bestAxis | INTERNAL_FLAG) >>> 0;

      // Push right first so left is popped immediately (making leftChild == nodeIdx + 1)
      buildStart[sp] = start + leftLen;
      buildCount[sp] = count - leftLen;
      buildParent[sp] = nodeIdx;
      buildDepth[sp] = depth + 1;
      sp++;

      buildStart[sp] = start;
      buildCount[sp] = leftLen;
      buildParent[sp] = -1;
      buildDepth[sp] = depth + 1;
      sp++;
    }

    // Reorder triangle arrays into leaf-contiguous order for maximum cache locality
    const triV0E1E2 = new Float32Array(T * 9);
    const triN = new Float32Array(T * 3);
    const triFlags = new Uint8Array(T);
    for (let i = 0; i < T; i++) {
      const src = triOrder[i];
      const s9 = src * 9;
      const d9 = i * 9;
      triV0E1E2[d9] = rawV0E1E2[s9];
      triV0E1E2[d9 + 1] = rawV0E1E2[s9 + 1];
      triV0E1E2[d9 + 2] = rawV0E1E2[s9 + 2];
      triV0E1E2[d9 + 3] = rawV0E1E2[s9 + 3];
      triV0E1E2[d9 + 4] = rawV0E1E2[s9 + 4];
      triV0E1E2[d9 + 5] = rawV0E1E2[s9 + 5];
      triV0E1E2[d9 + 6] = rawV0E1E2[s9 + 6];
      triV0E1E2[d9 + 7] = rawV0E1E2[s9 + 7];
      triV0E1E2[d9 + 8] = rawV0E1E2[s9 + 8];

      const s3 = src * 3;
      const d3 = i * 3;
      triN[d3] = rawN[s3];
      triN[d3 + 1] = rawN[s3 + 1];
      triN[d3 + 2] = rawN[s3 + 2];
      triFlags[i] = rawFlags[src];
    }

    return new BspCollider({
      triV0E1E2,
      triN,
      triFlags,
      nodeBox: nodeBox.slice(0, nextNode * 6),
      nodeData: nodeData.slice(0, nextNode * 2),
      triCount: T,
      nodeCount: nextNode,
      boundsMin: [...boundsMinThree],
      boundsMax: [...boundsMaxThree],
    });
  }

  /**
   * Double-sided closest-hit raycast. `dx, dy, dz` must be unit-length.
   * Reports `out.backface = dot(dir, triNormal) > 0` for inside-solid / void detection.
   */
  raycast(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    tMax: number,
    mask: number,
    out: RayHit,
  ): boolean {
    if (this.nodeCount === 0) return false;

    const invX = Math.abs(dx) > 1e-12 ? 1.0 / dx : dx >= 0 ? 1e12 : -1e12;
    const invY = Math.abs(dy) > 1e-12 ? 1.0 / dy : dy >= 0 ? 1e12 : -1e12;
    const invZ = Math.abs(dz) > 1e-12 ? 1.0 / dz : dz >= 0 ? 1e12 : -1e12;

    const box = this.nodeBox;
    const data = this.nodeData;
    const vData = this.triV0E1E2;
    const nData = this.triN;
    const fData = this.triFlags;
    const stack = this.stack;
    const stackDist = this.stackDist;

    let bestT = tMax;
    let bestTri = -1;

    // Test root AABB
    const rootT = rayBoxHit(box, 0, ox, oy, oz, invX, invY, invZ, bestT);
    if (rootT === Infinity) return false;

    let sp = 0;
    stack[sp] = 0;
    stackDist[sp] = rootT;
    sp++;

    while (sp > 0) {
      sp--;
      if (stackDist[sp] >= bestT) continue;
      const nodeIdx = stack[sp];
      const d0 = data[nodeIdx * 2];
      const d1 = data[nodeIdx * 2 + 1];

      if ((d1 & INTERNAL_FLAG) === 0) {
        // Leaf node: test triangles
        const endTri = d0 + d1;
        for (let ti = d0; ti < endTri; ti++) {
          if ((fData[ti] & mask) === 0) continue;
          const o9 = ti * 9;
          const e1x = vData[o9 + 3], e1y = vData[o9 + 4], e1z = vData[o9 + 5];
          const e2x = vData[o9 + 6], e2y = vData[o9 + 7], e2z = vData[o9 + 8];

          // Double-sided Möller–Trumbore
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-7 && det < 1e-7) continue;

          const invDet = 1.0 / det;
          const tx = ox - vData[o9];
          const ty = oy - vData[o9 + 1];
          const tz = oz - vData[o9 + 2];
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < -1e-5 || u > 1.00001) continue;

          const qx = ty * e1z - tz * e1y;
          const qy = tz * e1x - tx * e1z;
          const qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * invDet;
          if (v < -1e-5 || u + v > 1.00001) continue;

          const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
          if (t > 1e-4 && t < bestT) {
            bestT = t;
            bestTri = ti;
          }
        }
      } else {
        // Internal node: push far child first so near child pops first
        const leftChild = nodeIdx + 1;
        const rightChild = d0;
        const tL = rayBoxHit(box, leftChild * 6, ox, oy, oz, invX, invY, invZ, bestT);
        const tR = rayBoxHit(box, rightChild * 6, ox, oy, oz, invX, invY, invZ, bestT);

        if (tL < Infinity && tR < Infinity) {
          if (tL <= tR) {
            stack[sp] = rightChild;
            stackDist[sp] = tR;
            sp++;
            stack[sp] = leftChild;
            stackDist[sp] = tL;
            sp++;
          } else {
            stack[sp] = leftChild;
            stackDist[sp] = tL;
            sp++;
            stack[sp] = rightChild;
            stackDist[sp] = tR;
            sp++;
          }
        } else if (tL < Infinity) {
          stack[sp] = leftChild;
          stackDist[sp] = tL;
          sp++;
        } else if (tR < Infinity) {
          stack[sp] = rightChild;
          stackDist[sp] = tR;
          sp++;
        }
      }
    }

    if (bestTri < 0) return false;
    const n3 = bestTri * 3;
    const nx = nData[n3];
    const ny = nData[n3 + 1];
    const nz = nData[n3 + 2];
    out.t = bestT;
    out.tri = bestTri;
    out.nx = nx;
    out.ny = ny;
    out.nz = nz;
    out.backface = dx * nx + dy * ny + dz * nz > 0;
    out.flags = fData[bestTri];
    return true;
  }

  /** Fast early-out ray occlusion test. `dx, dy, dz` must be unit-length. */
  anyHit(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    tMax: number,
    mask: number,
  ): boolean {
    if (this.nodeCount === 0 || tMax <= 1e-4) return false;

    const invX = Math.abs(dx) > 1e-12 ? 1.0 / dx : dx >= 0 ? 1e12 : -1e12;
    const invY = Math.abs(dy) > 1e-12 ? 1.0 / dy : dy >= 0 ? 1e12 : -1e12;
    const invZ = Math.abs(dz) > 1e-12 ? 1.0 / dz : dz >= 0 ? 1e12 : -1e12;

    const box = this.nodeBox;
    const data = this.nodeData;
    const vData = this.triV0E1E2;
    const fData = this.triFlags;
    const stack = this.stack;

    if (rayBoxHit(box, 0, ox, oy, oz, invX, invY, invZ, tMax) === Infinity) return false;

    let sp = 0;
    stack[sp++] = 0;

    while (sp > 0) {
      const nodeIdx = stack[--sp];
      const d0 = data[nodeIdx * 2];
      const d1 = data[nodeIdx * 2 + 1];

      if ((d1 & INTERNAL_FLAG) === 0) {
        const endTri = d0 + d1;
        for (let ti = d0; ti < endTri; ti++) {
          if ((fData[ti] & mask) === 0) continue;
          const o9 = ti * 9;
          const e1x = vData[o9 + 3], e1y = vData[o9 + 4], e1z = vData[o9 + 5];
          const e2x = vData[o9 + 6], e2y = vData[o9 + 7], e2z = vData[o9 + 8];

          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-7 && det < 1e-7) continue;

          const invDet = 1.0 / det;
          const tx = ox - vData[o9];
          const ty = oy - vData[o9 + 1];
          const tz = oz - vData[o9 + 2];
          const u = (tx * px + ty * py + tz * pz) * invDet;
          if (u < -1e-5 || u > 1.00001) continue;

          const qx = ty * e1z - tz * e1y;
          const qy = tz * e1x - tx * e1z;
          const qz = tx * e1y - ty * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * invDet;
          if (v < -1e-5 || u + v > 1.00001) continue;

          const t = (e2x * qx + e2y * qy + e2z * qz) * invDet;
          if (t > 1e-4 && t < tMax) return true;
        }
      } else {
        const leftChild = nodeIdx + 1;
        const rightChild = d0;
        const tL = rayBoxHit(box, leftChild * 6, ox, oy, oz, invX, invY, invZ, tMax);
        const tR = rayBoxHit(box, rightChild * 6, ox, oy, oz, invX, invY, invZ, tMax);
        if (tL < Infinity && tR < Infinity) {
          if (tL <= tR) {
            stack[sp++] = rightChild;
            stack[sp++] = leftChild;
          } else {
            stack[sp++] = leftChild;
            stack[sp++] = rightChild;
          }
        } else if (tL < Infinity) {
          stack[sp++] = leftChild;
        } else if (tR < Infinity) {
          stack[sp++] = rightChild;
        }
      }
    }

    return false;
  }

  /** True if segment `a -> b` has unobstructed line of sight against `mask` (default solid `TRI_BLOCK_LOS`). */
  hasLineOfSight(
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    mask: number = TRI_BLOCK_LOS,
  ): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const dist = Math.hypot(dx, dy, dz);
    if (dist <= 2.0) return true;
    const inv = 1.0 / dist;
    return !this.anyHit(ax, ay, az, dx * inv, dy * inv, dz * inv, dist - 1.5, mask);
  }

  /**
   * Exact closest point on any triangle within `maxDist` using Ericson's Voronoi-region test
   * with AABB-distance BVH pruning.
   */
  closestPoint(
    px: number,
    py: number,
    pz: number,
    maxDist: number,
    mask: number,
    out: ClosestPointHit,
  ): boolean {
    if (this.nodeCount === 0) return false;

    const box = this.nodeBox;
    const data = this.nodeData;
    const vData = this.triV0E1E2;
    const nData = this.triN;
    const fData = this.triFlags;
    const stack = this.stack;
    const stackDist = this.stackDist;

    let bestDistSq = maxDist * maxDist;
    let bestTri = -1;
    let bestX = px, bestY = py, bestZ = pz;

    const rootD2 = pointBoxDistSq(box, 0, px, py, pz);
    if (rootD2 > bestDistSq) return false;

    let sp = 0;
    stack[sp] = 0;
    stackDist[sp] = rootD2;
    sp++;

    while (sp > 0) {
      sp--;
      if (stackDist[sp] >= bestDistSq) continue;
      const nodeIdx = stack[sp];
      const d0 = data[nodeIdx * 2];
      const d1 = data[nodeIdx * 2 + 1];

      if ((d1 & INTERNAL_FLAG) === 0) {
        const endTri = d0 + d1;
        for (let ti = d0; ti < endTri; ti++) {
          if ((fData[ti] & mask) === 0) continue;
          const o9 = ti * 9;
          const ax = vData[o9], ay = vData[o9 + 1], az = vData[o9 + 2];
          const abx = vData[o9 + 3], aby = vData[o9 + 4], abz = vData[o9 + 5];
          const acx = vData[o9 + 6], acy = vData[o9 + 7], acz = vData[o9 + 8];
          const d2 = closestPtPointTriangle(
            px, py, pz, ax, ay, az, abx, aby, abz, acx, acy, acz, this.cpScratch,
          );
          if (d2 < bestDistSq) {
            bestDistSq = d2;
            bestTri = ti;
            bestX = this.cpScratch.x;
            bestY = this.cpScratch.y;
            bestZ = this.cpScratch.z;
          }
        }
      } else {
        const leftChild = nodeIdx + 1;
        const rightChild = d0;
        const dL = pointBoxDistSq(box, leftChild * 6, px, py, pz);
        const dR = pointBoxDistSq(box, rightChild * 6, px, py, pz);
        if (dL < bestDistSq && dR < bestDistSq) {
          if (dL <= dR) {
            stack[sp] = rightChild;
            stackDist[sp] = dR;
            sp++;
            stack[sp] = leftChild;
            stackDist[sp] = dL;
            sp++;
          } else {
            stack[sp] = leftChild;
            stackDist[sp] = dL;
            sp++;
            stack[sp] = rightChild;
            stackDist[sp] = dR;
            sp++;
          }
        } else if (dL < bestDistSq) {
          stack[sp] = leftChild;
          stackDist[sp] = dL;
          sp++;
        } else if (dR < bestDistSq) {
          stack[sp] = rightChild;
          stackDist[sp] = dR;
          sp++;
        }
      }
    }

    if (bestTri < 0) return false;
    const n3 = bestTri * 3;
    const nx = nData[n3];
    const ny = nData[n3 + 1];
    const nz = nData[n3 + 2];
    const side = (px - bestX) * nx + (py - bestY) * ny + (pz - bestZ) * nz;
    out.x = bestX;
    out.y = bestY;
    out.z = bestZ;
    out.dist = Math.sqrt(bestDistSq);
    out.tri = bestTri;
    out.front = side >= 0;
    out.nx = nx;
    out.ny = ny;
    out.nz = nz;
    out.flags = fData[bestTri];
    return true;
  }

  /**
   * Pushes `pos` (`[x, y, z]`) out of nearby triangles so a sphere of `radius` has clean wall clearance,
   * and clamps inside map bounds + sky ceiling (`boundsMax.y - 24`). Returns max penetration resolved.
   */
  spherePushOut(pos: [number, number, number], radius: number, iters: number = 4): number {
    if (this.nodeCount === 0) return 0;

    let px = pos[0];
    let py = pos[1];
    let pz = pos[2];

    // Gather overlapping triangles with generous margin (prevents entering ungathered walls across iters)
    const queryR = Math.min(radius + 96, radius * (2 + Math.max(1, iters)));
    const queryR2 = queryR * queryR;
    const box = this.nodeBox;
    const data = this.nodeData;
    const vData = this.triV0E1E2;
    const nData = this.triN;
    const fData = this.triFlags;
    const stack = this.stack;

    let hitCount = 0;
    if (pointBoxDistSq(box, 0, px, py, pz) <= queryR2) {
      let sp = 0;
      stack[sp++] = 0;
      while (sp > 0) {
        const nodeIdx = stack[--sp];
        const d0 = data[nodeIdx * 2];
        const d1 = data[nodeIdx * 2 + 1];
        if ((d1 & INTERNAL_FLAG) === 0) {
          const endTri = d0 + d1;
          for (let ti = d0; ti < endTri; ti++) {
            if ((fData[ti] & TRI_COLLIDE) === 0) continue;
            if (hitCount >= this.overlapTris.length) {
              const grown = new Int32Array(this.overlapTris.length * 2);
              grown.set(this.overlapTris);
              this.overlapTris = grown;
            }
            this.overlapTris[hitCount++] = ti;
          }
        } else {
          const leftChild = nodeIdx + 1;
          const rightChild = d0;
          if (pointBoxDistSq(box, rightChild * 6, px, py, pz) <= queryR2) {
            stack[sp++] = rightChild;
          }
          if (pointBoxDistSq(box, leftChild * 6, px, py, pz) <= queryR2) {
            stack[sp++] = leftChild;
          }
        }
      }
    }

    let maxPen = 0;
    const cp = this.cpScratch;

    for (let it = 0; it < iters && hitCount > 0; it++) {
      let iterMax = 0;
      for (let h = 0; h < hitCount; h++) {
        const ti = this.overlapTris[h];
        const fl = fData[ti];
        const isSoft = (fl & TRI_SOFT_LOS) !== 0;
        const effR = isSoft ? Math.min(radius, 12) : radius;
        const effR2 = effR * effR;
        const o9 = ti * 9;
        const d2 = closestPtPointTriangle(
          px, py, pz,
          vData[o9], vData[o9 + 1], vData[o9 + 2],
          vData[o9 + 3], vData[o9 + 4], vData[o9 + 5],
          vData[o9 + 6], vData[o9 + 7], vData[o9 + 8],
          cp,
        );
        if (d2 >= effR2) continue;

        const d = Math.sqrt(d2);
        const n3 = ti * 3;
        const nx = nData[n3], ny = nData[n3 + 1], nz = nData[n3 + 2];
        const vx = px - cp.x;
        const vy = py - cp.y;
        const vz = pz - cp.z;
        const side = vx * nx + vy * ny + vz * nz;

        if (isSoft) {
          // Two-sided push for double-sided glass/fences: never teleport across the surface
          const pen = effR - d;
          if (d > 1e-4) {
            const k = pen / d;
            px += vx * k;
            py += vy * k;
            pz += vz * k;
          } else {
            const sgn = side >= 0 ? 1 : -1;
            px += nx * effR * sgn;
            py += ny * effR * sgn;
            pz += nz * effR * sgn;
          }
          if (pen > iterMax) iterMax = pen;
        } else if (side >= 0) {
          const pen = effR - d;
          if (d > 1e-4) {
            const k = pen / d;
            px += vx * k;
            py += vy * k;
            pz += vz * k;
          } else {
            px += nx * effR;
            py += ny * effR;
            pz += nz * effR;
          }
          if (pen > iterMax) iterMax = pen;
        } else if (d < effR * 1.25) {
          // Penetration behind a solid front face (e.g. sharp corner/pillar slice): eject cleanly back to open air
          const pen = effR + d;
          px += nx * pen;
          py += ny * pen;
          pz += nz * pen;
          if (pen > iterMax) iterMax = pen;
        }
      }
      if (iterMax > maxPen) maxPen = iterMax;
      if (iterMax < 0.25) break;
    }

    // Loose outer safety clamp (manifest.bounds only wraps visible faces, not skybox brushes!)
    const minX = this.boundsMin[0] - 256;
    const maxX = this.boundsMax[0] + 256;
    const minY = this.boundsMin[1] - 64;
    const maxY = this.boundsMax[1] + 1024;
    const minZ = this.boundsMin[2] - 256;
    const maxZ = this.boundsMax[2] + 256;

    if (minX < maxX) px = px < minX ? minX : px > maxX ? maxX : px;
    if (minY < maxY) py = py < minY ? minY : py > maxY ? maxY : py;
    if (minZ < maxZ) pz = pz < minZ ? minZ : pz > maxZ ? maxZ : pz;

    pos[0] = px;
    pos[1] = py;
    pos[2] = pz;
    return maxPen;
  }

  /**
   * Classifies a point as `POINT_OPEN (0)`, `POINT_SOLID (1)`, or `POINT_VOID (2)`
   * using 6 axis rays against solid opaque faces (ignores double-sided soft faces and
   * never treats missing +Y sky hits as void).
   */
  classifyPoint(px: number, py: number, pz: number): number {
    if (this.nodeCount === 0) return POINT_OPEN;

    // Expanded outer world bounds (render bounds omit skybox ceiling brushes)
    if (
      px < this.boundsMin[0] - 256 ||
      px > this.boundsMax[0] + 256 ||
      py < this.boundsMin[1] - 64 ||
      py > this.boundsMax[1] + 1024 ||
      pz < this.boundsMin[2] - 256 ||
      pz > this.boundsMax[2] + 256
    ) {
      return POINT_VOID;
    }

    const hit = this.classifyHit;
    let backfaceHits = 0;
    let nearestT = Infinity;
    let nearestBackface = false;
    let horizMisses = 0;
    let downMiss = false;

    // 0..3 = ±X, ±Z (horizontal), 4 = +Y (up), 5 = -Y (down)
    for (let i = 0; i < 6; i++) {
      const dx = CLASSIFY_DX[i];
      const dy = CLASSIFY_DY[i];
      const dz = CLASSIFY_DZ[i];
      // Cast against solid opaque faces only (`TRI_BLOCK_LOS`), ignoring double-sided glass/fences
      if (this.raycast(px, py, pz, dx, dy, dz, 4096, TRI_SOLID_OPAQUE, hit)) {
        if (hit.backface) backfaceHits++;
        if (hit.t < nearestT) {
          nearestT = hit.t;
          nearestBackface = hit.backface;
        }
      } else {
        if (i < 4) horizMisses++;
        else if (i === 5) downMiss = true;
        // Note: i === 4 (+Y up miss) is normal on open-sky maps where SKY faces are stripped
      }
    }

    if (nearestBackface || backfaceHits >= 2) return POINT_SOLID;
    if (downMiss && horizMisses >= 3) return POINT_VOID;
    return POINT_OPEN;
  }
}

function rayBoxHit(
  box: Float32Array,
  off: number,
  ox: number,
  oy: number,
  oz: number,
  invX: number,
  invY: number,
  invZ: number,
  tMax: number,
): number {
  let tx1 = (box[off] - ox) * invX;
  let tx2 = (box[off + 3] - ox) * invX;
  let tMin = tx1 < tx2 ? tx1 : tx2;
  let tFar = tx1 > tx2 ? tx1 : tx2;

  let ty1 = (box[off + 1] - oy) * invY;
  let ty2 = (box[off + 4] - oy) * invY;
  const tyMin = ty1 < ty2 ? ty1 : ty2;
  const tyMax = ty1 > ty2 ? ty1 : ty2;
  if (tyMin > tMin) tMin = tyMin;
  if (tyMax < tFar) tFar = tyMax;

  let tz1 = (box[off + 2] - oz) * invZ;
  let tz2 = (box[off + 5] - oz) * invZ;
  const tzMin = tz1 < tz2 ? tz1 : tz2;
  const tzMax = tz1 > tz2 ? tz1 : tz2;
  if (tzMin > tMin) tMin = tzMin;
  if (tzMax < tFar) tFar = tzMax;

  // Conservative slab epsilon avoids 1-ulp cracks along axis-aligned leaf seams
  if (tFar * 1.0000004 >= tMin && tFar >= 0 && tMin < tMax) {
    return tMin > 0 ? tMin : 0;
  }
  return Infinity;
}

function pointBoxDistSq(
  box: Float32Array,
  off: number,
  px: number,
  py: number,
  pz: number,
): number {
  let dx = 0;
  if (px < box[off]) dx = box[off] - px;
  else if (px > box[off + 3]) dx = px - box[off + 3];

  let dy = 0;
  if (py < box[off + 1]) dy = box[off + 1] - py;
  else if (py > box[off + 4]) dy = py - box[off + 4];

  let dz = 0;
  if (pz < box[off + 2]) dz = box[off + 2] - pz;
  else if (pz > box[off + 5]) dz = pz - box[off + 5];

  return dx * dx + dy * dy + dz * dz;
}

/**
 * Ericson's Real-Time Collision Detection §5.1.5 exact ClosestPtPointTriangle.
 * Writes closest point into `out.x/y/z` and returns squared distance.
 */
function closestPtPointTriangle(
  px: number,
  py: number,
  pz: number,
  ax: number,
  ay: number,
  az: number,
  abx: number,
  aby: number,
  abz: number,
  acx: number,
  acy: number,
  acz: number,
  out: ClosestPointHit,
): number {
  const apx = px - ax, apy = py - ay, apz = pz - az;
  const d1 = abx * apx + aby * apy + abz * apz;
  const d2 = acx * apx + acy * apy + acz * apz;
  if (d1 <= 0 && d2 <= 0) {
    out.x = ax; out.y = ay; out.z = az;
    return apx * apx + apy * apy + apz * apz;
  }

  const bx = ax + abx, by = ay + aby, bz = az + abz;
  const bpx = px - bx, bpy = py - by, bpz = pz - bz;
  const d3 = abx * bpx + aby * bpy + abz * bpz;
  const d4 = acx * bpx + acy * bpy + acz * bpz;
  if (d3 >= 0 && d4 <= d3) {
    out.x = bx; out.y = by; out.z = bz;
    return bpx * bpx + bpy * bpy + bpz * bpz;
  }

  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    const cx = ax + v * abx, cy = ay + v * aby, cz = az + v * abz;
    out.x = cx; out.y = cy; out.z = cz;
    const dx = px - cx, dy = py - cy, dz = pz - cz;
    return dx * dx + dy * dy + dz * dz;
  }

  const cx0 = ax + acx, cy0 = ay + acy, cz0 = az + acz;
  const cpx = px - cx0, cpy = py - cy0, cpz = pz - cz0;
  const d5 = abx * cpx + aby * cpy + abz * cpz;
  const d6 = acx * cpx + acy * cpy + acz * cpz;
  if (d6 >= 0 && d5 <= d6) {
    out.x = cx0; out.y = cy0; out.z = cz0;
    return cpx * cpx + cpy * cpy + cpz * cpz;
  }

  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    const cx = ax + w * acx, cy = ay + w * acy, cz = az + w * acz;
    out.x = cx; out.y = cy; out.z = cz;
    const dx = px - cx, dy = py - cy, dz = pz - cz;
    return dx * dx + dy * dy + dz * dz;
  }

  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    const cx = bx + w * (cx0 - bx), cy = by + w * (cy0 - by), cz = bz + w * (cz0 - bz);
    out.x = cx; out.y = cy; out.z = cz;
    const dx = px - cx, dy = py - cy, dz = pz - cz;
    return dx * dx + dy * dy + dz * dz;
  }

  const denom = 1.0 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  const cx = ax + abx * v + acx * w;
  const cy = ay + aby * v + acy * w;
  const cz = az + abz * v + acz * w;
  out.x = cx; out.y = cy; out.z = cz;
  const dx = px - cx, dy = py - cy, dz = pz - cz;
  return dx * dx + dy * dy + dz * dz;
}
