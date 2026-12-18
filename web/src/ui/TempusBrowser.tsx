import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trophy,
  User,
  Video,
  X,
} from 'lucide-react';
import { MAX_RUN_SLOTS } from '../engine/MasterClock';
import { RunMetadata } from '../engine/RunTrack';
import { SLOT_CSS_HEX } from '../render/GhostPlayer';
import {
  fetchConfig,
  fetchTempusActivity,
  fetchTempusLeaderboard,
  fetchTempusMapList,
  fetchTempusMapOverview,
  fetchTempusPlayerInfo,
  fetchTempusPlayerRecord,
  parseTempusPlayerId,
  patchConfig,
  searchTempusPlayersAndMaps,
  TempusActivityRecord,
  TempusLeaderboardRecord,
  TempusMapEntry,
  TempusMapOverview,
  TempusPlayerInfo,
} from './api';
import { formatRunTime } from './JumpHud';
import { RunAge } from './RunAge';

export interface RosterSelectionItem {
  id: number;
  label: string;
}

export interface FailedTempusRecord {
  id: number;
  label: string;
  reason: string;
}

export interface ApplyRosterResult {
  loadedCount: number;
  failed: FailedTempusRecord[];
}

interface StagedRecord {
  id: number;
  label: string;
  mapName: string;
}

interface TempusBrowserProps {
  initialMapName?: string | null;
  loadedMetas: (RunMetadata | null)[];
  failedRecords: Record<number, FailedTempusRecord>;
  isBusy: boolean;
  onApplyRoster: (items: RosterSelectionItem[]) => Promise<ApplyRosterResult>;
  onLaunchQuickPair: (recordA: number, recordB: number) => Promise<void>;
}

interface ZoneOption {
  type: 'map' | 'course' | 'bonus';
  index: number;
  label: string;
}

interface RecentWrEntry {
  key: string;
  recordId: number;
  playerName: string;
  mapName: string;
  classId: 3 | 4;
  duration: number;
  date?: number | null;
  zoneType: 'map' | 'course' | 'bonus';
  zoneIndex: number;
  zoneLabel: string;
  hasDemoHint: boolean | null;
  raw: TempusActivityRecord;
}

function normalizeZoneType(raw: string): 'map' | 'course' | 'bonus' {
  if (raw === 'course' || raw === 'bonus') return raw;
  return 'map';
}

function formatZoneLabel(type: 'map' | 'course' | 'bonus', index: number): string {
  if (type === 'course') return `Course ${index}`;
  if (type === 'bonus') return `Bonus ${index}`;
  return 'Map';
}

function formatZoneShort(type: 'map' | 'course' | 'bonus', index: number): string {
  if (type === 'course') return `C${index}`;
  if (type === 'bonus') return `B${index}`;
  return 'Map';
}

export function collectTopDemoRecords(
  records: TempusLeaderboardRecord[],
  count: number,
  existingIds: Set<number>,
  remainingSlots: number,
): { toAdd: TempusLeaderboardRecord[]; skippedNoDemo: number; alreadyStaged: number } {
  const toAdd: TempusLeaderboardRecord[] = [];
  let skippedNoDemo = 0;
  let alreadyStaged = 0;
  let seenWithDemo = 0;

  for (const rec of records) {
    if (seenWithDemo >= count) break;
    if (!rec.demo_info?.id) {
      skippedNoDemo += 1;
      continue;
    }
    seenWithDemo += 1;
    if (existingIds.has(rec.id)) {
      alreadyStaged += 1;
      continue;
    }
    if (toAdd.length >= remainingSlots) break;
    toAdd.push(rec);
  }

  return { toAdd, skippedNoDemo, alreadyStaged };
}

export const TempusBrowser: React.FC<TempusBrowserProps> = ({
  initialMapName,
  loadedMetas,
  failedRecords,
  isBusy,
  onApplyRoster,
  onLaunchQuickPair,
}) => {
  // Saved personal Tempus profile
  const [myPlayerId, setMyPlayerId] = useState<number | null>(null);
  const [myPlayerName, setMyPlayerName] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileInput, setProfileInput] = useState('');
  const [profileSearching, setProfileSearching] = useState(false);
  const [profileMatches, setProfileMatches] = useState<TempusPlayerInfo[]>([]);
  const [profileError, setProfileError] = useState<string | null>(null);

  // Map list & search
  const [allMaps, setAllMaps] = useState<TempusMapEntry[]>([]);
  const [mapQuery, setMapQuery] = useState('');
  const [mapDropdownOpen, setMapDropdownOpen] = useState(false);
  const [selectedMap, setSelectedMap] = useState<string>(initialMapName || 'jump_beef');

  // Map overview, zones, class, leaderboard
  const [overview, setOverview] = useState<TempusMapOverview | null>(null);
  const [selectedClass, setSelectedClass] = useState<3 | 4>(3);
  const [selectedZone, setSelectedZone] = useState<ZoneOption>({
    type: 'map',
    index: 1,
    label: 'Map',
  });
  const [records, setRecords] = useState<TempusLeaderboardRecord[]>([]);
  const [totalCompletions, setTotalCompletions] = useState<number | null>(null);
  const [boardStartRank, setBoardStartRank] = useState<number>(1);
  const [nextStartRank, setNextStartRank] = useState<number>(51);
  const [hasMoreRecords, setHasMoreRecords] = useState<boolean>(false);
  const [loadingBoard, setLoadingBoard] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [boardError, setBoardError] = useState<string | null>(null);
  const [rankJumpInput, setRankJumpInput] = useState('');
  const [playerFilter, setPlayerFilter] = useState('');
  const [lookupRecord, setLookupRecord] = useState<TempusLeaderboardRecord | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // Recent WRs live feed
  const [activityOpen, setActivityOpen] = useState(true);
  const [activityItems, setActivityItems] = useState<RecentWrEntry[]>([]);
  const [activityLoading, setActivityLoading] = useState(false);
  const [activityError, setActivityError] = useState<string | null>(null);
  const [activityZoneFilter, setActivityZoneFilter] = useState<'all' | 'map' | 'course' | 'bonus'>('all');
  const [activityClassFilter, setActivityClassFilter] = useState<'all' | 3 | 4>('all');
  const [stagingWrId, setStagingWrId] = useState<number | null>(null);
  const [activityNotice, setActivityNotice] = useState<string | null>(null);

  // One-click Top-N staging feedback
  const [topStageBusy, setTopStageBusy] = useState<number | null>(null);
  const [topStageNote, setTopStageNote] = useState<string | null>(null);
  const pendingZoneRef = useRef<{ map: string; zone: ZoneOption } | null>(null);

  // Saved user's PB on current map + zone + class
  const [myPb, setMyPb] = useState<TempusLeaderboardRecord | null>(null);
  const [now, setNow] = useState(Date.now);

  // One clock for the whole board, ticking each second only for fresh runs.
  useEffect(() => {
    const newestRecord = records.reduce((latest, r) => Math.max(latest, r.date ?? 0),
      Math.max(myPb?.date ?? 0, lookupRecord?.date ?? 0));
    const newest = activityItems.reduce((latest, item) => Math.max(latest, item.date ?? 0), newestRecord);
    if (!newest) return;
    let timer: number;
    function tick() {
      const current = Date.now();
      setNow(current);
      const age = current - newest * 1000;
      timer = window.setTimeout(tick, age >= -60000 && age < 60000 ? 1000 : 60000);
    }
    tick();
    return () => window.clearTimeout(timer);
  }, [records, myPb, lookupRecord, activityItems]);
  const [loadingMyPb, setLoadingMyPb] = useState(false);

  // Multi-select staged roster (up to MAX_RUN_SLOTS = 100!)
  // Pre-seeded with currently loaded Tempus runs on the selected map
  const [staged, setStaged] = useState<StagedRecord[]>(() =>
    loadedMetas
      .filter((m): m is RunMetadata => m !== null && m.recordId !== null)
      .map((m) => ({
        id: m.recordId!,
        label: `${m.playerName} (${formatRunTime(m.durationSeconds)})`,
        mapName: m.mapName,
      })),
  );

  const loadedRecordIds = useMemo(() => {
    const map = new Map<number, number>();
    loadedMetas.forEach((m, idx) => {
      if (m?.recordId) map.set(m.recordId, idx);
    });
    return map;
  }, [loadedMetas]);

  const loadRecentWrs = useCallback(async () => {
    setActivityLoading(true);
    setActivityError(null);
    setActivityNotice(null);
    try {
      const data = await fetchTempusActivity();
      const mapList = (rawList: TempusActivityRecord[] | undefined, fallbackType: 'map' | 'course' | 'bonus') =>
        (rawList ?? [])
          .filter((item) => item?.record_info && item?.map_info && item?.player_info)
          .map((item): RecentWrEntry => {
            const zType = normalizeZoneType(item.zone_info?.type ?? fallbackType);
            const zIndex = Math.max(1, item.zone_info?.zoneindex ?? 1);
            const classId: 3 | 4 = item.record_info.class === 4 ? 4 : 3;
            const hasDemoHint =
              item.record_info.demo_info === undefined
                ? null
                : Boolean(item.record_info.demo_info?.id);
            return {
              key: `${zType}-${item.record_info.id}`,
              recordId: item.record_info.id,
              playerName: item.player_info.name,
              mapName: item.map_info.name,
              classId,
              duration: item.record_info.duration,
              date: item.record_info.date ?? null,
              zoneType: zType,
              zoneIndex: zIndex,
              zoneLabel: formatZoneLabel(zType, zIndex),
              hasDemoHint,
              raw: item,
            };
          });

      const merged = [
        ...mapList(data.map_wrs, 'map'),
        ...mapList(data.course_wrs, 'course'),
        ...mapList(data.bonus_wrs, 'bonus'),
      ];
      merged.sort((a, b) => (b.date ?? 0) - (a.date ?? 0));
      setActivityItems(merged);
    } catch (err) {
      setActivityError(err instanceof Error ? err.message : String(err));
    } finally {
      setActivityLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchConfig()
      .then((res) => {
        setMyPlayerId(res.config.tempusPlayerId);
        setMyPlayerName(res.config.tempusPlayerName);
      })
      .catch(() => {});

    fetchTempusMapList()
      .then((list) => setAllMaps(list))
      .catch((err) => setBoardError(err instanceof Error ? err.message : String(err)));

    void loadRecentWrs();
  }, [loadRecentWrs]);

  useEffect(() => {
    if (!selectedMap) return;
    let cancelled = false;
    const pending = pendingZoneRef.current;
    if (pending && pending.map === selectedMap) {
      pendingZoneRef.current = null;
      setSelectedZone(pending.zone);
    } else {
      setSelectedZone({ type: 'map', index: 1, label: 'Map' });
    }
    fetchTempusMapOverview(selectedMap)
      .then((ov) => {
        if (!cancelled) setOverview(ov);
      })
      .catch(() => {
        if (!cancelled) setOverview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedMap]);

  const zoneOptions = useMemo<ZoneOption[]>(() => {
    const opts: ZoneOption[] = [{ type: 'map', index: 1, label: 'Map' }];
    const counts = overview?.zone_counts;
    if (counts) {
      for (let i = 1; i <= (counts.course ?? 0); i++) {
        opts.push({ type: 'course', index: i, label: `Course ${i}` });
      }
      for (let i = 1; i <= (counts.bonus ?? 0); i++) {
        opts.push({ type: 'bonus', index: i, label: `Bonus ${i}` });
      }
    }
    return opts;
  }, [overview]);

  const loadLeaderboardPage = async (startRank: number, limit: number, append: boolean) => {
    if (!selectedMap) return;
    if (append) setLoadingMore(true);
    else {
      setLoadingBoard(true);
      setBoardError(null);
      setLookupRecord(null);
      setLookupError(null);
    }

    try {
      const res = await fetchTempusLeaderboard(
        selectedMap,
        selectedZone.type,
        selectedZone.index,
        limit,
        startRank,
      );
      const list = (selectedClass === 3 ? res.results.soldier : res.results.demoman) || [];
      const total =
        selectedClass === 3
          ? (res.completion_info?.soldier ?? null)
          : (res.completion_info?.demoman ?? null);

      setTotalCompletions(total);
      if (append) {
        setRecords((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          const merged = [...prev];
          for (const item of list) {
            if (!seen.has(item.id)) {
              seen.add(item.id);
              merged.push(item);
            }
          }
          return merged;
        });
      } else {
        setBoardStartRank(startRank);
        setRecords(list);
      }

      const computedNext = startRank + list.length;
      setNextStartRank(computedNext);
      const moreAvailable =
        list.length >= limit && (total === null || computedNext <= total);
      setHasMoreRecords(moreAvailable);
    } catch (err) {
      if (!append) setRecords([]);
      setBoardError(err instanceof Error ? err.message : String(err));
    } finally {
      if (append) setLoadingMore(false);
      else setLoadingBoard(false);
    }
  };

  useEffect(() => {
    if (!selectedMap) return;
    let cancelled = false;
    setLoadingBoard(true);
    setBoardError(null);
    setBoardStartRank(1);
    setNextStartRank(51);
    setHasMoreRecords(false);
    setRankJumpInput('');
    setPlayerFilter('');
    setLookupRecord(null);
    setLookupError(null);

    fetchTempusLeaderboard(selectedMap, selectedZone.type, selectedZone.index, 50, 1)
      .then((res) => {
        if (cancelled) return;
        const list = (selectedClass === 3 ? res.results.soldier : res.results.demoman) || [];
        const total =
          selectedClass === 3
            ? (res.completion_info?.soldier ?? null)
            : (res.completion_info?.demoman ?? null);
        setRecords(list);
        setTotalCompletions(total);
        const next = 1 + list.length;
        setNextStartRank(next);
        setHasMoreRecords(list.length >= 50 && (total === null || next <= total));
      })
      .catch((err) => {
        if (!cancelled) {
          setRecords([]);
          setBoardError(err instanceof Error ? err.message : String(err));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingBoard(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedMap, selectedZone, selectedClass]);

  const handleRankJump = (e: React.FormEvent) => {
    e.preventDefault();
    const target = Number.parseInt(rankJumpInput.trim(), 10);
    if (!Number.isFinite(target) || target < 1) return;
    const clamped =
      totalCompletions !== null ? Math.min(target, Math.max(1, totalCompletions)) : target;
    void loadLeaderboardPage(clamped, 50, false);
  };

  const handleLookupPlayerOnMap = async () => {
    const q = playerFilter.trim();
    if (!q || !selectedMap) return;
    setLookupBusy(true);
    setLookupError(null);
    setLookupRecord(null);
    try {
      const numericId = parseTempusPlayerId(q);
      let playerId: number | null = numericId;
      let matchedName = q;
      if (!playerId) {
        const sr = await searchTempusPlayersAndMaps(q);
        if (sr.players.length > 0) {
          playerId = sr.players[0].id;
          matchedName = sr.players[0].name;
        }
      }
      if (!playerId) {
        setLookupError(`No Tempus player found for "${q}"`);
        return;
      }
      const recRes = await fetchTempusPlayerRecord(
        selectedMap,
        selectedZone.type,
        selectedZone.index,
        playerId,
        selectedClass,
      );
      if (recRes?.result) {
        setLookupRecord(recRes.result);
      } else {
        setLookupError(`${matchedName} has no ${selectedClass === 3 ? 'Soldier' : 'Demoman'} run on this zone`);
      }
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : String(err));
    } finally {
      setLookupBusy(false);
    }
  };

  const visibleRecords = useMemo(() => {
    const q = playerFilter.trim().toLowerCase();
    if (!q) return records;
    return records.filter((r) => r.name.toLowerCase().includes(q));
  }, [records, playerFilter]);

  useEffect(() => {
    if (!myPlayerId || !selectedMap) {
      setMyPb(null);
      return;
    }
    let cancelled = false;
    setLoadingMyPb(true);

    fetchTempusPlayerRecord(
      selectedMap,
      selectedZone.type,
      selectedZone.index,
      myPlayerId,
      selectedClass,
    )
      .then((res) => {
        if (!cancelled) setMyPb(res?.result ?? null);
      })
      .catch(() => {
        if (!cancelled) setMyPb(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingMyPb(false);
      });

    return () => {
      cancelled = true;
    };
  }, [myPlayerId, selectedMap, selectedZone, selectedClass]);

  const filteredMaps = useMemo(() => {
    const q = mapQuery.trim().toLowerCase();
    if (!q) return allMaps.slice(0, 40);
    const starts: TempusMapEntry[] = [];
    const contains: TempusMapEntry[] = [];
    for (const m of allMaps) {
      const lower = m.name.toLowerCase();
      if (lower.startsWith(q)) starts.push(m);
      else if (lower.includes(q)) contains.push(m);
      if (starts.length + contains.length >= 40) break;
    }
    return [...starts, ...contains].slice(0, 40);
  }, [allMaps, mapQuery]);

  const savePlayerProfile = async (id: number, name: string) => {
    setMyPlayerId(id);
    setMyPlayerName(name);
    setEditingProfile(false);
    setProfileInput('');
    setProfileMatches([]);
    setProfileError(null);
    await patchConfig({ tempusPlayerId: id, tempusPlayerName: name }).catch(() => {});
  };

  const clearPlayerProfile = async () => {
    setMyPlayerId(null);
    setMyPlayerName(null);
    setMyPb(null);
    await patchConfig({ tempusPlayerId: null, tempusPlayerName: null }).catch(() => {});
  };

  const handleProfileLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const raw = profileInput.trim();
    if (!raw) return;
    setProfileError(null);
    setProfileSearching(true);
    setProfileMatches([]);

    try {
      const numericId = parseTempusPlayerId(raw);
      if (numericId) {
        const info = await fetchTempusPlayerInfo(numericId);
        await savePlayerProfile(info.id, info.name);
      } else {
        const search = await searchTempusPlayersAndMaps(raw);
        if (search.players.length === 1) {
          await savePlayerProfile(search.players[0].id, search.players[0].name);
        } else if (search.players.length > 1) {
          setProfileMatches(search.players.slice(0, 8));
        } else {
          setProfileError(`No Tempus player found matching "${raw}"`);
        }
      }
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : String(err));
    } finally {
      setProfileSearching(false);
    }
  };

  const formatRecordLabel = (r: TempusLeaderboardRecord, rankOverride?: number) => {
    const rk = rankOverride ?? r.rank;
    return `${rk ? `#${rk} ` : ''}${r.name} (${formatRunTime(r.duration)})`;
  };

  /**
   * Toggles a record in/out of the staged multi-run roster WITHOUT closing the modal.
   * If switching to a different map, starts a fresh roster for the new map automatically.
   */
  const toggleStagedRecord = (rec: TempusLeaderboardRecord, rankOverride?: number) => {
    setStaged((prev) => {
      const existsIdx = prev.findIndex((s) => s.id === rec.id);
      if (existsIdx >= 0) {
        return prev.filter((s) => s.id !== rec.id);
      }
      // Keep only records belonging to the currently browsed map so maps never mix
      const sameMap = prev.filter((s) => s.mapName === selectedMap);
      if (sameMap.length >= MAX_RUN_SLOTS) {
        return sameMap;
      }
      return [
        ...sameMap,
        {
          id: rec.id,
          label: formatRecordLabel(rec, rankOverride),
          mapName: selectedMap,
        },
      ];
    });
  };

  const stagedOnCurrentMap = useMemo(
    () => staged.filter((s) => s.mapName === selectedMap),
    [staged, selectedMap],
  );

  const filteredActivity = useMemo(() => {
    return activityItems.filter((item) => {
      if (activityZoneFilter !== 'all' && item.zoneType !== activityZoneFilter) return false;
      if (activityClassFilter !== 'all' && item.classId !== activityClassFilter) return false;
      return true;
    });
  }, [activityItems, activityZoneFilter, activityClassFilter]);

  const jumpToWr = (item: RecentWrEntry) => {
    const zoneOpt: ZoneOption = {
      type: item.zoneType,
      index: item.zoneIndex,
      label: item.zoneLabel,
    };
    setActivityNotice(null);
    setSelectedClass(item.classId);
    if (item.mapName === selectedMap) {
      setSelectedZone(zoneOpt);
    } else {
      pendingZoneRef.current = { map: item.mapName, zone: zoneOpt };
      setSelectedMap(item.mapName);
    }
  };

  const stageWrRun = async (item: RecentWrEntry) => {
    setActivityNotice(null);
    if (item.hasDemoHint === false) {
      setActivityNotice(`No STV demo available for ${item.playerName} on ${item.mapName}.`);
      return;
    }

    setStagingWrId(item.recordId);
    try {
      let demoId = item.raw.record_info.demo_info?.id ?? null;
      let rank: number | undefined = 1;
      if (!demoId) {
        const res = await fetchTempusLeaderboard(
          item.mapName,
          item.zoneType,
          item.zoneIndex,
          5,
          1,
        );
        const list = (item.classId === 3 ? res.results.soldier : res.results.demoman) || [];
        const match = list.find((r) => r.id === item.recordId) ?? list[0];
        if (!match || !match.demo_info?.id) {
          setActivityNotice(`No STV demo found for ${item.playerName} on ${item.mapName} (${item.zoneLabel}).`);
          return;
        }
        demoId = match.demo_info.id;
        rank = match.rank ?? 1;
      }

      if (!demoId) return;
      const zoneOpt: ZoneOption = {
        type: item.zoneType,
        index: item.zoneIndex,
        label: item.zoneLabel,
      };
      setSelectedClass(item.classId);
      if (item.mapName === selectedMap) {
        setSelectedZone(zoneOpt);
      } else {
        pendingZoneRef.current = { map: item.mapName, zone: zoneOpt };
        setSelectedMap(item.mapName);
      }

      const label = `${rank ? `#${rank} ` : ''}${item.playerName} (${formatRunTime(item.duration)})`;
      setStaged((prev) => {
        const sameMap = prev.filter((s) => s.mapName === item.mapName);
        if (sameMap.some((s) => s.id === item.recordId)) return sameMap;
        if (sameMap.length >= MAX_RUN_SLOTS) return sameMap;
        return [...sameMap, { id: item.recordId, label, mapName: item.mapName }];
      });
      setActivityNotice(`Staged ${item.playerName} on ${item.mapName} (${item.zoneLabel}).`);
    } catch (err) {
      setActivityNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setStagingWrId(null);
    }
  };

  useEffect(() => {
    setTopStageNote(null);
  }, [selectedMap, selectedZone, selectedClass]);

  const handleStageTopN = async (count: 5 | 10 | 20) => {
    if (!selectedMap || isBusy || topStageBusy !== null) return;
    setTopStageBusy(count);
    setTopStageNote(null);
    try {
      let sourceRecords = records;
      if (boardStartRank !== 1 || records.length < Math.min(50, count * 2)) {
        const res = await fetchTempusLeaderboard(
          selectedMap,
          selectedZone.type,
          selectedZone.index,
          50,
          1,
        );
        sourceRecords = (selectedClass === 3 ? res.results.soldier : res.results.demoman) || [];
      }

      const existingIds = new Set(stagedOnCurrentMap.map((s) => s.id));
      const remaining = Math.max(0, MAX_RUN_SLOTS - stagedOnCurrentMap.length);
      const { toAdd, skippedNoDemo, alreadyStaged } = collectTopDemoRecords(
        sourceRecords,
        count,
        existingIds,
        remaining,
      );

      if (toAdd.length === 0) {
        if (remaining === 0) {
          setTopStageNote(`Roster full (${MAX_RUN_SLOTS} max).`);
        } else if (alreadyStaged > 0) {
          setTopStageNote(`Top ${count} already staged.`);
        } else {
          setTopStageNote(`No demos found in top ${count}.`);
        }
        return;
      }

      setStaged((prev) => {
        const sameMap = prev.filter((s) => s.mapName === selectedMap);
        const seen = new Set(sameMap.map((s) => s.id));
        const next = [...sameMap];
        for (const rec of toAdd) {
          if (seen.has(rec.id) || next.length >= MAX_RUN_SLOTS) continue;
          seen.add(rec.id);
          next.push({
            id: rec.id,
            label: formatRecordLabel(rec, rec.rank),
            mapName: selectedMap,
          });
        }
        return next;
      });

      const classLabel = selectedClass === 3 ? 'Soldier' : 'Demo';
      const skipNote = skippedNoDemo > 0 ? ` (${skippedNoDemo} w/o demo skipped)` : '';
      const dupNote = alreadyStaged > 0 ? `, ${alreadyStaged} already staged` : '';
      setTopStageNote(`+${toAdd.length} ${classLabel} runs staged${dupNote}${skipNote}`);
    } catch (err) {
      setTopStageNote(err instanceof Error ? err.message : String(err));
    } finally {
      setTopStageBusy(null);
    }
  };

  const wrRecord = records[0] ?? null;
  const myPbHasDemo = Boolean(myPb?.demo_info?.id);
  const soldierTier = overview?.tier_info?.['3'];
  const demoTier = overview?.tier_info?.['4'];

  return (
    <div className="flex flex-col gap-3">
      {/* Personal Tempus ID Bar */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2">
        {!editingProfile && myPlayerId ? (
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <User className="h-3.5 w-3.5 text-sky-400" />
              <span className="text-zinc-400">Your Tempus Profile:</span>
              <span className="font-semibold text-zinc-100">
                {myPlayerName || `Player #${myPlayerId}`}
              </span>
              <span className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
                ID {myPlayerId}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setProfileInput(String(myPlayerId));
                  setEditingProfile(true);
                }}
                className="rounded px-2 py-0.5 text-[11px] text-zinc-300 hover:bg-zinc-800"
              >
                Change
              </button>
              <button
                type="button"
                onClick={clearPlayerProfile}
                className="rounded px-1.5 py-0.5 text-[11px] text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2">
            <form onSubmit={handleProfileLookup} className="flex flex-wrap items-center gap-2">
              <User className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <input
                type="text"
                value={profileInput}
                onChange={(e) => setProfileInput(e.target.value)}
                placeholder="Your Tempus ID, tempus2.xyz/players/... URL, or player name"
                className="min-w-[220px] flex-1 rounded border border-zinc-700 bg-zinc-950 px-2.5 py-1 text-xs text-zinc-100 placeholder-zinc-500 focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={profileSearching || !profileInput.trim()}
                className="flex items-center gap-1 rounded bg-sky-500 px-2.5 py-1 text-xs font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-50"
              >
                {profileSearching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Check className="h-3.5 w-3.5" />
                )}
                Set My ID
              </button>
              {editingProfile && (
                <button
                  type="button"
                  onClick={() => {
                    setEditingProfile(false);
                    setProfileMatches([]);
                    setProfileError(null);
                  }}
                  className="rounded px-2 py-1 text-xs text-zinc-400 hover:bg-zinc-800"
                >
                  Cancel
                </button>
              )}
            </form>
            {profileError && <div className="text-[11px] text-rose-300">{profileError}</div>}
            {profileMatches.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-1">
                <span className="text-[11px] text-zinc-400 self-center">Pick player:</span>
                {profileMatches.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => savePlayerProfile(p.id, p.name)}
                    className="rounded border border-zinc-700 bg-zinc-950 px-2 py-0.5 text-[11px] text-zinc-200 hover:border-sky-500 hover:text-sky-300"
                  >
                    {p.name} <span className="text-zinc-500">#{p.id}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Recent WRs Live Feed */}
      <div className="tempus-wr-panel">
        <div className="tempus-wr-head">
          <button
            type="button"
            onClick={() => setActivityOpen((prev) => !prev)}
            className="tempus-wr-toggle"
            aria-expanded={activityOpen}
          >
            <span className="tempus-wr-beacon" aria-hidden="true" />
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            <span>Recent WRs</span>
            <span className="tempus-wr-count">
              {filteredActivity.length}
            </span>
            {activityOpen ? (
              <ChevronUp className="h-3.5 w-3.5 text-zinc-400" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-zinc-400" />
            )}
          </button>

          <div className="tempus-wr-controls">
            {activityOpen && (
              <>
                <div className="tempus-wr-pills" role="group" aria-label="Filter recent WRs by zone">
                  {(['all', 'map', 'course', 'bonus'] as const).map((z) => (
                    <button
                      key={z}
                      type="button"
                      onClick={() => setActivityZoneFilter(z)}
                      className={`tempus-wr-pill ${activityZoneFilter === z ? 'is-active' : ''}`}
                    >
                      {z === 'all' ? 'All' : z === 'map' ? 'Map' : z === 'course' ? 'Course' : 'Bonus'}
                    </button>
                  ))}
                </div>
                <div className="tempus-wr-pills" role="group" aria-label="Filter recent WRs by class">
                  {([
                    ['all', 'All'],
                    [3, 'Soldier'],
                    [4, 'Demo'],
                  ] as const).map(([val, label]) => (
                    <button
                      key={String(val)}
                      type="button"
                      onClick={() => setActivityClassFilter(val)}
                      className={`tempus-wr-pill ${activityClassFilter === val ? 'is-active' : ''}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </>
            )}
            <button
              type="button"
              onClick={() => void loadRecentWrs()}
              disabled={activityLoading}
              title="Refresh recent Tempus WRs"
              className="tempus-wr-refresh"
            >
              <RefreshCw className={`h-3 w-3 ${activityLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {activityOpen && (
          <>
            {activityNotice && (
              <div className="tempus-wr-notice">{activityNotice}</div>
            )}
            {activityError ? (
              <div className="px-3 py-2 text-[11px] text-rose-300">{activityError}</div>
            ) : activityLoading && activityItems.length === 0 ? (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-amber-400" />
                Loading recent world records...
              </div>
            ) : filteredActivity.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-zinc-500">
                No recent WRs match the current filter.
              </div>
            ) : (
              <div className="tempus-wr-list">
                {filteredActivity.slice(0, 20).map((item) => {
                  const isAlreadyStaged = staged.some(
                    (s) => s.id === item.recordId && s.mapName === item.mapName,
                  );
                  const isStaging = stagingWrId === item.recordId;
                  return (
                    <div key={item.key} className="tempus-wr-row">
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span
                          className={`tempus-wr-zone is-${item.zoneType}`}
                          title={item.zoneLabel}
                        >
                          {formatZoneShort(item.zoneType, item.zoneIndex)}
                        </span>
                        <span
                          className={`tempus-wr-class is-${item.classId === 3 ? 'soldier' : 'demo'}`}
                        >
                          {item.classId === 3 ? 'Soldier' : 'Demo'}
                        </span>
                        <span className="truncate font-semibold text-zinc-100">
                          {item.playerName}
                        </span>
                        <span className="text-zinc-600">·</span>
                        <button
                          type="button"
                          onClick={() => jumpToWr(item)}
                          title={`Jump to ${item.mapName} (${item.zoneLabel})`}
                          className="truncate font-mono text-[11px] text-amber-300/90 hover:text-amber-200 hover:underline"
                        >
                          {item.mapName}
                        </button>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        <div className="hidden items-center gap-2 sm:flex">
                          <RunAge date={item.date} now={now} />
                        </div>
                        <span className="font-mono text-[11px] text-zinc-200 tabular-nums">
                          {formatRunTime(item.duration)}
                        </span>
                        <button
                          type="button"
                          onClick={() => jumpToWr(item)}
                          title={`Open ${item.mapName} (${item.zoneLabel}) leaderboard`}
                          className="tempus-wr-action"
                        >
                          <ExternalLink className="h-3 w-3" />
                          <span>Open</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy || isStaging || item.hasDemoHint === false || isAlreadyStaged}
                          onClick={() => void stageWrRun(item)}
                          title={
                            isAlreadyStaged
                              ? 'Already staged'
                              : item.hasDemoHint === false
                                ? 'No STV demo available'
                                : `Stage ${item.playerName}'s WR run`
                          }
                          className={`tempus-wr-stage ${isAlreadyStaged ? 'is-staged' : ''}`}
                        >
                          {isStaging ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : isAlreadyStaged ? (
                            <Check className="h-3 w-3" />
                          ) : (
                            <Plus className="h-3 w-3" />
                          )}
                          <span>{isAlreadyStaged ? 'Staged' : 'Stage'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Map Search + Class + Zone Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
          <input
            type="text"
            value={mapDropdownOpen ? mapQuery : selectedMap}
            onFocus={() => {
              setMapQuery('');
              setMapDropdownOpen(true);
            }}
            onBlur={() => setTimeout(() => setMapDropdownOpen(false), 160)}
            onChange={(e) => {
              setMapQuery(e.target.value);
              setMapDropdownOpen(true);
            }}
            placeholder="Search 795 Tempus maps (e.g. jump_beef, canyon)..."
            className="w-full rounded-md border border-zinc-700 bg-zinc-900 py-1.5 pl-8 pr-3 text-xs font-medium text-zinc-100 placeholder-zinc-500 focus:border-amber-500 focus:outline-none"
          />
          {mapDropdownOpen && (
            <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-56 overflow-y-auto rounded-lg border border-zinc-700 bg-zinc-950 py-1 shadow-2xl">
              {filteredMaps.length === 0 ? (
                <div className="px-3 py-2 text-xs text-zinc-500">No matching maps</div>
              ) : (
                filteredMaps.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onMouseDown={() => {
                      setSelectedMap(m.name);
                      setMapQuery('');
                      setMapDropdownOpen(false);
                    }}
                    className={`flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-zinc-800 ${
                      m.name === selectedMap ? 'text-amber-400 font-semibold' : 'text-zinc-200'
                    }`}
                  >
                    <span>{m.name}</span>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        <div className="flex items-center rounded-md border border-zinc-800 bg-zinc-900 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setSelectedClass(3)}
            className={`rounded px-2.5 py-1 font-medium transition ${
              selectedClass === 3
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Soldier{soldierTier ? ` T${soldierTier}` : ''}
          </button>
          <button
            type="button"
            onClick={() => setSelectedClass(4)}
            className={`rounded px-2.5 py-1 font-medium transition ${
              selectedClass === 4
                ? 'bg-amber-500 text-zinc-950 font-semibold'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            Demo{demoTier ? ` T${demoTier}` : ''}
          </button>
        </div>

        <select
          value={`${selectedZone.type}:${selectedZone.index}`}
          onChange={(e) => {
            const [t, i] = e.target.value.split(':');
            const found = zoneOptions.find((z) => z.type === t && z.index === Number(i));
            if (found) setSelectedZone(found);
          }}
          className="rounded-md border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-200 focus:border-amber-500 focus:outline-none"
        >
          {zoneOptions.map((z) => (
            <option key={`${z.type}:${z.index}`} value={`${z.type}:${z.index}`}>
              {z.label}
            </option>
          ))}
        </select>
      </div>

      {/* Pinned "Your PB" Card */}
      {myPlayerId && (
        <div className="rounded-lg border border-sky-500/30 bg-sky-950/25 px-3 py-2 text-xs">
          {loadingMyPb ? (
            <div className="flex items-center gap-2 text-sky-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Looking up your PB on {selectedMap}...</span>
            </div>
          ) : myPb ? (
            (() => {
              const pbStagedIdx = stagedOnCurrentMap.findIndex((s) => s.id === myPb.id);
              const pbSelected = pbStagedIdx >= 0;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 tabular-nums">
                    <Sparkles className="h-3.5 w-3.5 text-sky-400" />
                    <span className="font-semibold text-sky-200">Your PB:</span>
                    <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono font-bold text-sky-300">
                      #{myPb.rank ?? '?'}
                      {totalCompletions ? ` / ${totalCompletions}` : ''}
                    </span>
                    <span className="font-mono font-semibold text-zinc-100">
                      {formatRunTime(myPb.duration)}
                    </span>
                    <RunAge date={myPb.date} now={now}/>
                    {wrRecord && myPb.duration > wrRecord.duration && (
                      <span className="font-mono text-[11px] text-zinc-400">
                        (+{(myPb.duration - wrRecord.duration).toFixed(2)}s vs WR)
                      </span>
                    )}
                    {!myPbHasDemo && (
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] text-zinc-400">
                        No STV demo
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={
                        !myPbHasDemo ||
                        isBusy ||
                        (!pbSelected && stagedOnCurrentMap.length >= MAX_RUN_SLOTS)
                      }
                      onClick={() => toggleStagedRecord(myPb)}
                      style={
                        pbSelected
                          ? { backgroundColor: SLOT_CSS_HEX[pbStagedIdx % SLOT_CSS_HEX.length] }
                          : undefined
                      }
                      className={`flex items-center gap-1 rounded px-2.5 py-0.5 text-[11px] font-semibold transition disabled:opacity-35 ${
                        pbSelected
                          ? 'text-zinc-950'
                          : 'bg-sky-500/20 text-sky-300 hover:bg-sky-500/35'
                      }`}
                    >
                      {pbSelected ? (
                        <>
                          <Check className="h-3 w-3" /> Selected #{pbStagedIdx + 1}
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" /> Add PB
                        </>
                      )}
                    </button>

                    {wrRecord && wrRecord.demo_info?.id && myPbHasDemo && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onLaunchQuickPair(wrRecord.id, myPb.id)}
                        className="flex items-center gap-1 rounded bg-emerald-500 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50"
                      >
                        <Play className="h-3 w-3" /> WR vs Me
                      </button>
                    )}
                  </div>
                </div>
              );
            })()
          ) : (
            <div className="text-zinc-400">
              No {selectedClass === 3 ? 'Soldier' : 'Demoman'} completion found for{' '}
              <span className="text-zinc-200">{myPlayerName || `#${myPlayerId}`}</span> on{' '}
              {selectedMap} ({selectedZone.label}).
            </div>
          )}
        </div>
      )}

      {/* Leaderboard and player lookup */}
      <div className="overflow-hidden rounded-lg border border-zinc-800 bg-zinc-900/40">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 bg-zinc-900/80 px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
          <div className="flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            <span>
              {selectedMap} · {selectedZone.label} ({selectedClass === 3 ? 'Soldier' : 'Demoman'})
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="tempus-top-stage-group" role="group" aria-label="Quick stage top runs">
              <Layers className="h-3 w-3 text-amber-400/80" />
              {([5, 10, 20] as const).map((n) => (
                <button
                  key={n}
                  type="button"
                  disabled={isBusy || loadingBoard || topStageBusy !== null}
                  onClick={() => void handleStageTopN(n)}
                  title={`Stage top ${n} ${selectedClass === 3 ? 'Soldier' : 'Demoman'} runs with demos`}
                  className="tempus-top-stage-btn"
                >
                  {topStageBusy === n ? (
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                  ) : (
                    `Top ${n}`
                  )}
                </button>
              ))}
            </div>
            <span className="font-mono text-[10px] text-zinc-500">
              {records.length > 0
                ? `#${boardStartRank}–${boardStartRank + records.length - 1}`
                : '0 runs'}
              {totalCompletions !== null ? ` / ${totalCompletions.toLocaleString()} completions` : ''}
              {` · Select up to ${MAX_RUN_SLOTS}`}
            </span>
          </div>
        </div>
        {topStageNote && (
          <div className="tempus-top-stage-note">{topStageNote}</div>
        )}

        {/* Player Filter + Direct Tempus Lookup + Jump-to-Rank Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 bg-zinc-950/60 px-3 py-1.5 text-xs">
          <div className="flex flex-1 min-w-[180px] items-center gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-zinc-500" />
              <input
                type="text"
                value={playerFilter}
                onChange={(e) => {
                  setPlayerFilter(e.target.value);
                  setLookupRecord(null);
                  setLookupError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && playerFilter.trim()) {
                    e.preventDefault();
                    void handleLookupPlayerOnMap();
                  }
                }}
                placeholder="Filter loaded players or press Enter to search Tempus..."
                className="w-full rounded border border-zinc-800 bg-zinc-900 py-1 pl-7 pr-2 text-[11px] text-zinc-100 placeholder-zinc-500 focus:border-amber-500/60 focus:outline-none"
              />
            </div>
            {playerFilter.trim() && (
              <button
                type="button"
                disabled={lookupBusy}
                onClick={handleLookupPlayerOnMap}
                className="shrink-0 rounded border border-sky-500/40 bg-sky-500/15 px-2 py-1 text-[10px] font-semibold text-sky-300 hover:bg-sky-500/25 disabled:opacity-40"
              >
                {lookupBusy ? 'Searching...' : 'Find on Tempus'}
              </button>
            )}
          </div>

          <form onSubmit={handleRankJump} className="flex items-center gap-1">
            {boardStartRank > 1 && (
              <button
                type="button"
                onClick={() => void loadLeaderboardPage(1, 50, false)}
                className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-1 text-[10px] font-mono text-zinc-300 hover:bg-zinc-800"
              >
                #1
              </button>
            )}
            <input
              type="number"
              min={1}
              max={totalCompletions ?? 999999}
              value={rankJumpInput}
              onChange={(e) => setRankJumpInput(e.target.value)}
              placeholder="Jump rank #"
              className="w-24 rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100 placeholder-zinc-500 focus:border-amber-500/60 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!rankJumpInput.trim() || loadingBoard}
              className="rounded bg-zinc-800 px-2 py-1 text-[10px] font-semibold text-zinc-200 hover:bg-zinc-700 disabled:opacity-40"
            >
              Go
            </button>
          </form>
        </div>

        {/* Direct Tempus player lookup result (finds any rank, e.g. #3842!) */}
        {lookupError && (
          <div className="border-b border-zinc-800/80 bg-rose-950/20 px-3 py-1.5 text-[11px] text-rose-300">
            {lookupError}
          </div>
        )}
        {lookupRecord && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-500/30 bg-sky-950/30 px-3 py-1.5 text-xs">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                #{lookupRecord.rank ?? '?'}
              </span>
              <span className="truncate font-semibold text-zinc-100">
                {lookupRecord.name || lookupRecord.player_info?.name}
              </span>
              <span className="font-mono text-[11px] text-zinc-300 tabular-nums">
                {formatRunTime(lookupRecord.duration)}
              </span>
              <RunAge date={lookupRecord.date} now={now}/>
              {!lookupRecord.demo_info?.id && (
                <span className="rounded bg-zinc-800 px-1 py-0.5 text-[9px] text-zinc-500">
                  no demo
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={
                !lookupRecord.demo_info?.id ||
                isBusy ||
                (!stagedOnCurrentMap.some((s) => s.id === lookupRecord.id) &&
                  stagedOnCurrentMap.length >= MAX_RUN_SLOTS)
              }
              onClick={() => toggleStagedRecord(lookupRecord, lookupRecord.rank)}
              className="flex items-center gap-1 rounded bg-sky-500 px-2.5 py-0.5 text-[11px] font-semibold text-zinc-950 hover:bg-sky-400 disabled:opacity-35"
            >
              {stagedOnCurrentMap.some((s) => s.id === lookupRecord.id) ? (
                <>
                  <Check className="h-3 w-3" /> Selected
                </>
              ) : (
                <>
                  <Plus className="h-3 w-3" /> Select
                </>
              )}
            </button>
          </div>
        )}

        {boardError && <div className="p-3 text-xs text-rose-300">{boardError}</div>}

        {loadingBoard ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-zinc-400">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading leaderboard...
          </div>
        ) : visibleRecords.length === 0 ? (
          <div className="py-6 text-center text-xs text-zinc-500">
            {playerFilter.trim()
              ? `No loaded runner matches "${playerFilter.trim()}" — click "Find on Tempus" or load more ranks below.`
              : 'No records found for this zone/class.'}
          </div>
        ) : (
          <div className="max-h-64 divide-y divide-zinc-800/60 overflow-y-auto">
            {visibleRecords.map((rec, idx) => {
              const rank = rec.rank ?? boardStartRank + idx;
              const hasDemo = Boolean(rec.demo_info?.id);
              const stagedIdx = stagedOnCurrentMap.findIndex((s) => s.id === rec.id);
              const isSelected = stagedIdx >= 0;
              const isInViewer = loadedRecordIds.has(rec.id);
              const failedInfo = failedRecords[rec.id];
              const isMe =
                myPlayerId !== null &&
                (rec.user_id === myPlayerId || rec.player_info?.id === myPlayerId);
              const atCap = !isSelected && stagedOnCurrentMap.length >= MAX_RUN_SLOTS;

              return (
                <div
                  key={rec.id}
                  title={failedInfo ? `Demo download failed: ${failedInfo.reason}` : undefined}
                  className={`flex items-center justify-between gap-2 px-3 py-1.5 text-xs transition hover:bg-zinc-800/50 ${
                    failedInfo
                      ? 'bg-rose-950/35'
                      : isSelected
                        ? 'bg-zinc-800/65'
                        : isMe
                          ? 'bg-sky-950/30'
                          : ''
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={`w-7 shrink-0 font-mono text-[11px] font-bold tabular-nums ${
                        rank === 1
                          ? 'text-amber-400'
                          : rank === 2
                            ? 'text-zinc-300'
                            : rank === 3
                              ? 'text-amber-600'
                              : 'text-zinc-500'
                      }`}
                    >
                      #{rank}
                    </span>
                    <span className={`truncate font-medium ${failedInfo ? 'text-rose-200' : 'text-zinc-100'}`}>
                      {rec.name}
                    </span>
                    {failedInfo && (
                      <span
                        title={failedInfo.reason}
                        className="inline-flex shrink-0 items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-rose-300"
                      >
                        <AlertTriangle className="h-2.5 w-2.5" />
                        demo failed
                      </span>
                    )}
                    {isInViewer && (
                      <span className="shrink-0 rounded border border-emerald-500/30 bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-300">
                        loaded
                      </span>
                    )}
                    {!hasDemo && (
                      <span className="shrink-0 rounded bg-zinc-800 px-1 py-0.5 text-[9px] text-zinc-500">
                        no demo
                      </span>
                    )}
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <div className="mr-1 flex flex-col-reverse items-end sm:flex-row sm:items-center sm:gap-4">
                      <RunAge date={rec.date} now={now}/>
                      <span className="text-right font-mono text-[11px] text-zinc-200 tabular-nums sm:w-[9ch]">
                        {formatRunTime(rec.duration)}
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={!hasDemo || isBusy || atCap}
                      title={
                        isSelected
                          ? 'Click to deselect'
                          : atCap
                            ? `Maximum ${MAX_RUN_SLOTS} runs selected`
                            : 'Select this run (stays open so you can pick more)'
                      }
                      onClick={() => toggleStagedRecord(rec, rank)}
                      style={
                        isSelected
                          ? { backgroundColor: SLOT_CSS_HEX[stagedIdx % SLOT_CSS_HEX.length] }
                          : undefined
                      }
                      className={`flex min-w-[78px] items-center justify-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition disabled:opacity-30 ${
                        isSelected
                          ? 'text-zinc-950'
                          : 'bg-zinc-800 text-zinc-200 hover:bg-zinc-700'
                      }`}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-3 w-3" /> Slot {stagedIdx + 1}
                        </>
                      ) : (
                        <>
                          <Plus className="h-3 w-3" /> Select
                        </>
                      )}
                    </button>

                    {myPb && myPbHasDemo && myPb.id !== rec.id && (
                      <button
                        type="button"
                        disabled={!hasDemo || isBusy}
                        title={`Instantly compare #${rank} ${rec.name} vs Your PB`}
                        onClick={() => onLaunchQuickPair(rec.id, myPb.id)}
                        className="flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/35 disabled:opacity-30"
                      >
                        <Video className="h-3 w-3" /> vs Me
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Pagination / Load More Footer */}
        {!loadingBoard && hasMoreRecords && (
          <div className="flex items-center justify-between gap-2 border-t border-zinc-800 bg-zinc-900/70 px-3 py-2 text-[11px]">
            <span className="font-mono text-zinc-400">
              Loaded {records.length} runs (up to #{nextStartRank - 1}
              {totalCompletions !== null ? ` of ${totalCompletions.toLocaleString()}` : ''})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadLeaderboardPage(nextStartRank, 50, true)}
                className="inline-flex items-center gap-1.5 rounded border border-zinc-700 bg-zinc-800 px-2.5 py-1 font-semibold text-zinc-100 hover:bg-zinc-700 disabled:opacity-40"
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3 w-3 animate-spin" /> Loading...
                  </>
                ) : (
                  <>Load +50 More</>
                )}
              </button>
              <button
                type="button"
                disabled={loadingMore}
                onClick={() => void loadLeaderboardPage(nextStartRank, 100, true)}
                className="rounded border border-zinc-700/80 bg-zinc-900 px-2 py-1 font-medium text-zinc-300 hover:bg-zinc-800 disabled:opacity-40"
              >
                +100
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Multi-Slot Staged Roster Bar */}
      {(() => {
        const stagedFailed = stagedOnCurrentMap.filter((item) => Boolean(failedRecords[item.id]));
        const readyCount = stagedOnCurrentMap.length - stagedFailed.length;
        return (
          <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/80 px-3 py-2 text-xs">
            {stagedFailed.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-rose-500/40 bg-rose-950/50 px-2.5 py-1.5 text-[11px] text-rose-200">
                <div className="flex min-w-0 items-center gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                  <span className="truncate">
                    Unavailable demo ({stagedFailed.length}):{' '}
                    <b>{stagedFailed.map((f) => f.label).join(', ')}</b> — will be skipped automatically, or remove now.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setStaged((prev) => prev.filter((s) => !failedRecords[s.id]))
                  }
                  className="shrink-0 rounded border border-rose-400/50 bg-rose-500/20 px-2 py-0.5 text-[10px] font-semibold text-rose-100 hover:bg-rose-500/35"
                >
                  Remove Failed ({stagedFailed.length})
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex max-h-24 flex-wrap items-center gap-1.5 overflow-y-auto text-[11px]">
                {stagedOnCurrentMap.length === 0 ? (
                  <span className="text-zinc-500">
                    Click <b>+ Select</b> on up to {MAX_RUN_SLOTS} leaderboard runs to build your race lineup
                  </span>
                ) : (
                  stagedOnCurrentMap.map((item, idx) => {
                    const color = SLOT_CSS_HEX[idx % SLOT_CSS_HEX.length];
                    const failed = failedRecords[item.id];
                    return (
                      <span
                        key={item.id}
                        title={failed ? `Failed: ${failed.reason}` : item.label}
                        style={failed ? undefined : { borderColor: `${color}66` }}
                        className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 ${
                          failed
                            ? 'border-rose-500/70 bg-rose-950/60 text-rose-200'
                            : 'bg-zinc-950/80 text-zinc-200'
                        }`}
                      >
                        {failed ? (
                          <AlertTriangle className="h-3 w-3 shrink-0 text-rose-400" />
                        ) : (
                          <span
                            className="inline-flex h-3.5 w-3.5 items-center justify-center rounded text-[9px] font-black text-zinc-950"
                            style={{ backgroundColor: color }}
                          >
                            {idx + 1}
                          </span>
                        )}
                        <span className={`max-w-[140px] truncate ${failed ? 'line-through decoration-rose-400/80' : ''}`}>
                          {item.label}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setStaged((prev) => prev.filter((s) => s.id !== item.id))
                          }
                          className={failed ? 'text-rose-300 hover:text-white' : 'text-zinc-500 hover:text-rose-300'}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    );
                  })
                )}
              </div>

              <div className="flex shrink-0 items-center gap-2">
                {stagedOnCurrentMap.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setStaged((prev) => prev.filter((s) => s.mapName !== selectedMap))
                    }
                    className="rounded px-2 py-1 text-[11px] text-zinc-400 hover:bg-zinc-800"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  disabled={isBusy || stagedOnCurrentMap.length === 0}
                  onClick={() =>
                    onApplyRoster(
                      stagedOnCurrentMap.map((s) => ({ id: s.id, label: s.label })),
                    )
                  }
                  className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-amber-400 disabled:opacity-40"
                >
                  <Play className="h-3.5 w-3.5" />
                  {stagedFailed.length > 0 && readyCount > 0
                    ? `Load Available (${readyCount}/${stagedOnCurrentMap.length})`
                    : `Load Selected (${stagedOnCurrentMap.length})`}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
