import { BspCollider, BspColliderBuildInput, BspColliderGroupInfo, TRI_COLLIDE } from './BspCollider';
import type { DroneTrackInput } from './DroneCamera';
import { FLAG_DUCKING, isReplayCut } from './RunTrack';

export interface DroneBrushFaces {
  model: number;
  triangles: [number, number, number][];
  nonSolid?: boolean;
  softSightline?: boolean;
}

/** Match all three compiled vertices in their original winding, including for older map bundles. */
export function identifyDroneBrushGroups(input: Pick<BspColliderBuildInput, 'positions' | 'indices' | 'meshGroups'>, brushes: DroneBrushFaces[]) {
  if (!brushes.length) return input.meshGroups;
  const byX = new Map<number, Map<string, DroneBrushFaces[]>>();
  for (const brush of brushes) {
    const { triangles } = brush;
    for (let i = 0;i + 2 < triangles.length;i += 3) {
      const firstX = Math.fround(triangles[i][0]);
      const bucket = byX.get(firstX) ?? new Map<string, DroneBrushFaces[]>();
      const key = triangles.slice(i, i + 3).flatMap(([x, y, z]) => [Math.fround(x), Math.fround(z), Math.fround(-y)]).join(',');
      const owners = bucket.get(key) ?? [];
      owners.push(brush);
      bucket.set(key, owners);
      byX.set(firstX, bucket);
    }
  }
  const groups: BspColliderGroupInfo[] = [];
  const { positions, indices } = input;
  // Brush triangles follow world triangles in each compiled material bucket. Consume
  // matches once, from the end, so a coincident solid world face stays solid.
  for (let g = input.meshGroups.length - 1; g >= 0; g--) {
    const group = input.meshGroups[g];
    let current: BspColliderGroupInfo | undefined;
    for (let i = group.indexOffset + group.indexCount - 3; i >= group.indexOffset; i -= 3) {
      const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
      const bucket = byX.get(positions[a]);
      const brush = bucket?.get([positions[a], positions[a + 1], positions[a + 2], positions[b], positions[b + 1], positions[b + 2],
      positions[c], positions[c + 1], positions[c + 2]].join(','))?.pop();
      const door = brush?.nonSolid ? undefined : brush?.model;
      const nonSolid = !!brush?.nonSolid, softSightline = !!brush?.softSightline;
      if (!current || current.door !== door || current.nonSolid !== nonSolid || current.softSightline !== softSightline) {
        current = { materialId: group.materialId, indexOffset: i, indexCount: 0, door, nonSolid, softSightline };
        groups.push(current);
      }
      current.indexCount += 3;
      current.indexOffset = i;
    }
  }
  return groups.reverse();
}

export function crossedDoors(input: BspColliderBuildInput, track: DroneTrackInput): number[] {
  const byDoor = new Map<number, BspColliderGroupInfo[]>();
  for (const g of input.meshGroups) {
    if (g.door === undefined) continue;
    const groups = byDoor.get(g.door) ?? [];
    groups.push(g);
    byDoor.set(g.door, groups);
  }
  const crossed: number[] = [];
  for (const [id, meshGroups] of byDoor) {
    const mesh = BspCollider.build({ ...input, meshGroups });
    for (let i = 1;i < track.ticks.length;i++) {
      const j = i - 1;
      if (isReplayCut(track, track.tickRate, j, i)) continue;
      const x = track.originX[j], z = -track.originY[j];
      const y = track.originZ[j] + (track.flags[j] & FLAG_DUCKING ? 32 : 44);
      const dx = track.originX[i] - x, dz = -track.originY[i] - z;
      const dy = track.originZ[i] + (track.flags[i] & FLAG_DUCKING ? 32 : 44) - y;
      const length = Math.hypot(dx, dy, dz);
      if (length && mesh.anyHit(x, y, z, dx / length, dy / length, dz / length, length, TRI_COLLIDE)) {
        crossed.push(id);
        break;
      }
    }
  }
  return crossed;
}
