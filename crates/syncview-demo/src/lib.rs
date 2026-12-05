pub mod format;
pub mod slicer;

pub use format::{
    decode_syncrun, encode_syncrun, read_syncrun_metadata, ProjectileSample, ProjectileTrack,
    RunMetadata, SyncRun, WearableInfo, FLAG_ALIVE, FLAG_ATTACKING, FLAG_DUCKING, FLAG_IN_WATER,
    FLAG_JUMPING, FLAG_ON_GROUND, FLAG_SECONDARY_ATTACK, PROJ_FLAG_HAS_DETONATION,
    PROJ_KIND_OTHER, PROJ_KIND_PIPE, PROJ_KIND_ROCKET, PROJ_KIND_STICKY, SYNCRUN_MAGIC,
    SYNCRUN_VERSION,
};
pub use slicer::{
    inspect_demo, normalize_steam_account_id, slice_demo, DemoInspection, DemoPlayerSummary,
    SliceRequest, DEFAULT_POST_PADDING_TICKS, DEFAULT_PRE_PADDING_TICKS,
};
