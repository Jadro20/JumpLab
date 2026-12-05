import { BspCollider, createRayHit, TRI_COLLIDE } from './BspCollider';
import type { DroneSection, DroneV3Tuning } from './DroneV3';
import { V3_PLAYER_CLEARANCE } from './DroneV3';

type Point = [number, number, number];

export interface DroneRouteGuide {
  tuning: DroneV3Tuning[];
  speed: Float32Array;
  center: Point[];
}

const diag = Math.SQRT1_2;
const axes: Point[] = [[0, 1, 0], [1, 0, 0], [0, 0, 1], [diag, 0, diag], [diag, 0, -diag]];

/** Survey a single continuous stretch of replay before choosing shots. A lone wall or
 * floor leaves room to move away. Opposing surfaces bound the clearance achievable here. */
export function surveyDroneRoute(
  collider: BspCollider | null, base: DroneV3Tuning, sections: DroneSection[],
  ticks: Int32Array, rate: number, start: number, end: number,
  x: Float32Array, y: Float32Array, z: Float32Array,
): DroneRouteGuide {
  const count = end - start + 1;
  const travel = new Float64Array(count);
  const room = new Float32Array(count);
  const speed = new Float32Array(count);
  const tuning: DroneV3Tuning[] = [];
  const center: Point[] = [];
  const hit = createRayHit();

  for (let i = 0; i < count; i++) {
    const k = start + i;
    if (i > 0) {
      travel[i] = travel[i - 1] + Math.hypot(x[k] - x[k - 1], y[k] - y[k - 1], z[k] - z[k - 1]);
    }
    let radius = base.wallBuffer;
    const point: Point = [x[k], y[k], z[k]];
    if (collider?.nodeCount) {
      for (const [dx, dy, dz] of axes) {
        if (!collider.raycast(x[k], y[k], z[k], dx, dy, dz, 2 * radius, TRI_COLLIDE, hit)) continue;
        const first = hit.t;
        if (!collider.raycast(x[k], y[k], z[k], -dx, -dy, -dz, 2 * radius - first, TRI_COLLIDE, hit)) continue;
        radius = (first + hit.t) / 2;
        const shift = Math.max(-40, Math.min(40, (first - hit.t) / 2));
        point[0] = x[k] + dx * shift;
        point[1] = y[k] + dy * shift;
        point[2] = z[k] + dz * shift;
      }
    }
    center.push(point);
    room[i] = Math.max(32, radius);
  }

  let lo = 0, hi = 0, sectionIndex = 0;
  for (let i = 0; i < count; i++) {
    const tick = ticks[start + i];
    while (lo < i && ticks[start + lo + 1] < tick - rate * 0.2) lo++;
    while (hi + 1 < count && ticks[start + hi] < tick + rate * 0.2) hi++;
    speed[i] = (travel[hi] - travel[lo]) * rate / Math.max(1, ticks[start + hi] - ticks[start + lo]);
    // Soften the entry and exit of a duct.
    const buffer = (room[lo] + 2 * room[i] + room[hi]) / 4;
    while (sectionIndex < sections.length && sections[sectionIndex].end <= tick) sectionIndex++;
    const section = sections[sectionIndex];
    let scale = 1;
    if (section && tick >= section.start) {
      const fade = Math.min(rate * 0.35, (section.end - section.start) / 2);
      const t = Math.min(1, (tick - section.start) / fade, (section.end - tick) / fade);
      scale += (section.scale - 1) * t * t * (3 - 2 * t);
    }
    const near = Math.max(V3_PLAYER_CLEARANCE + 8, base.near * scale);
    tuning.push(scale === 1 && buffer === base.wallBuffer ? base : {
      ...base, near, far: Math.max(near + 10, base.far * scale), wallBuffer: buffer,
    });
  }
  return { tuning, speed, center };
}
