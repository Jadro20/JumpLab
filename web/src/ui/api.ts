import { RunMetadata, RunTrack } from '../engine/RunTrack';
import { MapBundleManifest } from '../render/BspScene';

export interface SseProgressEvent {
  stage: string;
  message: string;
  downloadedBytes?: number;
  totalBytes?: number;
  percent?: number;
}

export interface AppConfig {
  steamTf2Path: string | null;
  fastdlMirrors: string[];
  cacheDir: string;
  tempusPlayerId: number | null;
  tempusPlayerName: string | null;
  checkUpdates?: boolean;
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  releaseName: string | null;
  releaseUrl: string;
  downloadUrl: string | null;
  assetName: string | null;
  assetSizeBytes: number | null;
  publishedAt: string | null;
  highlights: string[];
  checkedAt: number | null;
  status: 'update-available' | 'up-to-date' | 'offline' | 'disabled' | string;
}

export interface CacheStats {
  cacheDir: string;
  totalBytes: number;
  cachedRuns: number;
  cachedMaps: number;
  cachedDemos: number;
}

export interface ConfigResponse {
  config: AppConfig;
  cacheStats: CacheStats;
}

export interface DemoPlayerSummary {
  entityId: number;
  userId: number;
  name: string;
  steamId: string;
  playerClass: string;
}

export interface DemoInspection {
  mapName: string;
  tickRate: number;
  totalTicks: number;
  durationSeconds: number;
  isPovDemo: boolean;
  clientName: string;
  players: DemoPlayerSummary[];
}

export interface LocalInspectResponse {
  demoKey: string;
  fileName: string;
  inspection: DemoInspection;
}

/**
 * Extracts a numeric Tempus record ID from either a raw ID (`8758401`)
 * or a Tempus2 URL (`https://tempus2.xyz/records/8758401`).
 */
export function parseTempusRecordId(input: string): number | null {
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const match = trimmed.match(/records\/(\d+)/i);
  if (match) {
    const n = Number(match[1]);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

export async function streamSsePost<TDone>(
  url: string,
  onProgress: (ev: SseProgressEvent) => void,
): Promise<TDone> {
  const resp = await fetch(url, { method: 'POST' });
  if (!resp.ok || !resp.body) {
    throw new Error(`Request failed (${resp.status}) for ${url}`);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: TDone | null = null;
  let errorMsg: string | null = null;

  const processBlock = (block: string) => {
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of block.split(/\r?\n/)) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    const rawData = dataLines.join('\n');
    try {
      const parsed = JSON.parse(rawData);
      if (eventName === 'progress') {
        onProgress(parsed as SseProgressEvent);
      } else if (eventName === 'done') {
        result = parsed as TDone;
      } else if (eventName === 'error') {
        errorMsg = parsed?.message ?? 'Unknown server error';
      }
    } catch {
      // Ignore malformed keepalive frames
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let sepIdx: number;
    while ((sepIdx = buffer.indexOf('\n\n')) !== -1) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      processBlock(block);
    }
  }

  if (buffer.trim().length > 0) {
    processBlock(buffer);
  }

  if (errorMsg) {
    throw new Error(errorMsg);
  }
  if (result === null) {
    throw new Error('Server stream ended without completion payload');
  }
  return result;
}

export async function prepareTempusRun(
  recordId: number,
  onProgress: (ev: SseProgressEvent) => void,
): Promise<RunMetadata> {
  return streamSsePost<RunMetadata>(`/api/runs/tempus/${recordId}`, onProgress);
}

export async function prepareMap(
  mapName: string,
  onProgress: (ev: SseProgressEvent) => void,
): Promise<MapBundleManifest> {
  return streamSsePost<MapBundleManifest>(
    `/api/maps/${encodeURIComponent(mapName)}/prepare`,
    onProgress,
  );
}

export async function fetchRunTrack(runId: string): Promise<RunTrack> {
  const resp = await fetch(`/api/runs/${encodeURIComponent(runId)}/track`);
  if (!resp.ok) {
    throw new Error(`Failed loading track ${runId} (${resp.status})`);
  }
  const buf = await resp.arrayBuffer();
  return RunTrack.decode(buf);
}

export async function listCachedRuns(): Promise<RunMetadata[]> {
  const resp = await fetch('/api/runs');
  if (!resp.ok) throw new Error('Could not read the local library.');
  return (await resp.json()) as RunMetadata[];
}

export async function inspectLocalDemoFile(file: File): Promise<LocalInspectResponse> {
  const form = new FormData();
  form.append('file', file, file.name);
  const resp = await fetch('/api/runs/local/inspect', { method: 'POST', body: form });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.error || `Failed inspecting ${file.name}`);
  }
  return (await resp.json()) as LocalInspectResponse;
}

export async function sliceLocalDemo(req: {
  demoKey: string;
  playerEntityId?: number;
  playerName?: string;
  steamId?: string;
  startTick?: number;
  endTick?: number;
}): Promise<RunMetadata> {
  const resp = await fetch('/api/runs/local', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(req),
  });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.error || 'Failed slicing local demo');
  }
  return (await resp.json()) as RunMetadata;
}

export async function uploadLocalBspFile(file: File): Promise<MapBundleManifest> {
  const form = new FormData();
  form.append('file', file, file.name);
  const resp = await fetch('/api/maps/upload', { method: 'POST', body: form });
  if (!resp.ok) {
    const err = await resp.json().catch(() => ({}));
    throw new Error(err.error || `Failed compiling ${file.name}`);
  }
  return (await resp.json()) as MapBundleManifest;
}

export async function fetchConfig(): Promise<ConfigResponse> {
  const resp = await fetch('/api/config');
  if (!resp.ok) throw new Error('Failed loading server config');
  return (await resp.json()) as ConfigResponse;
}

export async function patchConfig(patch: {
  steamTf2Path?: string | null;
  fastdlMirrors?: string[];
  cacheDir?: string;
  tempusPlayerId?: number | null;
  tempusPlayerName?: string | null;
  checkUpdates?: boolean;
}): Promise<ConfigResponse> {
  const resp = await fetch('/api/config', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  });
  if (!resp.ok) throw new Error('Failed saving server config');
  return (await resp.json()) as ConfigResponse;
}

export async function clearCache(scope: 'all' | 'runs' | 'maps' | 'demos'): Promise<CacheStats> {
  const resp = await fetch(`/api/cache?scope=${scope}`, { method: 'DELETE' });
  if (!resp.ok) throw new Error('Failed clearing cache');
  return (await resp.json()) as CacheStats;
}

// --- Tempus2 Browser API (via local CORS-free /api/tempus/* proxy) ---

export interface TempusMapEntry {
  id: number;
  name: string;
}

export interface TempusDemoRef {
  id: number;
  start_tick?: number;
  end_tick?: number;
  url?: string | null;
}

export interface TempusLeaderboardRecord {
  id: number;
  duration: number;
  /** Run timestamp in Unix seconds, including the fractional part. */
  date?: number | null;
  class: number;
  rank?: number;
  user_id?: number;
  name: string;
  steamid?: string;
  demo_info?: TempusDemoRef | null;
  player_info?: {
    id: number;
    name: string;
    steamid?: string;
  };
}

export interface TempusMapOverview {
  map_info: { id: number; name: string };
  tier_info?: Record<string, number>;
  zone_counts?: Record<string, number>;
}

export interface TempusLeaderboardResponse {
  tier_info?: Record<string, number>;
  completion_info?: { soldier?: number; demoman?: number };
  results: {
    soldier: TempusLeaderboardRecord[];
    demoman: TempusLeaderboardRecord[];
  };
}

export interface TempusPlayerRecordResponse {
  completion_info?: { soldier?: number; demoman?: number };
  result: TempusLeaderboardRecord | null;
}

export interface TempusPlayerInfo {
  id: number;
  name: string;
  steamid?: string;
}

export interface TempusSearchResponse {
  players: TempusPlayerInfo[];
  maps: TempusMapEntry[];
}

export interface TempusActivityRecord {
  record_info: {
    id: number;
    user_id: number;
    zone_id: number;
    duration: number;
    date?: number | null;
    server_id?: number;
    class: number;
    demo_info?: TempusDemoRef | null;
  };
  player_info: TempusPlayerInfo;
  map_info: TempusMapEntry;
  zone_info: {
    id: number;
    map_id: number;
    type: 'map' | 'course' | 'bonus' | string;
    zoneindex: number;
    custom_name?: string | null;
  };
}

export interface TempusActivityResponse {
  map_wrs?: TempusActivityRecord[];
  course_wrs?: TempusActivityRecord[];
  bonus_wrs?: TempusActivityRecord[];
}

/**
 * Extracts a numeric Tempus player ID from either a raw ID (`579826`)
 * or a Tempus2 player profile URL (`https://tempus2.xyz/players/579826`).
 */
export function parseTempusPlayerId(input: string): number | null {
  const trimmed = input.trim();
  if (/^\d+$/.test(trimmed)) {
    const n = Number(trimmed);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  const match = trimmed.match(/players\/(\d+)/i);
  if (match) {
    const n = Number(match[1]);
    return Number.isSafeInteger(n) && n > 0 ? n : null;
  }
  return null;
}

let cachedMapList: TempusMapEntry[] | null = null;

export async function fetchTempusMapList(): Promise<TempusMapEntry[]> {
  if (cachedMapList) return cachedMapList;
  const resp = await fetch('/api/tempus/maps/list');
  if (!resp.ok) throw new Error(`Failed loading Tempus map list (${resp.status})`);
  const list = (await resp.json()) as TempusMapEntry[];
  list.sort((a, b) => a.name.localeCompare(b.name));
  cachedMapList = list;
  return list;
}

export async function fetchTempusMapOverview(mapName: string): Promise<TempusMapOverview> {
  const resp = await fetch(`/api/tempus/maps/name/${encodeURIComponent(mapName)}/fullOverview2`);
  if (!resp.ok) throw new Error(`Failed loading overview for ${mapName}`);
  return (await resp.json()) as TempusMapOverview;
}

export async function fetchTempusLeaderboard(
  mapName: string,
  zoneType: string,
  zoneIndex: number,
  limit = 50,
  start = 1,
): Promise<TempusLeaderboardResponse> {
  const safeStart = Math.max(1, Math.floor(start));
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
  const resp = await fetch(
    `/api/tempus/maps/name/${encodeURIComponent(mapName)}/zones/typeindex/${encodeURIComponent(
      zoneType,
    )}/${zoneIndex}/records/list?limit=${safeLimit}&start=${safeStart}`,
  );
  if (!resp.ok) throw new Error(`Failed loading leaderboard for ${mapName}`);
  return (await resp.json()) as TempusLeaderboardResponse;
}

export async function fetchTempusPlayerRecord(
  mapName: string,
  zoneType: string,
  zoneIndex: number,
  playerId: number,
  classId: 3 | 4,
): Promise<TempusPlayerRecordResponse | null> {
  const resp = await fetch(
    `/api/tempus/maps/name/${encodeURIComponent(mapName)}/zones/typeindex/${encodeURIComponent(
      zoneType,
    )}/${zoneIndex}/records/player/${playerId}/${classId}`,
  );
  if (!resp.ok) return null;
  return (await resp.json()) as TempusPlayerRecordResponse;
}

export async function fetchTempusPlayerInfo(playerId: number): Promise<TempusPlayerInfo> {
  const resp = await fetch(`/api/tempus/players/id/${playerId}/info`);
  if (!resp.ok) throw new Error(`Tempus player #${playerId} not found`);
  return (await resp.json()) as TempusPlayerInfo;
}

export async function fetchUpdateInfo(force = false): Promise<UpdateInfo> {
  const resp = await fetch(force ? '/api/update?force=1' : '/api/update');
  if (!resp.ok) throw new Error(`Failed checking updates (${resp.status})`);
  return (await resp.json()) as UpdateInfo;
}

export async function searchTempusPlayersAndMaps(query: string): Promise<TempusSearchResponse> {
  const clean = query.trim();
  if (!clean) return { players: [], maps: [] };
  const resp = await fetch(`/api/tempus/search/playersAndMaps/${encodeURIComponent(clean)}`);
  if (!resp.ok) return { players: [], maps: [] };
  return (await resp.json()) as TempusSearchResponse;
}

export async function fetchTempusActivity(): Promise<TempusActivityResponse> {
  const resp = await fetch('/api/tempus/activity');
  if (!resp.ok) throw new Error(`Failed loading recent Tempus WRs (${resp.status})`);
  return (await resp.json()) as TempusActivityResponse;
}
