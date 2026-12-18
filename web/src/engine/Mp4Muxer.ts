/**
 * Lightweight zero-dependency ISO BMFF (MP4) muxer for WebCodecs
 * VideoEncoder (H.264 / AVC1) + optional AudioEncoder (AAC-LC / mp4a.40.2).
 *
 * Writes a standards-compliant `ftyp` + `moov` (with `avcC`, `nclx` BT.709 color
 * tags, optional `esds` AAC-LC config, and chunk offset tables) + `mdat` file
 * that plays cleanly in browsers, VLC, Windows Media Player, Discord, YouTube,
 * Premiere Pro, and DaVinci Resolve without needing ffmpeg.
 */

export interface Mp4ColorMetadata {
  /** ISO/IEC 23001-8 ColourPrimaries: 1=BT.709, 5=BT.470BG, 6=SMPTE170M */
  primaries: number;
  /** TransferCharacteristics: 1=BT.709, 6=SMPTE170M, 13=sRGB */
  transfer: number;
  /** MatrixCoefficients: 1=BT.709, 5=BT.470BG, 6=SMPTE170M, 0=RGB */
  matrix: number;
  /** Full range flag (0 = limited TV range, 1 = full 0-255) */
  fullRange: boolean;
}

export interface Mp4VideoConfig {
  width: number;
  height: number;
  fps: number;
  /** WebCodecs `meta.decoderConfig.description` (AVCDecoderConfigurationRecord) */
  avcC?: Uint8Array;
  color?: Mp4ColorMetadata;
}

export interface Mp4AudioConfig {
  sampleRate: number;
  channels: number;
  /** Optional raw AudioSpecificConfig bytes (otherwise synthesized for AAC-LC) */
  audioSpecificConfig?: Uint8Array;
}

export interface Mp4EncodedSample {
  timestampUs: number;
  durationUs: number;
  isKey: boolean;
  data: Uint8Array;
}

export function colorSpaceToMp4Metadata(
  cs?: VideoColorSpaceInit | null,
): Mp4ColorMetadata {
  let primaries = 1;
  if (cs?.primaries === 'bt470bg') primaries = 5;
  else if (cs?.primaries === 'smpte170m') primaries = 6;

  let transfer = 1;
  if (cs?.transfer === 'iec61966-2-1') transfer = 13;
  else if (cs?.transfer === 'smpte170m') transfer = 6;

  let matrix = 1;
  if (cs?.matrix === 'rgb') matrix = 0;
  else if (cs?.matrix === 'bt470bg') matrix = 5;
  else if (cs?.matrix === 'smpte170m') matrix = 6;

  return {
    primaries,
    transfer,
    matrix,
    fullRange: cs?.fullRange === true,
  };
}

// --- Binary helpers ---

function concatBytes(parts: Uint8Array[]): Uint8Array {
  let total = 0;
  for (let i = 0; i < parts.length; i++) total += parts[i].byteLength;
  const out = new Uint8Array(total);
  let off = 0;
  for (let i = 0; i < parts.length; i++) {
    out.set(parts[i], off);
    off += parts[i].byteLength;
  }
  return out;
}

function u8(...vals: number[]): Uint8Array {
  return new Uint8Array(vals);
}

function u16(v: number): Uint8Array {
  const b = new Uint8Array(2);
  new DataView(b.buffer).setUint16(0, v & 0xffff, false);
  return b;
}

function u24(v: number): Uint8Array {
  return new Uint8Array([(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff]);
}

function u32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setUint32(0, v >>> 0, false);
  return b;
}

function i32(v: number): Uint8Array {
  const b = new Uint8Array(4);
  new DataView(b.buffer).setInt32(0, v | 0, false);
  return b;
}

function ascii(str: string): Uint8Array {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) out[i] = str.charCodeAt(i) & 0x7f;
  return out;
}

function box(type: string, ...payload: Uint8Array[]): Uint8Array {
  const body = concatBytes(payload);
  return concatBytes([u32(body.byteLength + 8), ascii(type), body]);
}

function fullBox(type: string, version: number, flags: number, ...payload: Uint8Array[]): Uint8Array {
  return box(type, u8(version), u24(flags), ...payload);
}

function fixed16_16(v: number): Uint8Array {
  return u32(Math.round(v * 65536));
}

function identityMatrix(): Uint8Array {
  return concatBytes([
    fixed16_16(1), u32(0), u32(0),
    u32(0), fixed16_16(1), u32(0),
    u32(0), u32(0), u32(0x40000000),
  ]);
}

// --- H.264 Annex-B -> AVCC helpers ---

function splitAnnexBNals(data: Uint8Array): Uint8Array[] {
  const nals: Uint8Array[] = [];
  const starts: Array<{ pos: number; len: number }> = [];
  const n = data.byteLength;
  let i = 0;
  while (i < n - 3) {
    if (data[i] === 0 && data[i + 1] === 0) {
      if (data[i + 2] === 1) {
        starts.push({ pos: i, len: 3 });
        i += 3;
        continue;
      }
      if (i < n - 4 && data[i + 2] === 0 && data[i + 3] === 1) {
        starts.push({ pos: i, len: 4 });
        i += 4;
        continue;
      }
    }
    i++;
  }
  if (starts.length === 0) return [data];
  for (let s = 0; s < starts.length; s++) {
    const start = starts[s].pos + starts[s].len;
    const end = s + 1 < starts.length ? starts[s + 1].pos : n;
    if (end > start) nals.push(data.subarray(start, end));
  }
  return nals;
}

function isAnnexB(data: Uint8Array): boolean {
  if (data.byteLength < 4) return false;
  return (
    (data[0] === 0 && data[1] === 0 && data[2] === 1) ||
    (data[0] === 0 && data[1] === 0 && data[2] === 0 && data[3] === 1)
  );
}

/**
 * Ensures an H.264 sample is encoded in AVCC length-prefixed format.
 * Extracts SPS/PPS NALs if present (used as fallback when `decoderConfig.description` is missing).
 */
function normalizeAvcSample(
  data: Uint8Array,
  extractedSps: Uint8Array[],
  extractedPps: Uint8Array[],
): Uint8Array {
  if (!isAnnexB(data)) return data;
  const nals = splitAnnexBNals(data);
  const outParts: Uint8Array[] = [];
  for (const nal of nals) {
    if (nal.byteLength === 0) continue;
    const nalType = nal[0] & 0x1f;
    if (nalType === 7 && extractedSps.length === 0) {
      extractedSps.push(nal);
    } else if (nalType === 8 && extractedPps.length === 0) {
      extractedPps.push(nal);
    }
    // Keep non-AUD NALs inside mdat in AVCC format
    if (nalType === 9) continue;
    outParts.push(u32(nal.byteLength), nal);
  }
  return outParts.length > 0 ? concatBytes(outParts) : data;
}

function buildAvcCFromSpsPps(spsList: Uint8Array[], ppsList: Uint8Array[]): Uint8Array {
  const sps = spsList[0];
  const profileIdc = sps && sps.byteLength > 1 ? sps[1] : 0x64;
  const profileCompat = sps && sps.byteLength > 2 ? sps[2] : 0x00;
  const levelIdc = sps && sps.byteLength > 3 ? sps[3] : 0x2a;
  const parts: Uint8Array[] = [
    u8(1, profileIdc, profileCompat, levelIdc, 0xff), // 4-byte NAL length size
    u8(0xe0 | Math.min(31, spsList.length)),
  ];
  for (const s of spsList.slice(0, 31)) {
    parts.push(u16(s.byteLength), s);
  }
  parts.push(u8(Math.min(255, ppsList.length)));
  for (const p of ppsList.slice(0, 255)) {
    parts.push(u16(p.byteLength), p);
  }
  return concatBytes(parts);
}

// --- AAC-LC AudioSpecificConfig helper ---

const AAC_SAMPLE_RATES = [
  96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350,
];

function buildAacSpecificConfig(sampleRate: number, channels: number): Uint8Array {
  let freqIdx = AAC_SAMPLE_RATES.indexOf(sampleRate);
  if (freqIdx < 0) freqIdx = 3; // 48000 Hz
  const audioObjectType = 2; // AAC-LC
  const chCfg = Math.max(1, Math.min(7, channels));
  const b0 = (audioObjectType << 3) | (freqIdx >> 1);
  const b1 = ((freqIdx & 1) << 7) | (chCfg << 3);
  return u8(b0, b1);
}

function buildEsdsBox(asc: Uint8Array): Uint8Array {
  const decSpecInfo = concatBytes([u8(0x05, asc.byteLength), asc]);
  const decCfg = concatBytes([
    u8(0x04, 13 + decSpecInfo.byteLength),
    u8(0x40), // objectTypeIndication: MPEG-4 Audio
    u8(0x15), // streamType: Audio
    u24(0),   // bufferSizeDB
    u32(192000), // maxBitrate
    u32(192000), // avgBitrate
    decSpecInfo,
  ]);
  const slCfg = u8(0x06, 0x01, 0x02);
  const esDesc = concatBytes([
    u8(0x03, 3 + decCfg.byteLength + slCfg.byteLength),
    u16(2), // ES_ID
    u8(0x00),
    decCfg,
    slCfg,
  ]);
  return fullBox('esds', 0, 0, esDesc);
}

// --- Sample table builders ---

function buildStts(durations: number[]): Uint8Array {
  const runs: Array<{ count: number; delta: number }> = [];
  for (let i = 0; i < durations.length; i++) {
    const d = Math.max(1, Math.round(durations[i]));
    const last = runs[runs.length - 1];
    if (last && last.delta === d) {
      last.count++;
    } else {
      runs.push({ count: 1, delta: d });
    }
  }
  const parts: Uint8Array[] = [u32(runs.length)];
  for (const r of runs) {
    parts.push(u32(r.count), u32(r.delta));
  }
  return fullBox('stts', 0, 0, ...parts);
}

function buildStss(syncIndices1Based: number[]): Uint8Array {
  const parts: Uint8Array[] = [u32(syncIndices1Based.length)];
  for (let i = 0; i < syncIndices1Based.length; i++) {
    parts.push(u32(syncIndices1Based[i]));
  }
  return fullBox('stss', 0, 0, ...parts);
}

function buildStsz(sizes: number[]): Uint8Array {
  const parts: Uint8Array[] = [u32(0), u32(sizes.length)];
  for (let i = 0; i < sizes.length; i++) parts.push(u32(sizes[i]));
  return fullBox('stsz', 0, 0, ...parts);
}

function buildStsc(sampleCount: number): Uint8Array {
  // Single chunk containing all samples for compact headers
  if (sampleCount <= 0) return fullBox('stsc', 0, 0, u32(0));
  return fullBox('stsc', 0, 0, u32(1), u32(1), u32(sampleCount), u32(1));
}

function buildStcoOrCo64(offsets: number[]): Uint8Array {
  const needs64 = offsets.some((o) => o > 0xffffffff);
  if (!needs64) {
    const parts: Uint8Array[] = [u32(offsets.length)];
    for (let i = 0; i < offsets.length; i++) parts.push(u32(offsets[i]));
    return fullBox('stco', 0, 0, ...parts);
  }
  const buf = new Uint8Array(8 * offsets.length);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < offsets.length; i++) {
    const hi = Math.floor(offsets[i] / 0x100000000);
    const lo = offsets[i] >>> 0;
    view.setUint32(i * 8, hi, false);
    view.setUint32(i * 8 + 4, lo, false);
  }
  return fullBox('co64', 0, 0, u32(offsets.length), buf);
}

function buildFtyp(): Uint8Array {
  return box(
    'ftyp',
    ascii('isom'),
    u32(0x200),
    ascii('isom'),
    ascii('iso2'),
    ascii('avc1'),
    ascii('mp41'),
  );
}

function buildMvhd(timescale: number, durationTicks: number, nextTrackId: number): Uint8Array {
  return fullBox(
    'mvhd',
    0,
    0,
    u32(0), // creation_time
    u32(0), // modification_time
    u32(timescale),
    u32(Math.max(1, Math.round(durationTicks))),
    fixed16_16(1), // rate
    u16(0x0100),   // volume 1.0
    new Uint8Array(10),
    identityMatrix(),
    new Uint8Array(24),
    u32(nextTrackId),
  );
}

function buildVideoTrack(
  trackId: number,
  cfg: Mp4VideoConfig,
  avcC: Uint8Array,
  sampleSizes: number[],
  sampleDurations: number[],
  syncIndices1Based: number[],
  chunkOffset: number,
  movieTimescale: number,
  trackTimescale: number,
): Uint8Array {
  const trackDurTicks = sampleDurations.reduce((a, b) => a + b, 0);
  const movieDurTicks = Math.round((trackDurTicks / trackTimescale) * movieTimescale);

  const tkhd = fullBox(
    'tkhd',
    0,
    0x03, // track_enabled | track_in_movie
    u32(0),
    u32(0),
    u32(trackId),
    u32(0),
    u32(Math.max(1, movieDurTicks)),
    new Uint8Array(8),
    u16(0), u16(0), u16(0), u16(0),
    identityMatrix(),
    fixed16_16(cfg.width),
    fixed16_16(cfg.height),
  );

  const mdhd = fullBox(
    'mdhd',
    0,
    0,
    u32(0),
    u32(0),
    u32(trackTimescale),
    u32(Math.max(1, trackDurTicks)),
    u16(0x55c4), // und
    u16(0),
  );

  const hdlr = fullBox(
    'hdlr',
    0,
    0,
    u32(0),
    ascii('vide'),
    new Uint8Array(12),
    concatBytes([ascii('VideoHandler'), u8(0)]),
  );

  const vmhd = fullBox('vmhd', 0, 1, u16(0), u16(0), u16(0), u16(0));
  const dref = fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1));
  const dinf = box('dinf', dref);

  const color = cfg.color ?? { primaries: 1, transfer: 1, matrix: 1, fullRange: false };
  const colr = box(
    'colr',
    ascii('nclx'),
    u16(color.primaries),
    u16(color.transfer),
    u16(color.matrix),
    u8(color.fullRange ? 0x80 : 0x00),
  );
  const avcCBox = box('avcC', avcC);
  const pasp = box('pasp', u32(1), u32(1));

  const compressorName = new Uint8Array(32); // empty pascal string
  const avc1 = box(
    'avc1',
    new Uint8Array(6),
    u16(1), // data_reference_index
    u16(0), u16(0),
    new Uint8Array(12),
    u16(cfg.width),
    u16(cfg.height),
    fixed16_16(72),
    fixed16_16(72),
    u32(0),
    u16(1), // frame_count
    compressorName,
    u16(0x0018), // depth 24
    u16(0xffff),
    avcCBox,
    colr,
    pasp,
  );

  const stsd = fullBox('stsd', 0, 0, u32(1), avc1);
  const stbl = box(
    'stbl',
    stsd,
    buildStts(sampleDurations),
    buildStss(syncIndices1Based),
    buildStsc(sampleSizes.length),
    buildStsz(sampleSizes),
    buildStcoOrCo64([chunkOffset]),
  );

  const minf = box('minf', vmhd, dinf, stbl);
  const mdia = box('mdia', mdhd, hdlr, minf);
  return box('trak', tkhd, mdia);
}

function buildAudioTrack(
  trackId: number,
  cfg: Mp4AudioConfig,
  sampleSizes: number[],
  sampleDurations: number[],
  chunkOffset: number,
  movieTimescale: number,
): Uint8Array {
  const trackTimescale = cfg.sampleRate;
  const trackDurTicks = sampleDurations.reduce((a, b) => a + b, 0);
  const movieDurTicks = Math.round((trackDurTicks / trackTimescale) * movieTimescale);

  const tkhd = fullBox(
    'tkhd',
    0,
    0x03,
    u32(0),
    u32(0),
    u32(trackId),
    u32(0),
    u32(Math.max(1, movieDurTicks)),
    new Uint8Array(8),
    u16(0), u16(0), u16(0x0100), u16(0),
    identityMatrix(),
    u32(0),
    u32(0),
  );

  const mdhd = fullBox(
    'mdhd',
    0,
    0,
    u32(0),
    u32(0),
    u32(trackTimescale),
    u32(Math.max(1, trackDurTicks)),
    u16(0x55c4),
    u16(0),
  );

  const hdlr = fullBox(
    'hdlr',
    0,
    0,
    u32(0),
    ascii('soun'),
    new Uint8Array(12),
    concatBytes([ascii('SoundHandler'), u8(0)]),
  );

  const smhd = fullBox('smhd', 0, 0, u16(0), u16(0));
  const dref = fullBox('dref', 0, 0, u32(1), fullBox('url ', 0, 1));
  const dinf = box('dinf', dref);

  const asc = cfg.audioSpecificConfig ?? buildAacSpecificConfig(cfg.sampleRate, cfg.channels);
  const mp4a = box(
    'mp4a',
    new Uint8Array(6),
    u16(1), // data_reference_index
    new Uint8Array(8),
    u16(cfg.channels),
    u16(16), // sample_size
    u16(0),
    u16(0),
    u32((cfg.sampleRate << 16) >>> 0),
    buildEsdsBox(asc),
  );

  const stsd = fullBox('stsd', 0, 0, u32(1), mp4a);
  const stbl = box(
    'stbl',
    stsd,
    buildStts(sampleDurations),
    buildStsc(sampleSizes.length),
    buildStsz(sampleSizes),
    buildStcoOrCo64([chunkOffset]),
  );

  const minf = box('minf', smhd, dinf, stbl);
  const mdia = box('mdia', mdhd, hdlr, minf);
  return box('trak', tkhd, mdia);
}

/**
 * Muxes WebCodecs H.264 video samples and optional AAC-LC audio samples into a
 * single seekable `.mp4` Blob (with `moov` placed before `mdat` for instant
 * streaming/fast-start playback on YouTube, Discord, and browsers).
 */
export function muxMp4(
  videoCfg: Mp4VideoConfig,
  videoSamples: Mp4EncodedSample[],
  audioCfg: Mp4AudioConfig | null,
  audioSamples: Mp4EncodedSample[],
): Blob {
  if (videoSamples.length === 0) {
    throw new Error('Cannot mux MP4 without video samples.');
  }

  const extractedSps: Uint8Array[] = [];
  const extractedPps: Uint8Array[] = [];

  const normalizedVideoData = videoSamples.map((s) =>
    normalizeAvcSample(s.data, extractedSps, extractedPps),
  );

  const avcC =
    videoCfg.avcC && videoCfg.avcC.byteLength >= 7
      ? videoCfg.avcC
      : buildAvcCFromSpsPps(extractedSps, extractedPps);

  const movieTimescale = 1000;
  const videoTimescale = 90000;

  const videoSizes: number[] = [];
  const videoDurations: number[] = [];
  const syncIndices: number[] = [];
  const fallbackFrameTicks = Math.max(1, Math.round(videoTimescale / Math.max(1, videoCfg.fps)));

  for (let i = 0; i < videoSamples.length; i++) {
    videoSizes.push(normalizedVideoData[i].byteLength);
    if (videoSamples[i].isKey || i === 0) syncIndices.push(i + 1);
    const nextTs = i + 1 < videoSamples.length ? videoSamples[i + 1].timestampUs : null;
    const rawUs =
      nextTs !== null && nextTs > videoSamples[i].timestampUs
        ? nextTs - videoSamples[i].timestampUs
        : videoSamples[i].durationUs;
    const ticks = Math.max(1, Math.round((rawUs / 1_000_000) * videoTimescale));
    videoDurations.push(Number.isFinite(ticks) && ticks > 0 ? ticks : fallbackFrameTicks);
  }

  const videoDataBytes = videoSizes.reduce((a, b) => a + b, 0);
  const hasAudio = audioCfg !== null && audioSamples.length > 0;
  const audioSizes: number[] = [];
  const audioDurations: number[] = [];
  let audioDataBytes = 0;
  if (hasAudio && audioCfg) {
    const fallbackAudioTicks = 1024; // AAC-LC frame = 1024 PCM samples
    for (let i = 0; i < audioSamples.length; i++) {
      audioSizes.push(audioSamples[i].data.byteLength);
      audioDataBytes += audioSamples[i].data.byteLength;
      const ticks =
        audioSamples[i].durationUs > 0
          ? Math.max(1, Math.round((audioSamples[i].durationUs / 1_000_000) * audioCfg.sampleRate))
          : fallbackAudioTicks;
      audioDurations.push(ticks);
    }
  }

  const totalVideoSec =
    videoDurations.reduce((a, b) => a + b, 0) / videoTimescale;
  const totalAudioSec =
    hasAudio && audioCfg
      ? audioDurations.reduce((a, b) => a + b, 0) / audioCfg.sampleRate
      : 0;
  const movieDurTicks = Math.max(1, Math.round(Math.max(totalVideoSec, totalAudioSec) * movieTimescale));

  const ftyp = buildFtyp();

  const buildMoov = (videoChunkOffset: number, audioChunkOffset: number): Uint8Array => {
    const mvhd = buildMvhd(movieTimescale, movieDurTicks, hasAudio ? 3 : 2);
    const vTrak = buildVideoTrack(
      1,
      videoCfg,
      avcC,
      videoSizes,
      videoDurations,
      syncIndices,
      videoChunkOffset,
      movieTimescale,
      videoTimescale,
    );
    if (hasAudio && audioCfg) {
      const aTrak = buildAudioTrack(2, audioCfg, audioSizes, audioDurations, audioChunkOffset, movieTimescale);
      return box('moov', mvhd, vTrak, aTrak);
    }
    return box('moov', mvhd, vTrak);
  };

  // First pass to compute exact fast-start moov byte size, then patch chunk offsets
  const dummyMoov = buildMoov(0, 0);
  const mdatHeaderSize = 8;
  const videoChunkOffset = ftyp.byteLength + dummyMoov.byteLength + mdatHeaderSize;
  const audioChunkOffset = videoChunkOffset + videoDataBytes;
  const finalMoov = buildMoov(videoChunkOffset, audioChunkOffset);

  const mdatPayloadSize = videoDataBytes + audioDataBytes;
  const mdatHeader = concatBytes([u32(mdatPayloadSize + 8), ascii('mdat')]);

  const toArrayBufferPart = (d: Uint8Array): Uint8Array<ArrayBuffer> => {
    const out = new Uint8Array(d.byteLength);
    out.set(d);
    return out;
  };
  const blobParts: BlobPart[] = [
    toArrayBufferPart(ftyp),
    toArrayBufferPart(finalMoov),
    toArrayBufferPart(mdatHeader),
  ];
  for (let i = 0; i < normalizedVideoData.length; i++) {
    blobParts.push(toArrayBufferPart(normalizedVideoData[i]));
  }
  if (hasAudio) {
    for (let i = 0; i < audioSamples.length; i++) {
      blobParts.push(toArrayBufferPart(audioSamples[i].data));
    }
  }

  return new Blob(blobParts, { type: 'video/mp4' });
}
