use crate::items_game::ItemsGameDb;
use crate::update::UpdateInfo;
use std::sync::Arc;
use syncview_bsp::VpkCollection;
use syncview_tempus::{AppConfig, TempusClient};
use tokio::sync::RwLock;

#[derive(Clone)]
pub struct AppState {
    pub port: u16,
    pub config: Arc<RwLock<AppConfig>>,
    pub tempus: TempusClient,
    pub sound_vpks: Arc<RwLock<Option<Arc<VpkCollection>>>>,
    pub items_game: Arc<RwLock<Option<Arc<ItemsGameDb>>>>,
    pub update_info: Arc<RwLock<Option<UpdateInfo>>>,
}

impl AppState {
    pub fn new(port: u16) -> Self {
        let cfg = AppConfig::load_or_default();
        let _ = cfg.ensure_dirs();
        Self {
            port,
            config: Arc::new(RwLock::new(cfg)),
            tempus: TempusClient::new(),
            sound_vpks: Arc::new(RwLock::new(None)),
            items_game: Arc::new(RwLock::new(None)),
            update_info: Arc::new(RwLock::new(None)),
        }
    }
}
