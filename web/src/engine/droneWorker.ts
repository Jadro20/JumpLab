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

self.onmessage = (ev: MessageEvent<DroneWorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'buildCollider') {
      const t0 = performance.now();
      const collider = BspCollider.build(msg.input);
      const buildMs = performance.now() - t0;
      currentMapName = msg.mapName;
      currentCollider = collider;
      doorSource = msg.input.meshGroups.some(g => g.door !== undefined) ? msg.input : undefined;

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
      const openDoors = msg.config.version === 'v3' && doorSource ? crossedDoors(doorSource,msg.trackInput) : [];
      if (doorSource && openDoors.length) {
        collider = BspCollider.build({...doorSource, meshGroups: doorSource.meshGroups.filter(g=>g.door === undefined || !openDoors.includes(g.door))});
      }
      const plan = solveDroneTrack(msg.trackInput, collider, msg.config);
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
