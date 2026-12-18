mod auth_store;
mod clipboard_files;
mod link_meta;
mod media_store;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
  tauri::Builder::default()
    .invoke_handler(tauri::generate_handler![
      media_store::store_media_bytes,
      media_store::get_media_preview,
      media_store::list_media_stats,
      media_store::read_media_original,
      link_meta::fetch_link_metadata,
      clipboard_files::copy_files_to_clipboard,
      auth_store::save_cloud_token,
      auth_store::load_cloud_token,
      auth_store::delete_cloud_token,
      auth_store::open_external_url,
    ])
    .setup(|app| {
      if cfg!(debug_assertions) {
        app.handle().plugin(
          tauri_plugin_log::Builder::default()
            .level(log::LevelFilter::Info)
            .build(),
        )?;
      }
      Ok(())
    })
    .run(tauri::generate_context!())
    .expect("error while building tauri application");
}
