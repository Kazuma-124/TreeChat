mod assemble;
mod commands;
mod db;
mod error;
mod models;
mod openai;
mod store;

use parking_lot::Mutex;
use rusqlite::Connection;
use std::path::PathBuf;
use tauri::Manager;

pub struct AppState {
    pub db: Mutex<Connection>,
    pub data_dir: PathBuf,
    pub http: reqwest::Client,
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let conn = db::open(&data_dir.join("treechat.db"))?;
            app.manage(AppState {
                db: Mutex::new(conn),
                data_dir,
                http: reqwest::Client::new(),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_workspace,
            commands::update_settings,
            commands::create_conversation,
            commands::rename_conversation,
            commands::select_conversation,
            commands::delete_conversation,
            commands::create_user_group,
            commands::rename_group,
            commands::delete_user_group,
            commands::list_group_tree,
            commands::get_unit,
            commands::create_unit,
            commands::delete_unit,
            commands::add_units_to_pool,
            commands::remove_from_pool,
            commands::reorder_pool,
            commands::add_unit_to_group,
            commands::remove_unit_from_group,
            commands::move_group_item,
            commands::path_unit_ids,
            commands::update_message_role,
            commands::update_message_body,
            commands::add_message,
            commands::delete_message,
            commands::save_draft,
            commands::add_file_attachment,
            commands::add_text_attachment,
            commands::update_text_attachment,
            commands::replace_attachment_file,
            commands::delete_attachment,
            commands::preview_attachment,
            commands::add_alias,
            commands::delete_alias,
            commands::count_tokens,
            commands::send_message
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::models::CreateUnitInput;

    fn test_conn() -> (tempfile_dir::TempDir, Connection) {
        let dir = tempfile_dir::TempDir::new();
        let conn = db::open(&dir.path.join("test.db")).unwrap();
        (dir, conn)
    }

    #[test]
    fn pool_keeps_unique_units_and_delete_clears_refs() {
        let (_dir, conn) = test_conn();
        let conversation_id = store::settings_view(&conn)
            .unwrap()
            .current_conversation_id
            .unwrap();
        let unit_id = store::create_unit_from_scratch(
            &conn,
            CreateUnitInput {
                group_id: None,
                messages: vec![],
            },
        )
        .unwrap();
        store::add_units_to_pool(&conn, &conversation_id, &[unit_id.clone(), unit_id.clone()]).unwrap();
        let pool = store::list_pool(&conn, &conversation_id).unwrap();
        assert_eq!(pool.len(), 1);
        store::delete_unit(&conn, &_dir.path, &unit_id).unwrap();
        let pool = store::list_pool(&conn, &conversation_id).unwrap();
        assert!(pool.is_empty());
    }

    #[test]
    fn path_selection_returns_ancestors() {
        let (_dir, conn) = test_conn();
        let group_id = store::default_group_id(&conn).unwrap();
        let parent = store::create_unit_from_scratch(
            &conn,
            CreateUnitInput {
                group_id: Some(group_id.clone()),
                messages: vec![],
            },
        )
        .unwrap();
        let child = store::create_unit_from_scratch(
            &conn,
            CreateUnitInput {
                group_id: Some(group_id.clone()),
                messages: vec![],
            },
        )
        .unwrap();
        let parent_item = store::ensure_unit_in_group(&conn, &group_id, &parent, None).unwrap();
        let child_item = conn
            .query_row(
                "SELECT id FROM group_items WHERE group_id = ?1 AND unit_id = ?2",
                rusqlite::params![group_id, child],
                |row| row.get::<_, String>(0),
            )
            .unwrap();
        store::move_group_item(
            &conn,
            crate::models::MoveGroupItemInput {
                item_id: child_item.clone(),
                parent_id: Some(parent_item),
                index: 0,
            },
        )
        .unwrap();
        let path = store::path_unit_ids(&conn, &child_item).unwrap();
        assert_eq!(path, vec![parent, child]);
    }
}

mod tempfile_dir {
    use std::path::PathBuf;

    pub struct TempDir {
        pub path: PathBuf,
    }

    impl TempDir {
        pub fn new() -> Self {
            let path = std::env::temp_dir().join(format!("treechat-test-{}", uuid::Uuid::new_v4()));
            std::fs::create_dir_all(&path).unwrap();
            Self { path }
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.path);
        }
    }
}
