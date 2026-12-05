/**
 * Spec-compliant zero-dependency WebM (EBML / Matroska v4) muxer for WebCodecs
 * VideoEncoder (VP9 / AV1) + optional AudioEncoder (Opus) output.
 *
 * Writes explicit Matroska `Colour` (0x55B0) metadata (MatrixCoefficients,
 * Primaries, TransferCharacteristics, Range) plus `SeekHead` and `Cues` so
 * YouTube, VLC, Windows Media Player, Premiere, and DaVinci Resolve decode
 * exact BT.709 / sRGB colors and seek instantaneously.
 */

export interface WebmColorMetadata {
  /** Matroska MatrixCoefficients: 1=BT.709, 5=BT.470BG, 6=SMPTE170M, 0=RGB */
  matrixCoefficients: number;
  /** Matroska Primaries: 1=BT.709, 5=BT.470BG, 6=SMPTE170M */
  primaries: number;
  /** Matroska TransferCharacteristics: 1=BT.709, 6=SMPTE170M, 13=IEC61966-2-1 (sRGB) */
  transferCharacteristics: number;
  /** Matroska Range: 1=broadcast/limited (16-235), 2=full (0-255) */
  range: number;
}

export interface WebmVideoTrackConfig {
  codec: 'V_VP9' | 'V_AV1';
  width: number;
  height: number;
  fps: number;
  codecPrivate?: Uint8Array;
  color?: WebmColorMetadata;
}

export interface WebmAudioTrackConfig {
  codec: 'A_OPUS';
  sampleRate: number;
  channels: number;
  codecPrivate?: Uint8Array;
}

export interface WebmEncodedChunk {
  track: 1 | 2;
  /** Timestamp in milliseconds (integer >= 0) */
  timestampMs: number;
  isKey: boolean;
  data: Uint8Array;
}

/**
 * Maps a WebCodecs `VideoColorSpaceInit` (from `meta.decoderConfig.colorSpace`)
 * to Matroska `Colour` element integer values. Defaults to YouTube-standard BT.709.
 */
export function colorSpaceToWebmMetadata(
  cs?: VideoColorSpaceInit | null,
): WebmColorMetadata {
  let primaries = 1; // BT.709
  if (cs?.primaries === 'bt470bg') primaries = 5;
  else if (cs?.primaries === 'smpte170m') primaries = 6;
  else if (cs?.primaries === 'bt709') primaries = 1;

  let transferCharacteristics = 1; // BT.709
  if (cs?.transfer === 'iec61966-2-1') transferCharacteristics = 13; // sRGB
  else if (cs?.transfer === 'smpte170m') transferCharacteristics = 6;
  else if (cs?.transfer === 'bt709') transferCharacteristics = 1;

  let matrixCoefficients = 1; // BT.709
  if (cs?.matrix === 'rgb') matrixCoefficients = 0;
  else if (cs?.matrix === 'bt470bg') matrixCoefficients = 5;
  else if (cs?.matrix === 'smpte170m') matrixCoefficients = 6;
  else if (cs?.matrix === 'bt709') matrixCoefficients = 1;

  const range = cs?.fullRange === true ? 2 : 1;

  return {
    matrixCoefficients,
    primaries,
    transferCharacteristics,
    range,
  };
}

/**
 * Standard 19-byte RFC 7845 OpusHead header for WebM `CodecPrivate`.
 */
export function buildOpusHead(channels = 2, sampleRate = 48000, preSkip = 312): Uint8Array {
  const buf = new Uint8Array(19);
  const view = new DataView(buf.buffer);
  // "OpusHead"
  buf.set([0x4f, 0x70, 0x75, 0x73, 0x48, 0x65, 0x61, 0x64], 0);
  buf[8] = 1; // Version
  buf[9] = channels;
  view.setUint16(10, preSkip, true);
  view.setUint32(12, sampleRate, true);
  view.setInt16(16, 0, true); // Output gain
  buf[18] = 0; // Channel mapping family 0
  return buf;
}

// --- Low-level EBML encoding helpers ---

function encodeId(id: number): Uint8Array {
  if (id <= 0xff) return new Uint8Array([id]);
  if (id <= 0xffff) return new Uint8Array([(id >> 8) & 0xff, id & 0xff]);
  if (id <= 0xffffff) {
    return new Uint8Array([(id >> 16) & 0xff, (id >> 8) & 0xff, id & 0xff]);
  }
  return new Uint8Array([
    (id >>> 24) & 0xff,
    (id >>> 16) & 0xff,
    (id >>> 8) & 0xff,
    id & 0xff,
  ]);
}

function encodeVintSize(size: number, fixedWidth?: number): Uint8Array {
  if (fixedWidth === 8 || size >= 0x0fffffff) {
    const out = new Uint8Array(8);
    let n = BigInt(size);
    for (let i = 7; i >= 1; i--) {
      out[i] = Number(n & 0xffn);
      n >>= 8n;
    }
    out[0] = 0x01 | Number(n & 0x00n);
    return out;
  }
  if ((fixedWidth === undefined && size < 0x7f) || fixedWidth === 1) {
    return new Uint8Array([0x80 | size]);
  }
  if ((fixedWidth === undefined && size < 0x3fff) || fixedWidth === 2) {
    return new Uint8Array([0x40 | ((size >> 8) & 0x3f), size & 0xff]);
  }
  if ((fixedWidth === undefined && size < 0x1fffff) || fixedWidth === 3) {
    return new Uint8Array([
      0x20 | ((size >> 16) & 0x1f),
      (size >> 8) & 0xff,
      size & 0xff,
    ]);
  }
  return new Uint8Array([
    0x10 | ((size >>> 24) & 0x0f),
    (size >>> 16) & 0xff,
    (size >>> 8) & 0xff,
    size & 0xff,
  ]);
}

function encodeUintBytes(value: number): Uint8Array {
  if (value === 0) return new Uint8Array([0]);
  const bytes: number[] = [];
  let v = Math.floor(value);
  while (v > 0) {
    bytes.unshift(v & 0xff);
    v = Math.floor(v / 256);
  }
  return new Uint8Array(bytes);
}

function encodeFloat64Bytes(value: number): Uint8Array {
  const buf = new Uint8Array(8);
  new DataView(buf.buffer).setFloat64(0, value, false);
  return buf;
}

function encodeAscii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    out[i] = str.charCodeAt(i) & 0x7f;
  }
  return out;
}

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (const p of parts) total += p.byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.byteLength;
  }
  return out;
}

function ebmlElement(id: number, payload: Uint8Array, fixedSizeWidth?: number): Uint8Array {
  return concatBytes([encodeId(id), encodeVintSize(payload.byteLength, fixedSizeWidth), payload]);
}

function ebmlUint(id: number, value: number): Uint8Array {
  return ebmlElement(id, encodeUintBytes(value));
}

function ebmlFloat64(id: number, value: number): Uint8Array {
  return ebmlElement(id, encodeFloat64Bytes(value));
}

function ebmlString(id: number, value: string): Uint8Array {
  return ebmlElement(id, encodeAscii(value));
}

function ebmlMaster(id: number, children: Uint8Array[]): Uint8Array {
  return ebmlElement(id, concatBytes(children));
}

function buildSimpleBlock(
  trackNumber: 1 | 2,
  relativeTimeMs: number,
  isKey: boolean,
  data: Uint8Array,
): Uint8Array {
  const payloadLen = 4 + data.byteLength;
  const header = concatBytes([encodeId(0xa3), encodeVintSize(payloadLen)]);
  const out = new Uint8Array(header.byteLength + payloadLen);
  out.set(header, 0);
  const p = header.byteLength;
  out[p] = 0x80 | trackNumber;
  const clamped = Math.max(-32768, Math.min(32767, Math.round(relativeTimeMs)));
  out[p + 1] = (clamped >> 8) & 0xff;
  out[p + 2] = clamped & 0xff;
  out[p + 3] = isKey ? 0x80 : 0x00;
  out.set(data, p + 4);
  return out;
}

/**
 * Muxes video (+ optional Opus audio) chunks into a complete, seekable WebM v4 Blob.
 */
export function muxWebm(
  video: WebmVideoTrackConfig,
  audio: WebmAudioTrackConfig | null,
  chunks: WebmEncodedChunk[],
  totalDurationMs: number,
): Blob {
  // 1. EBML Header (DocTypeVersion 4 for Colour element support)
  const ebmlHeader = ebmlMaster(0x1a45dfa3, [
    ebmlUint(0x4286, 1), // EBMLVersion
    ebmlUint(0x42f7, 1), // EBMLReadVersion
    ebmlUint(0x42f2, 4), // EBMLMaxIDLength
    ebmlUint(0x42f3, 8), // EBMLMaxSizeLength
    ebmlString(0x4282, 'webm'), // DocType
    ebmlUint(0x4287, 4), // DocTypeVersion
    ebmlUint(0x4285, 2), // DocTypeReadVersion
  ]);

  // 2. Segment Info
  const safeDurationMs = Math.max(1, totalDurationMs);
  const infoEl = ebmlMaster(0x1549a966, [
    ebmlUint(0x2ad7b1, 1_000_000), // TimestampScale = 1ms
    ebmlString(0x4d80, 'SyncView Studio'), // MuxingApp
    ebmlString(0x5741, 'SyncView Studio'), // WritingApp
    ebmlFloat64(0x4489, safeDurationMs), // Duration
  ]);

  // 3. Tracks
  const color = video.color ?? {
    matrixCoefficients: 1,
    primaries: 1,
    transferCharacteristics: 1,
    range: 1,
  };
  const colourEl = ebmlMaster(0x55b0, [
    ebmlUint(0x55b1, color.matrixCoefficients),
    ebmlUint(0x55b9, color.range),
    ebmlUint(0x55ba, color.transferCharacteristics),
    ebmlUint(0x55bb, color.primaries),
  ]);
  const videoEl = ebmlMaster(0xe0, [
    ebmlUint(0xb0, video.width), // PixelWidth
    ebmlUint(0xba, video.height), // PixelHeight
    colourEl,
  ]);

  const videoTrackChildren: Uint8Array[] = [
    ebmlUint(0xd7, 1), // TrackNumber
    ebmlUint(0x73c5, 1), // TrackUID
    ebmlUint(0x83, 1), // TrackType = video
    ebmlUint(0x9c, 0), // FlagLacing = 0
    ebmlString(0x86, video.codec), // CodecID
    ebmlUint(0x23e383, Math.max(1, Math.round(1_000_000_000 / Math.max(1, video.fps)))), // DefaultDuration
    videoEl,
  ];
  if (video.codecPrivate && video.codecPrivate.byteLength > 0) {
    videoTrackChildren.push(ebmlElement(0x63a2, video.codecPrivate));
  }
  const trackEntries: Uint8Array[] = [ebmlMaster(0xae, videoTrackChildren)];

  if (audio) {
    const opusHead =
      audio.codecPrivate && audio.codecPrivate.byteLength >= 19
        ? audio.codecPrivate
        : buildOpusHead(audio.channels, audio.sampleRate, 312);
    const audioEl = ebmlMaster(0xe1, [
      ebmlFloat64(0xb5, audio.sampleRate), // SamplingFrequency
      ebmlUint(0x9f, audio.channels), // Channels
      ebmlUint(0x6264, 16), // BitDepth
    ]);
    trackEntries.push(
      ebmlMaster(0xae, [
        ebmlUint(0xd7, 2), // TrackNumber
        ebmlUint(0x73c5, 2), // TrackUID
        ebmlUint(0x83, 2), // TrackType = audio
        ebmlUint(0x9c, 0), // FlagLacing = 0
        ebmlString(0x86, audio.codec), // CodecID = A_OPUS
        ebmlUint(0x56aa, 6_500_000), // CodecDelay (6.5 ms)
        ebmlUint(0x56bb, 80_000_000), // SeekPreRoll (80 ms)
        ebmlElement(0x63a2, opusHead), // CodecPrivate
        audioEl,
      ]),
    );
  }
  const tracksEl = ebmlMaster(0x1654ae6b, trackEntries);

  // 4. Sort chunks chronologically (video keyframes first on timestamp tie)
  const sorted = [...chunks].sort((a, b) => {
    if (a.timestampMs !== b.timestampMs) return a.timestampMs - b.timestampMs;
    if (a.track !== b.track) return a.track - b.track;
    return Number(b.isKey) - Number(a.isKey);
  });

  // 5. Partition into Clusters (split on video keyframes or every 25s max)
  interface BuiltCluster {
    timecodeMs: number;
    hasVideoKey: boolean;
    parts: Uint8Array[];
    byteLength: number;
  }

  const clusters: BuiltCluster[] = [];
  let curBlocks: Uint8Array[] = [];
  let curStartMs = 0;
  let curHasKey = false;
  let curBlocksBytes = 0;

  const flushCluster = () => {
    if (curBlocks.length === 0) return;
    const tcEl = ebmlUint(0xe7, curStartMs);
    const bodyLen = tcEl.byteLength + curBlocksBytes;
    const header = concatBytes([encodeId(0x1f43b675), encodeVintSize(bodyLen)]);
    const parts = [header, tcEl, ...curBlocks];
    clusters.push({
      timecodeMs: curStartMs,
      hasVideoKey: curHasKey,
      parts,
      byteLength: header.byteLength + bodyLen,
    });
    curBlocks = [];
    curBlocksBytes = 0;
    curHasKey = false;
  };

  for (const ch of sorted) {
    const startNew =
      curBlocks.length === 0 ||
      (ch.track === 1 && ch.isKey && ch.timestampMs > curStartMs) ||
      ch.timestampMs - curStartMs >= 25_000;
    if (startNew && curBlocks.length > 0) {
      flushCluster();
    }
    if (curBlocks.length === 0) {
      curStartMs = Math.max(0, Math.round(ch.timestampMs));
    }
    if (ch.track === 1 && ch.isKey) {
      curHasKey = true;
    }
    const block = buildSimpleBlock(ch.track, ch.timestampMs - curStartMs, ch.isKey, ch.data);
    curBlocks.push(block);
    curBlocksBytes += block.byteLength;
  }
  flushCluster();

  // 6. Compute exact SeekHead + Info + Tracks + Clusters + Cues offsets (2-pass for exact SeekHead byte length)
  const buildSeekEntry = (targetId: number, posInSegment: number) =>
    ebmlMaster(0x4dbb, [
      ebmlElement(0x53ab, encodeId(targetId)), // SeekID
      ebmlUint(0x53ac, posInSegment), // SeekPosition
    ]);

  let seekHeadSize = 0;
  let seekHeadEl: Uint8Array = new Uint8Array(0);
  let cuesEl: Uint8Array = new Uint8Array(0);

  for (let pass = 0; pass < 3; pass++) {
    const infoPos = seekHeadSize;
    const tracksPos = infoPos + infoEl.byteLength;
    let cursor = tracksPos + tracksEl.byteLength;

    const cuePoints: Uint8Array[] = [];
    for (const c of clusters) {
      if (c.hasVideoKey) {
        cuePoints.push(
          ebmlMaster(0xbb, [
            ebmlUint(0xb3, c.timecodeMs), // CueTime
            ebmlMaster(0xb7, [
              ebmlUint(0xf7, 1), // CueTrack = 1 (video)
              ebmlUint(0xf1, cursor), // CueClusterPosition
            ]),
          ]),
        );
      }
      cursor += c.byteLength;
    }
    const cuesPos = cursor;
    cuesEl = cuePoints.length > 0 ? ebmlMaster(0x1c53bb6b, cuePoints) : new Uint8Array(0);

    const seeks: Uint8Array[] = [
      buildSeekEntry(0x1549a966, infoPos),
      buildSeekEntry(0x1654ae6b, tracksPos),
    ];
    if (cuesEl.byteLength > 0) {
      seeks.push(buildSeekEntry(0x1c53bb6b, cuesPos));
    }
    seekHeadEl = ebmlMaster(0x114d9b74, seeks);
    if (seekHeadEl.byteLength === seekHeadSize) break;
    seekHeadSize = seekHeadEl.byteLength;
  }

  let segmentBodyBytes =
    seekHeadEl.byteLength + infoEl.byteLength + tracksEl.byteLength + cuesEl.byteLength;
  for (const c of clusters) {
    segmentBodyBytes += c.byteLength;
  }

  const segmentHeader = concatBytes([encodeId(0x18538067), encodeVintSize(segmentBodyBytes, 8)]);

  const blobParts: BlobPart[] = [
    ebmlHeader as unknown as BlobPart,
    segmentHeader as unknown as BlobPart,
    seekHeadEl as unknown as BlobPart,
    infoEl as unknown as BlobPart,
    tracksEl as unknown as BlobPart,
  ];
  for (const c of clusters) {
    for (const part of c.parts) {
      blobParts.push(part as unknown as BlobPart);
    }
  }
  if (cuesEl.byteLength > 0) {
    blobParts.push(cuesEl as unknown as BlobPart);
  }

  return new Blob(blobParts, { type: 'video/webm' });
}
