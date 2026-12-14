import {
  BspCollider,
  BspColliderBuildInput,
  SerializedBspCollider,
} from './BspCollider';
import {
  DronePlanConfig,
  DroneTrackData,
  DroneTrackInput,
  solveDroneTrack,
} from './DroneCamera';
import { crossedDoors } from './ReplayDoors';
import { directRace, type DroneV4Settings, type RaceEntry } from './DroneRace';
import { isV4Foliage } from './DroneMotion';

export type DroneWorkerRequest =
  | {
      type: 'buildCollider';
      mapName: string;
      input: BspColliderBuildInput;
    }
  | {
      type: 'planDrone';
      requestId: number;
      cacheKey: string;
      mapName: string;
      trackInput: DroneTrackInput;
      config: DronePlanConfig;
      race?: { entries: RaceEntry[]; options: DroneV4Settings };
    };

export type DroneWorkerResponse =
  | {
      type: 'colliderReady';
      mapName: string;
      collider: SerializedBspCollider;
      buildMs: number;
    }
  | {
      type: 'dronePlanReady';
      requestId: number;
      cacheKey: string;
      plan: DroneTrackData;
    }
  | {
      type: 'error';
      requestId?: number;
      message: string;
    };

let currentMapName: string | null = null;
let currentCollider: BspCollider | null = null;
let doorSource: BspColliderBuildInput | undefined;
const filteredColliderCache = new Map<string, BspCollider>();

self.onmessage = (ev: MessageEvent<DroneWorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'buildCollider') {
      const t0 = performance.now();
      const collider = BspCollider.build(msg.input);
      const buildMs = performance.now() - t0;
      currentMapName = msg.mapName;
      currentCollider = collider;
      doorSource = msg.input.meshGroups.some(g => g.door !== undefined) ||
        msg.input.materials.some(isV4Foliage) ? msg.input : undefined;
      filteredColliderCache.clear();

      // Structured-clone (do not transfer) so the worker keeps its own collider for planning
      const resp: DroneWorkerResponse = {
        type: 'colliderReady',
        mapName: msg.mapName,
        collider: collider.serialize(),
        buildMs,
      };
      self.postMessage(resp);
    } else if (msg.type === 'planDrone') {
      if (currentMapName !== msg.mapName || !currentCollider) {
        const resp: DroneWorkerResponse = {
          type: 'error',
          requestId: msg.requestId,
          message: `Collider not ready for map ${msg.mapName}`,
        };
        self.postMessage(resp);
        return;
      }
      let collider = currentCollider;
      const source = doorSource;
      const v4 = msg.config.version === 'v4';
      const openDoors = (msg.config.version === 'v3' || v4) && source
        ? msg.race
          ? [...new Set(msg.race.entries.flatMap(r => crossedDoors(source, r.track)))]
          : crossedDoors(source, msg.trackInput)
        : [];
      openDoors.sort((a, b) => a - b);
      if (source && (openDoors.length || (v4 && source.materials.some(isV4Foliage)))) {
        const key = `${currentMapName}|${v4 ? 1 : 0}|${openDoors.join(',')}`;
        let cached = filteredColliderCache.get(key);
        if (!cached) {
          cached = BspCollider.build({ ...source, meshGroups: source.meshGroups.filter(g =>
            (g.door === undefined || !openDoors.includes(g.door)) &&
            (!v4 || !isV4Foliage(source.materials[g.materialId]))) });
          if (filteredColliderCache.size >= 6) {
            const oldest = filteredColliderCache.keys().next().value;
            if (oldest !== undefined) filteredColliderCache.delete(oldest);
          }
          filteredColliderCache.set(key, cached);
        }
        collider = cached;
      }
      const start = performance.now();
      const race = msg.race && directRace(msg.race.entries, msg.race.options, collider);
      const plan = solveDroneTrack(race?.input ?? msg.trackInput, collider, msg.config, race);
      if (race) plan.metrics.solveMs = performance.now() - start;
      if (openDoors.length) plan.openDoors = openDoors;

      const resp: DroneWorkerResponse = {
        type: 'dronePlanReady',
        requestId: msg.requestId,
        cacheKey: msg.cacheKey,
        plan,
      };
      // Zero-copy transfer of the solved track buffers back to the main thread
      const transfer: Transferable[] = [
        plan.ticks.buffer,
        plan.x.buffer,
        plan.y.buffer,
        plan.z.buffer,
        plan.yaw.buffer,
        plan.pitch.buffer,
        plan.roll.buffer,
        plan.fov.buffer,
        plan.segId.buffer,
      ];
      if (plan.pacedTicks) transfer.push(plan.pacedTicks.buffer);
      if (plan.smoothEdges) transfer.push(plan.smoothEdges.buffer);
      if (plan.flightCuts) transfer.push(plan.flightCuts.buffer);
      if (plan.focus) transfer.push(plan.focus.buffer);
      if (plan.cutTimes) transfer.push(plan.cutTimes.buffer);
      if (plan.partner) transfer.push(plan.partner.buffer);
      (self as unknown as Worker).postMessage(resp, transfer);
    }
  } catch (err) {
    const resp: DroneWorkerResponse = {
      type: 'error',
      requestId: msg.type === 'planDrone' ? msg.requestId : undefined,
      message: err instanceof Error ? err.message : String(err),
    };
    self.postMessage(resp);
  }
};
