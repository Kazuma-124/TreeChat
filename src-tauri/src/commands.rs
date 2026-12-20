use crate::assemble;
use crate::error::{AppError, AppResult};
use crate::models::*;
use crate::openai::{self, OpenAiConfig};
use crate::store;
use crate::AppState;
use tauri::{AppHandle, Emitter, State};

fn with_db<T>(state: &AppState, f: impl FnOnce(&rusqlite::Connection) -> AppResult<T>) -> AppResult<T> {
    let conn = state.db.lock();
    f(&conn)
}

#[tauri::command]
pub fn get_workspace(state: State<AppState>) -> AppResult<Workspace> {
    with_db(&state, |conn| store::workspace(conn, None))
}

#[tauri::command]
pub fn update_settings(state: State<AppState>, update: SettingsUpdate) -> AppResult<SettingsView> {
    with_db(&state, |conn| store::update_settings(conn, update))
}

#[tauri::command]
pub fn create_conversation(state: State<AppState>, title: Option<String>) -> AppResult<String> {
    with_db(&state, |conn| store::create_conversation(conn, title))
}

#[tauri::command]
pub fn rename_conversation(state: State<AppState>, id: String, title: String) -> AppResult<()> {
    with_db(&state, |conn| store::rename_conversation(conn, &id, &title))
}

#[tauri::command]
pub fn select_conversation(state: State<AppState>, id: String) -> AppResult<()> {
    with_db(&state, |conn| store::select_conversation(conn, &id))
}

#[tauri::command]
pub fn delete_conversation(state: State<AppState>, id: String) -> AppResult<()> {
    with_db(&state, |conn| {
        store::delete_conversation(conn, &state.data_dir, &id)
    })
}

#[tauri::command]
pub fn create_user_group(state: State<AppState>, name: String) -> AppResult<String> {
    with_db(&state, |conn| store::create_user_group(conn, &name))
}

#[tauri::command]
pub fn rename_group(state: State<AppState>, id: String, name: String) -> AppResult<()> {
    with_db(&state, |conn| store::rename_group(conn, &id, &name))
}

#[tauri::command]
pub fn delete_user_group(state: State<AppState>, id: String) -> AppResult<()> {
    with_db(&state, |conn| store::delete_user_group(conn, &id))
}

#[tauri::command]
pub fn list_group_tree(state: State<AppState>, group_id: String) -> AppResult<Vec<GroupItemNode>> {
    with_db(&state, |conn| {
        let current = store::settings_view(conn)?.current_conversation_id;
        store::list_group_tree(conn, &group_id, current.as_deref())
    })
}

#[tauri::command]
pub fn get_unit(state: State<AppState>, unit_id: String) -> AppResult<Unit> {
    with_db(&state, |conn| store::get_unit(conn, &unit_id))
}

#[tauri::command]
pub fn create_unit(state: State<AppState>, input: CreateUnitInput) -> AppResult<String> {
    with_db(&state, |conn| store::create_unit_from_scratch(conn, input))
}

#[tauri::command]
pub fn delete_unit(state: State<AppState>, unit_id: String) -> AppResult<()> {
    with_db(&state, |conn| store::delete_unit(conn, &state.data_dir, &unit_id))
}

#[tauri::command]
pub fn add_units_to_pool(
    state: State<AppState>,
    conversation_id: String,
    unit_ids: Vec<String>,
) -> AppResult<()> {
    with_db(&state, |conn| {
        store::add_units_to_pool(conn, &conversation_id, &unit_ids)
    })
}

#[tauri::command]
pub fn remove_from_pool(
    state: State<AppState>,
    conversation_id: String,
    unit_id: String,
) -> AppResult<()> {
    with_db(&state, |conn| store::remove_from_pool(conn, &conversation_id, &unit_id))
}

#[tauri::command]
pub fn reorder_pool(
    state: State<AppState>,
    conversation_id: String,
    unit_ids: Vec<String>,
) -> AppResult<()> {
    with_db(&state, |conn| store::reorder_pool(conn, &conversation_id, &unit_ids))
}

#[tauri::command]
pub fn add_unit_to_group(state: State<AppState>, group_id: String, unit_id: String) -> AppResult<()> {
    with_db(&state, |conn| store::add_unit_to_group(conn, &group_id, &unit_id))
}

#[tauri::command]
pub fn remove_unit_from_group(
    state: State<AppState>,
    group_id: String,
    unit_id: String,
) -> AppResult<()> {
    with_db(&state, |conn| store::remove_unit_from_group(conn, &group_id, &unit_id))
}

#[tauri::command]
pub fn move_group_item(state: State<AppState>, input: MoveGroupItemInput) -> AppResult<()> {
    with_db(&state, |conn| store::move_group_item(conn, input))
}

#[tauri::command]
pub fn path_unit_ids(state: State<AppState>, item_id: String) -> AppResult<Vec<String>> {
    with_db(&state, |conn| store::path_unit_ids(conn, &item_id))
}

#[tauri::command]
pub fn update_message_role(state: State<AppState>, message_id: String, role: String) -> AppResult<()> {
    with_db(&state, |conn| store::update_message_role(conn, &message_id, &role))
}

#[tauri::command]
pub fn update_message_body(state: State<AppState>, message_id: String, body: String) -> AppResult<()> {
    with_db(&state, |conn| store::update_message_body(conn, &message_id, &body))
}

#[tauri::command]
pub fn add_message(state: State<AppState>, unit_id: String, role: Option<String>) -> AppResult<String> {
    with_db(&state, |conn| store::add_message(conn, &unit_id, role))
}

#[tauri::command]
pub fn delete_message(state: State<AppState>, message_id: String) -> AppResult<()> {
    with_db(&state, |conn| store::delete_message(conn, &state.data_dir, &message_id))
}

#[tauri::command]
pub fn save_draft(state: State<AppState>, conversation_id: String, body: String) -> AppResult<()> {
    with_db(&state, |conn| store::save_draft(conn, &conversation_id, &body))
}

#[tauri::command]
pub fn add_file_attachment(
    state: State<AppState>,
    owner_kind: String,
    owner_id: String,
    source_path: String,
) -> AppResult<Attachment> {
    with_db(&state, |conn| {
        store::add_file_attachment(conn, &state.data_dir, &owner_kind, &owner_id, &source_path)
    })
}

#[tauri::command]
pub fn add_text_attachment(
    state: State<AppState>,
    owner_kind: String,
    owner_id: String,
    name: Option<String>,
    text: String,
) -> AppResult<Attachment> {
    with_db(&state, |conn| {
        store::add_text_attachment(conn, &owner_kind, &owner_id, name, &text)
    })
}

#[tauri::command]
pub fn update_text_attachment(
    state: State<AppState>,
    attachment_id: String,
    text: String,
) -> AppResult<()> {
    with_db(&state, |conn| store::update_text_attachment(conn, &attachment_id, &text))
}

#[tauri::command]
pub fn replace_attachment_file(
    state: State<AppState>,
    attachment_id: String,
    source_path: String,
) -> AppResult<Attachment> {
    with_db(&state, |conn| {
        store::replace_attachment_file(conn, &state.data_dir, &attachment_id, &source_path)
    })
}

#[tauri::command]
pub fn delete_attachment(state: State<AppState>, attachment_id: String) -> AppResult<()> {
    with_db(&state, |conn| store::delete_attachment(conn, &state.data_dir, &attachment_id))
}

#[tauri::command]
pub fn preview_attachment(state: State<AppState>, attachment_id: String) -> AppResult<Option<String>> {
    with_db(&state, |conn| {
        let att = store::get_attachment(conn, &attachment_id)?;
        store::attachment_data_url(&att)
    })
}

#[tauri::command]
pub fn add_alias(state: State<AppState>, unit_id: String, phrase: String) -> AppResult<Alias> {
    with_db(&state, |conn| store::add_alias(conn, &unit_id, &phrase))
}

#[tauri::command]
pub fn delete_alias(state: State<AppState>, alias_id: String) -> AppResult<()> {
    with_db(&state, |conn| store::delete_alias(conn, &alias_id))
}

#[tauri::command]
pub async fn count_tokens(state: State<'_, AppState>) -> AppResult<TokenStatus> {
    compute_token_status(&state).await
}

#[tauri::command]
pub async fn send_message(app: AppHandle, state: State<'_, AppState>) -> AppResult<String> {
    let (conversation_id, input, draft_body, config) = {
        let conn = state.db.lock();
        let settings = store::settings_view(&conn)?;
        let conversation_id = settings
            .current_conversation_id
            .clone()
            .ok_or_else(|| AppError::msg("当前没有对话"))?;
        let api_key = store::api_key(&conn)?.ok_or_else(|| AppError::msg("请先在设置里填写 API Key"))?;
        let draft = store::get_draft(&conn, &conversation_id)?;
        if !assemble::has_sendable_draft(&draft) {
            return Err(AppError::msg("请先输入内容或添加附件"));
        }
        let pool = store::list_pool(&conn, &conversation_id)?;
        let input = assemble::build_input(&conn, &pool, Some(&draft))?;
        (
            conversation_id,
            input,
            draft.body,
            OpenAiConfig {
                api_key,
                api_base: settings.api_base,
                model: settings.model,
            },
        )
    };

    let status = compute_token_status_for_input(&state, &input).await?;
    if !status.can_send {
        return Err(AppError::msg(
            status
                .reason
                .unwrap_or_else(|| "当前内容超出窗口，不能发送".into()),
        ));
    }

    let conversation_for_event = conversation_id.clone();
    let reply = openai::stream_response(&state.http, &config, &input, |delta| {
        let _ = app.emit(
            "send-event",
            SendEvent {
                conversation_id: conversation_for_event.clone(),
                kind: "delta".into(),
                text: Some(delta.to_string()),
                unit_id: None,
                error: None,
            },
        );
    })
    .await;

    match reply {
        Ok(text) => {
            let unit_id = {
                let conn = state.db.lock();
                let unit_id = store::insert_qa_unit(&conn, &conversation_id, &draft_body, &text)?;
                let message_id = store::first_user_message_id(&conn, &unit_id)?;
                store::move_draft_attachments_to_message(&conn, &conversation_id, &message_id)?;
                store::save_draft(&conn, &conversation_id, "")?;
                unit_id
            };
            let _ = app.emit(
                "send-event",
                SendEvent {
                    conversation_id: conversation_id.clone(),
                    kind: "done".into(),
                    text: Some(text),
                    unit_id: Some(unit_id.clone()),
                    error: None,
                },
            );
            Ok(unit_id)
        }
        Err(error) => {
            let _ = app.emit(
                "send-event",
                SendEvent {
                    conversation_id,
                    kind: "error".into(),
                    text: None,
                    unit_id: None,
                    error: Some(error.to_string()),
                },
            );
            Err(error)
        }
    }
}

async fn compute_token_status(state: &AppState) -> AppResult<TokenStatus> {
    let input = {
        let conn = state.db.lock();
        let settings = store::settings_view(&conn)?;
        let conversation_id = settings
            .current_conversation_id
            .ok_or_else(|| AppError::msg("当前没有对话"))?;
        let pool = store::list_pool(&conn, &conversation_id)?;
        let draft = store::get_draft(&conn, &conversation_id)?;
        assemble::build_input(&conn, &pool, Some(&draft))?
    };
    compute_token_status_for_input(state, &input).await
}

async fn compute_token_status_for_input(state: &AppState, send_input: &[serde_json::Value]) -> AppResult<TokenStatus> {
    let (settings, pool_input, api_key) = {
        let conn = state.db.lock();
        let settings = store::settings_view(&conn)?;
        let conversation_id = settings
            .current_conversation_id
            .clone()
            .ok_or_else(|| AppError::msg("当前没有对话"))?;
        let pool = store::list_pool(&conn, &conversation_id)?;
        (
            settings,
            assemble::pool_only_input(&pool)?,
            store::api_key(&conn)?,
        )
    };

    let limit = (settings.context_window - settings.window_margin).max(0);
    let (pool_tokens, send_tokens, exact) = if let Some(api_key) = api_key {
        let config = OpenAiConfig {
            api_key,
            api_base: settings.api_base.clone(),
            model: settings.model.clone(),
        };
        let pool_count_input = if pool_input.is_empty() {
            assemble::empty_input()
        } else {
            pool_input.clone()
        };
        let send_count_input = if send_input.is_empty() {
            assemble::empty_input()
        } else {
            send_input.to_vec()
        };
        match (
            openai::count_input_tokens(&state.http, &config, &pool_count_input).await,
            openai::count_input_tokens(&state.http, &config, &send_count_input).await,
        ) {
            (Ok(pool_tokens), Ok(send_tokens)) => {
                let pool_tokens = if pool_input.is_empty() { 0 } else { pool_tokens };
                let send_tokens = if send_input.is_empty() { 0 } else { send_tokens };
                (pool_tokens, send_tokens, true)
            }
            _ => (
                assemble::estimate_tokens(&pool_input),
                assemble::estimate_tokens(send_input),
                false,
            ),
        }
    } else {
        (
            assemble::estimate_tokens(&pool_input),
            assemble::estimate_tokens(send_input),
            false,
        )
    };

    let lock_input = pool_tokens > limit;
    let can_send = send_tokens <= limit && !send_input.is_empty() && !lock_input;
    let reason = if lock_input {
        Some("对话上下文池已超出窗口，不能继续输入。请先移出部分单元。".into())
    } else if send_tokens > limit {
        Some("加上本次输入后会超出窗口，不能发送。".into())
    } else {
        None
    };

    Ok(TokenStatus {
        pool_tokens,
        send_tokens,
        context_window: settings.context_window,
        window_margin: settings.window_margin,
        exact,
        lock_input,
        can_send,
        reason,
    })
}
