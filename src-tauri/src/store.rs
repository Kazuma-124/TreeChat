use crate::db::{self, now};
use crate::error::{AppError, AppResult};
use crate::models::*;
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

pub fn settings_view(conn: &Connection) -> AppResult<SettingsView> {
    Ok(SettingsView {
        has_api_key: db::get_setting(conn, "api_key")?
            .map(|v| !v.trim().is_empty())
            .unwrap_or(false),
        api_base: db::get_setting(conn, "api_base")?
            .unwrap_or_else(|| "https://api.openai.com/v1".into()),
        model: db::get_setting(conn, "model")?.unwrap_or_else(|| "gpt-4.1".into()),
        context_window: db::get_setting(conn, "context_window")?
            .and_then(|v| v.parse().ok())
            .unwrap_or(128000),
        window_margin: db::get_setting(conn, "window_margin")?
            .and_then(|v| v.parse().ok())
            .unwrap_or(10000),
        current_conversation_id: db::get_setting(conn, "current_conversation_id")?,
    })
}

pub fn update_settings(conn: &Connection, update: SettingsUpdate) -> AppResult<SettingsView> {
    if let Some(key) = update.api_key {
        db::set_setting(conn, "api_key", key.trim())?;
    }
    if let Some(base) = update.api_base {
        let trimmed = base.trim().trim_end_matches('/').to_string();
        if trimmed.is_empty() {
            return Err(AppError::msg("接口地址不能为空"));
        }
        db::set_setting(conn, "api_base", &trimmed)?;
    }
    if let Some(model) = update.model {
        if model.trim().is_empty() {
            return Err(AppError::msg("模型名不能为空"));
        }
        db::set_setting(conn, "model", model.trim())?;
    }
    if let Some(window) = update.context_window {
        if window <= 0 {
            return Err(AppError::msg("窗口大小必须大于 0"));
        }
        db::set_setting(conn, "context_window", &window.to_string())?;
    }
    if let Some(margin) = update.window_margin {
        if margin < 0 {
            return Err(AppError::msg("窗口余量不能为负数"));
        }
        db::set_setting(conn, "window_margin", &margin.to_string())?;
    }
    settings_view(conn)
}

pub fn api_key(conn: &Connection) -> AppResult<Option<String>> {
    Ok(db::get_setting(conn, "api_key")?.filter(|v| !v.trim().is_empty()))
}

pub fn list_conversations(conn: &Connection) -> AppResult<Vec<Conversation>> {
    let mut stmt = conn.prepare(
        "SELECT id, title, operation_rule, created_at, updated_at
         FROM conversations ORDER BY updated_at DESC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(Conversation {
            id: row.get(0)?,
            title: row.get(1)?,
            operation_rule: row.get(2)?,
            created_at: row.get(3)?,
            updated_at: row.get(4)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn list_groups(conn: &Connection) -> AppResult<Vec<Group>> {
    let mut stmt = conn.prepare(
        "SELECT id, kind, conversation_id, name, is_default, created_at
         FROM groups
         ORDER BY is_default DESC, kind DESC, created_at ASC",
    )?;
    let rows = stmt.query_map([], |row| {
        Ok(Group {
            id: row.get(0)?,
            kind: row.get(1)?,
            conversation_id: row.get(2)?,
            name: row.get(3)?,
            is_default: row.get::<_, i64>(4)? == 1,
            created_at: row.get(5)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn default_group_id(conn: &Connection) -> AppResult<String> {
    conn.query_row(
        "SELECT id FROM groups WHERE is_default = 1 LIMIT 1",
        [],
        |row| row.get(0),
    )
    .map_err(Into::into)
}

pub fn conversation_group_id(conn: &Connection, conversation_id: &str) -> AppResult<String> {
    conn.query_row(
        "SELECT id FROM groups WHERE kind = 'conversation' AND conversation_id = ?1",
        [conversation_id],
        |row| row.get(0),
    )
    .map_err(|_| AppError::msg("找不到该对话的分组"))
}

pub fn create_conversation(conn: &Connection, title: Option<String>) -> AppResult<String> {
    let title = title
        .map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty())
        .unwrap_or_else(|| "新对话".into());
    db::create_conversation(conn, &title)
}

pub fn rename_conversation(conn: &Connection, id: &str, title: &str) -> AppResult<()> {
    let title = title.trim();
    if title.is_empty() {
        return Err(AppError::msg("对话名称不能为空"));
    }
    let now = now();
    conn.execute(
        "UPDATE conversations SET title = ?1, updated_at = ?2 WHERE id = ?3",
        params![title, now, id],
    )?;
    conn.execute(
        "UPDATE groups SET name = ?1 WHERE kind = 'conversation' AND conversation_id = ?2",
        params![title, id],
    )?;
    Ok(())
}

pub fn select_conversation(conn: &Connection, id: &str) -> AppResult<()> {
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM conversations WHERE id = ?1",
        [id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(AppError::msg("对话不存在"));
    }
    db::set_setting(conn, "current_conversation_id", id)?;
    Ok(())
}

pub fn delete_conversation(conn: &Connection, data_dir: &Path, id: &str) -> AppResult<()> {
    let draft_atts = list_attachments(conn, "draft", id)?;
    for att in draft_atts {
        delete_attachment_files(data_dir, &att);
        conn.execute("DELETE FROM attachments WHERE id = ?1", [&att.id])?;
    }
    conn.execute("DELETE FROM conversations WHERE id = ?1", [id])?;
    let current = db::get_setting(conn, "current_conversation_id")?;
    if current.as_deref() == Some(id) {
        let next: Option<String> = conn
            .query_row(
                "SELECT id FROM conversations ORDER BY updated_at DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()?;
        if let Some(next_id) = next {
            db::set_setting(conn, "current_conversation_id", &next_id)?;
        } else {
            db::create_conversation(conn, "新对话")?;
        }
    }
    Ok(())
}

pub fn create_user_group(conn: &Connection, name: &str) -> AppResult<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::msg("分组名称不能为空"));
    }
    let id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO groups(id, kind, conversation_id, name, is_default, created_at)
         VALUES (?1, 'user', NULL, ?2, 0, ?3)",
        params![id, name, now()],
    )?;
    Ok(id)
}

pub fn rename_group(conn: &Connection, id: &str, name: &str) -> AppResult<()> {
    let name = name.trim();
    if name.is_empty() {
        return Err(AppError::msg("分组名称不能为空"));
    }
    let kind: String = conn.query_row("SELECT kind FROM groups WHERE id = ?1", [id], |row| {
        row.get(0)
    })?;
    if kind == "conversation" {
        let conversation_id: String = conn.query_row(
            "SELECT conversation_id FROM groups WHERE id = ?1",
            [id],
            |row| row.get(0),
        )?;
        rename_conversation(conn, &conversation_id, name)?;
        return Ok(());
    }
    conn.execute("UPDATE groups SET name = ?1 WHERE id = ?2", params![name, id])?;
    Ok(())
}

pub fn delete_user_group(conn: &Connection, id: &str) -> AppResult<()> {
    let (kind, is_default): (String, i64) = conn.query_row(
        "SELECT kind, is_default FROM groups WHERE id = ?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    if kind != "user" || is_default == 1 {
        return Err(AppError::msg("只能删除用户自建且非默认的分组"));
    }
    let fallback = default_group_id(conn)?;
    conn.execute(
        "UPDATE units SET home_group_id = ?1 WHERE home_group_id = ?2",
        params![fallback, id],
    )?;
    let unit_ids = {
        let mut stmt = conn.prepare("SELECT unit_id FROM group_items WHERE group_id = ?1")?;
        let rows = stmt.query_map([id], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    conn.execute("DELETE FROM groups WHERE id = ?1", [id])?;
    for unit_id in unit_ids {
        ensure_unit_in_group(conn, &fallback, &unit_id, None)?;
    }
    Ok(())
}

pub fn list_attachments(
    conn: &Connection,
    owner_kind: &str,
    owner_id: &str,
) -> AppResult<Vec<Attachment>> {
    let mut stmt = conn.prepare(
        "SELECT id, owner_kind, owner_id, kind, name, mime, stored_path, text_content, position
         FROM attachments WHERE owner_kind = ?1 AND owner_id = ?2
         ORDER BY position ASC",
    )?;
    let rows = stmt.query_map(params![owner_kind, owner_id], map_attachment)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn map_attachment(row: &rusqlite::Row<'_>) -> rusqlite::Result<Attachment> {
    Ok(Attachment {
        id: row.get(0)?,
        owner_kind: row.get(1)?,
        owner_id: row.get(2)?,
        kind: row.get(3)?,
        name: row.get(4)?,
        mime: row.get(5)?,
        stored_path: row.get(6)?,
        text_content: row.get(7)?,
        position: row.get(8)?,
    })
}

pub fn get_unit(conn: &Connection, unit_id: &str) -> AppResult<Unit> {
    let (source, home, created, updated): (Option<String>, String, String, String) = conn
        .query_row(
            "SELECT source_conversation_id, home_group_id, created_at, updated_at FROM units WHERE id = ?1",
            [unit_id],
            |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
        )
        .map_err(|_| AppError::msg("上下文单元不存在"))?;

    let mut msg_stmt = conn.prepare(
        "SELECT id, unit_id, position, role, body FROM messages WHERE unit_id = ?1 ORDER BY position ASC",
    )?;
    let msg_rows = msg_stmt.query_map([unit_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, String>(4)?,
        ))
    })?;
    let mut messages = Vec::new();
    for row in msg_rows {
        let (id, unit_id, position, role, body) = row?;
        messages.push(Message {
            attachments: list_attachments(conn, "message", &id)?,
            id,
            unit_id,
            position,
            role,
            body,
        });
    }

    Ok(Unit {
        id: unit_id.to_string(),
        source_conversation_id: source,
        home_group_id: home,
        created_at: created,
        updated_at: updated,
        messages,
        aliases: list_aliases(conn, unit_id)?,
        refs: unit_refs(conn, unit_id)?,
    })
}

pub fn unit_refs(conn: &Connection, unit_id: &str) -> AppResult<Vec<UnitRef>> {
    let mut stmt = conn.prepare(
        "SELECT c.id, c.title
         FROM pool_items p
         JOIN conversations c ON c.id = p.conversation_id
         WHERE p.unit_id = ?1
         ORDER BY c.updated_at DESC",
    )?;
    let rows = stmt.query_map([unit_id], |row| {
        Ok(UnitRef {
            conversation_id: row.get(0)?,
            conversation_title: row.get(1)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn unit_summary(
    conn: &Connection,
    unit_id: &str,
    current_conversation_id: Option<&str>,
) -> AppResult<UnitSummary> {
    let unit = get_unit(conn, unit_id)?;
    let preview = preview_of(&unit);
    let in_current_pool = if let Some(cid) = current_conversation_id {
        let count: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pool_items WHERE conversation_id = ?1 AND unit_id = ?2",
            params![cid, unit_id],
            |row| row.get(0),
        )?;
        count > 0
    } else {
        false
    };
    Ok(UnitSummary {
        id: unit.id,
        preview,
        source_conversation_id: unit.source_conversation_id,
        home_group_id: unit.home_group_id,
        created_at: unit.created_at,
        updated_at: unit.updated_at,
        message_count: unit.messages.len() as i64,
        ref_count: unit.refs.len() as i64,
        refs: unit.refs,
        in_current_pool,
    })
}

fn preview_of(unit: &Unit) -> String {
    for message in &unit.messages {
        let text = message.body.trim();
        if !text.is_empty() {
            return truncate(text, 80);
        }
        if let Some(att) = message.attachments.first() {
            return format!("[附件] {}", att.name);
        }
    }
    "空单元".into()
}

fn truncate(text: &str, max: usize) -> String {
    let mut chars = text.chars();
    let taken: String = chars.by_ref().take(max).collect();
    if chars.next().is_some() {
        format!("{taken}…")
    } else {
        taken
    }
}

pub fn list_group_tree(
    conn: &Connection,
    group_id: &str,
    current_conversation_id: Option<&str>,
) -> AppResult<Vec<GroupItemNode>> {
    let mut stmt = conn.prepare(
        "SELECT id, group_id, parent_id, unit_id, position
         FROM group_items WHERE group_id = ?1
         ORDER BY position ASC",
    )?;
    let rows = stmt.query_map([group_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, Option<String>>(2)?,
            row.get::<_, String>(3)?,
            row.get::<_, i64>(4)?,
        ))
    })?;
    let items = rows.collect::<Result<Vec<_>, _>>()?;
    let mut by_parent: HashMap<Option<String>, Vec<(String, String, String, Option<String>, i64)>> =
        HashMap::new();
    for (id, gid, parent, unit_id, position) in items {
        by_parent
            .entry(parent.clone())
            .or_default()
            .push((id, gid, unit_id, parent, position));
    }
    build_nodes(conn, &by_parent, None, current_conversation_id)
}

fn build_nodes(
    conn: &Connection,
    by_parent: &HashMap<Option<String>, Vec<(String, String, String, Option<String>, i64)>>,
    parent: Option<String>,
    current_conversation_id: Option<&str>,
) -> AppResult<Vec<GroupItemNode>> {
    let mut nodes = Vec::new();
    if let Some(items) = by_parent.get(&parent) {
        let mut items = items.clone();
        items.sort_by_key(|item| item.4);
        for (item_id, group_id, unit_id, parent_id, position) in items {
            nodes.push(GroupItemNode {
                children: build_nodes(
                    conn,
                    by_parent,
                    Some(item_id.clone()),
                    current_conversation_id,
                )?,
                unit: unit_summary(conn, &unit_id, current_conversation_id)?,
                item_id,
                group_id,
                parent_id,
                position,
            });
        }
    }
    Ok(nodes)
}

pub fn list_pool(conn: &Connection, conversation_id: &str) -> AppResult<Vec<PoolItem>> {
    let mut stmt = conn.prepare(
        "SELECT id, unit_id, position FROM pool_items
         WHERE conversation_id = ?1 ORDER BY position ASC",
    )?;
    let rows = stmt.query_map([conversation_id], |row| {
        Ok((
            row.get::<_, String>(0)?,
            row.get::<_, String>(1)?,
            row.get::<_, i64>(2)?,
        ))
    })?;
    let mut pool = Vec::new();
    for row in rows {
        let (item_id, unit_id, position) = row?;
        pool.push(PoolItem {
            item_id,
            position,
            unit: get_unit(conn, &unit_id)?,
        });
    }
    Ok(pool)
}

pub fn add_units_to_pool(
    conn: &Connection,
    conversation_id: &str,
    unit_ids: &[String],
) -> AppResult<()> {
    let mut position: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) FROM pool_items WHERE conversation_id = ?1",
        [conversation_id],
        |row| row.get(0),
    )?;
    for unit_id in unit_ids {
        let exists: i64 = conn.query_row(
            "SELECT COUNT(*) FROM units WHERE id = ?1",
            [unit_id],
            |row| row.get(0),
        )?;
        if exists == 0 {
            continue;
        }
        let already: i64 = conn.query_row(
            "SELECT COUNT(*) FROM pool_items WHERE conversation_id = ?1 AND unit_id = ?2",
            params![conversation_id, unit_id],
            |row| row.get(0),
        )?;
        if already > 0 {
            continue;
        }
        position += 1;
        conn.execute(
            "INSERT INTO pool_items(id, conversation_id, unit_id, position)
             VALUES (?1, ?2, ?3, ?4)",
            params![uuid::Uuid::new_v4().to_string(), conversation_id, unit_id, position],
        )?;
    }
    touch_conversation(conn, conversation_id)?;
    Ok(())
}

pub fn remove_from_pool(conn: &Connection, conversation_id: &str, unit_id: &str) -> AppResult<()> {
    conn.execute(
        "DELETE FROM pool_items WHERE conversation_id = ?1 AND unit_id = ?2",
        params![conversation_id, unit_id],
    )?;
    normalize_pool(conn, conversation_id)?;
    touch_conversation(conn, conversation_id)?;
    Ok(())
}

pub fn reorder_pool(conn: &Connection, conversation_id: &str, unit_ids: &[String]) -> AppResult<()> {
    for (index, unit_id) in unit_ids.iter().enumerate() {
        conn.execute(
            "UPDATE pool_items SET position = ?1 WHERE conversation_id = ?2 AND unit_id = ?3",
            params![index as i64, conversation_id, unit_id],
        )?;
    }
    touch_conversation(conn, conversation_id)?;
    Ok(())
}

fn normalize_pool(conn: &Connection, conversation_id: &str) -> AppResult<()> {
    let ids = {
        let mut stmt = conn.prepare(
            "SELECT unit_id FROM pool_items WHERE conversation_id = ?1 ORDER BY position ASC",
        )?;
        let rows = stmt.query_map([conversation_id], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    reorder_pool(conn, conversation_id, &ids)
}

pub fn create_unit_from_scratch(
    conn: &Connection,
    input: CreateUnitInput,
) -> AppResult<String> {
    let group_id = match input.group_id {
        Some(id) if !id.trim().is_empty() => id,
        _ => default_group_id(conn)?,
    };
    let exists: i64 = conn.query_row(
        "SELECT COUNT(*) FROM groups WHERE id = ?1",
        [&group_id],
        |row| row.get(0),
    )?;
    if exists == 0 {
        return Err(AppError::msg("分组不存在"));
    }
    let messages = if input.messages.is_empty() {
        vec![CreateMessageInput {
            role: "user".into(),
            body: String::new(),
        }]
    } else {
        input.messages
    };
    let unit_id = insert_unit(conn, None, &group_id, &messages)?;
    ensure_unit_in_group(conn, &group_id, &unit_id, None)?;
    Ok(unit_id)
}

pub fn insert_qa_unit(
    conn: &Connection,
    conversation_id: &str,
    user_body: &str,
    assistant_body: &str,
) -> AppResult<String> {
    let group_id = conversation_group_id(conn, conversation_id)?;
    let unit_id = insert_unit(
        conn,
        Some(conversation_id),
        &group_id,
        &[
            CreateMessageInput {
                role: "user".into(),
                body: user_body.to_string(),
            },
            CreateMessageInput {
                role: "assistant".into(),
                body: assistant_body.to_string(),
            },
        ],
    )?;
    let parent_item = latest_group_item(conn, &group_id)?;
    ensure_unit_in_group(conn, &group_id, &unit_id, parent_item.as_deref())?;
    maybe_autotitle(conn, conversation_id, user_body)?;
    touch_conversation(conn, conversation_id)?;
    Ok(unit_id)
}

fn latest_group_item(conn: &Connection, group_id: &str) -> AppResult<Option<String>> {
    conn.query_row(
        "SELECT gi.id
         FROM group_items gi
         JOIN units u ON u.id = gi.unit_id
         WHERE gi.group_id = ?1
         ORDER BY u.created_at DESC
         LIMIT 1",
        [group_id],
        |row| row.get(0),
    )
    .optional()
    .map_err(Into::into)
}

fn maybe_autotitle(conn: &Connection, conversation_id: &str, user_body: &str) -> AppResult<()> {
    let title: String = conn.query_row(
        "SELECT title FROM conversations WHERE id = ?1",
        [conversation_id],
        |row| row.get(0),
    )?;
    if title == "新对话" {
        let next = truncate(user_body.trim(), 24);
        if !next.is_empty() {
            rename_conversation(conn, conversation_id, &next)?;
        }
    }
    Ok(())
}

fn insert_unit(
    conn: &Connection,
    source_conversation_id: Option<&str>,
    home_group_id: &str,
    messages: &[CreateMessageInput],
) -> AppResult<String> {
    let unit_id = uuid::Uuid::new_v4().to_string();
    let now = now();
    conn.execute(
        "INSERT INTO units(id, source_conversation_id, home_group_id, created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?4)",
        params![unit_id, source_conversation_id, home_group_id, now],
    )?;
    for (index, message) in messages.iter().enumerate() {
        validate_role(&message.role)?;
        conn.execute(
            "INSERT INTO messages(id, unit_id, position, role, body)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![
                uuid::Uuid::new_v4().to_string(),
                unit_id,
                index as i64,
                message.role,
                message.body
            ],
        )?;
    }
    Ok(unit_id)
}

pub fn ensure_unit_in_group(
    conn: &Connection,
    group_id: &str,
    unit_id: &str,
    parent_id: Option<&str>,
) -> AppResult<String> {
    if let Some(existing) = conn
        .query_row(
            "SELECT id FROM group_items WHERE group_id = ?1 AND unit_id = ?2",
            params![group_id, unit_id],
            |row| row.get::<_, String>(0),
        )
        .optional()?
    {
        return Ok(existing);
    }
    if let Some(parent) = parent_id {
        let parent_group: String = conn.query_row(
            "SELECT group_id FROM group_items WHERE id = ?1",
            [parent],
            |row| row.get(0),
        )?;
        if parent_group != group_id {
            return Err(AppError::msg("不能挂到其他分组的节点下"));
        }
    }
    let position: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM group_items
         WHERE group_id = ?1 AND ifnull(parent_id, '') = ifnull(?2, '')",
        params![group_id, parent_id],
        |row| row.get(0),
    )?;
    let id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO group_items(id, group_id, parent_id, unit_id, position)
         VALUES (?1, ?2, ?3, ?4, ?5)",
        params![id, group_id, parent_id, unit_id, position],
    )?;
    Ok(id)
}

pub fn add_unit_to_group(conn: &Connection, group_id: &str, unit_id: &str) -> AppResult<()> {
    ensure_unit_in_group(conn, group_id, unit_id, None)?;
    Ok(())
}

pub fn remove_unit_from_group(conn: &Connection, group_id: &str, unit_id: &str) -> AppResult<()> {
    let item_id: Option<String> = conn
        .query_row(
            "SELECT id FROM group_items WHERE group_id = ?1 AND unit_id = ?2",
            params![group_id, unit_id],
            |row| row.get(0),
        )
        .optional()?;
    if let Some(item_id) = item_id {
        reparent_children_to_parent(conn, &item_id)?;
        conn.execute("DELETE FROM group_items WHERE id = ?1", [&item_id])?;
        normalize_group(conn, group_id)?;
    }
    Ok(())
}

fn reparent_children_to_parent(conn: &Connection, item_id: &str) -> AppResult<()> {
    let parent_id: Option<String> = conn.query_row(
        "SELECT parent_id FROM group_items WHERE id = ?1",
        [item_id],
        |row| row.get(0),
    )?;
    conn.execute(
        "UPDATE group_items SET parent_id = ?1 WHERE parent_id = ?2",
        params![parent_id, item_id],
    )?;
    Ok(())
}

pub fn move_group_item(conn: &Connection, input: MoveGroupItemInput) -> AppResult<()> {
    let (group_id, unit_id): (String, String) = conn.query_row(
        "SELECT group_id, unit_id FROM group_items WHERE id = ?1",
        [&input.item_id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )?;
    if let Some(parent) = &input.parent_id {
        if parent == &input.item_id {
            return Err(AppError::msg("不能把节点放到自己下面"));
        }
        if is_descendant(conn, parent, &input.item_id)? {
            return Err(AppError::msg("不能把节点放到自己的下级下面"));
        }
        let parent_group: String = conn.query_row(
            "SELECT group_id FROM group_items WHERE id = ?1",
            [parent],
            |row| row.get(0),
        )?;
        if parent_group != group_id {
            return Err(AppError::msg("只能在同一分组内调整层级"));
        }
    }
    conn.execute(
        "UPDATE group_items SET parent_id = ?1 WHERE id = ?2",
        params![input.parent_id, input.item_id],
    )?;
    let mut siblings = sibling_ids(conn, &group_id, input.parent_id.as_deref())?;
    siblings.retain(|id| id != &input.item_id);
    let index = input.index.clamp(0, siblings.len() as i64) as usize;
    siblings.insert(index, input.item_id.clone());
    for (pos, id) in siblings.iter().enumerate() {
        conn.execute(
            "UPDATE group_items SET position = ?1 WHERE id = ?2",
            params![pos as i64, id],
        )?;
    }
    let _ = unit_id;
    normalize_group(conn, &group_id)?;
    Ok(())
}

fn is_descendant(conn: &Connection, maybe_child: &str, ancestor: &str) -> AppResult<bool> {
    let mut current = Some(maybe_child.to_string());
    while let Some(id) = current {
        if id == ancestor {
            return Ok(true);
        }
        current = conn
            .query_row(
                "SELECT parent_id FROM group_items WHERE id = ?1",
                [&id],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()?
            .flatten();
    }
    Ok(false)
}

fn sibling_ids(
    conn: &Connection,
    group_id: &str,
    parent_id: Option<&str>,
) -> AppResult<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT id FROM group_items
         WHERE group_id = ?1 AND ifnull(parent_id, '') = ifnull(?2, '')
         ORDER BY position ASC",
    )?;
    let rows = stmt.query_map(params![group_id, parent_id], |row| row.get(0))?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

fn normalize_group(conn: &Connection, group_id: &str) -> AppResult<()> {
    let parents = {
        let mut stmt = conn.prepare(
            "SELECT DISTINCT parent_id FROM group_items WHERE group_id = ?1",
        )?;
        let rows = stmt.query_map([group_id], |row| row.get::<_, Option<String>>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for parent in parents {
        let ids = sibling_ids(conn, group_id, parent.as_deref())?;
        for (pos, id) in ids.iter().enumerate() {
            conn.execute(
                "UPDATE group_items SET position = ?1 WHERE id = ?2",
                params![pos as i64, id],
            )?;
        }
    }
    Ok(())
}

pub fn path_unit_ids(conn: &Connection, item_id: &str) -> AppResult<Vec<String>> {
    let mut chain = Vec::new();
    let mut current = Some(item_id.to_string());
    while let Some(id) = current {
        let (unit_id, parent_id): (String, Option<String>) = conn.query_row(
            "SELECT unit_id, parent_id FROM group_items WHERE id = ?1",
            [&id],
            |row| Ok((row.get(0)?, row.get(1)?)),
        )?;
        chain.push(unit_id);
        current = parent_id;
    }
    chain.reverse();
    Ok(chain)
}

pub fn update_message_role(conn: &Connection, message_id: &str, role: &str) -> AppResult<()> {
    validate_role(role)?;
    let unit_id: String = conn.query_row(
        "SELECT unit_id FROM messages WHERE id = ?1",
        [message_id],
        |row| row.get(0),
    )?;
    conn.execute(
        "UPDATE messages SET role = ?1 WHERE id = ?2",
        params![role, message_id],
    )?;
    touch_unit(conn, &unit_id)?;
    Ok(())
}

pub fn update_message_body(conn: &Connection, message_id: &str, body: &str) -> AppResult<()> {
    let unit_id: String = conn.query_row(
        "SELECT unit_id FROM messages WHERE id = ?1",
        [message_id],
        |row| row.get(0),
    )?;
    conn.execute(
        "UPDATE messages SET body = ?1 WHERE id = ?2",
        params![body, message_id],
    )?;
    touch_unit(conn, &unit_id)?;
    Ok(())
}

pub fn add_message(conn: &Connection, unit_id: &str, role: Option<String>) -> AppResult<String> {
    let role = role.unwrap_or_else(|| "user".into());
    validate_role(&role)?;
    let position: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM messages WHERE unit_id = ?1",
        [unit_id],
        |row| row.get(0),
    )?;
    let id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO messages(id, unit_id, position, role, body) VALUES (?1, ?2, ?3, ?4, '')",
        params![id, unit_id, position, role],
    )?;
    touch_unit(conn, unit_id)?;
    Ok(id)
}

pub fn delete_message(conn: &Connection, data_dir: &Path, message_id: &str) -> AppResult<()> {
    let unit_id: String = conn.query_row(
        "SELECT unit_id FROM messages WHERE id = ?1",
        [message_id],
        |row| row.get(0),
    )?;
    let count: i64 = conn.query_row(
        "SELECT COUNT(*) FROM messages WHERE unit_id = ?1",
        [&unit_id],
        |row| row.get(0),
    )?;
    if count <= 1 {
        return Err(AppError::msg("单元至少保留一条消息"));
    }
    for att in list_attachments(conn, "message", message_id)? {
        delete_attachment_files(data_dir, &att);
        conn.execute("DELETE FROM attachments WHERE id = ?1", [&att.id])?;
    }
    conn.execute("DELETE FROM messages WHERE id = ?1", [message_id])?;
    let ids = {
        let mut stmt =
            conn.prepare("SELECT id FROM messages WHERE unit_id = ?1 ORDER BY position ASC")?;
        let rows = stmt.query_map([&unit_id], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for (pos, id) in ids.iter().enumerate() {
        conn.execute(
            "UPDATE messages SET position = ?1 WHERE id = ?2",
            params![pos as i64, id],
        )?;
    }
    touch_unit(conn, &unit_id)?;
    Ok(())
}

pub fn delete_unit(conn: &Connection, data_dir: &Path, unit_id: &str) -> AppResult<()> {
    let message_ids = {
        let mut stmt = conn.prepare("SELECT id FROM messages WHERE unit_id = ?1")?;
        let rows = stmt.query_map([unit_id], |row| row.get::<_, String>(0))?;
        rows.collect::<Result<Vec<_>, _>>()?
    };
    for message_id in message_ids {
        for att in list_attachments(conn, "message", &message_id)? {
            delete_attachment_files(data_dir, &att);
            conn.execute("DELETE FROM attachments WHERE id = ?1", [&att.id])?;
        }
    }
    conn.execute("DELETE FROM units WHERE id = ?1", [unit_id])?;
    Ok(())
}

pub fn save_draft(conn: &Connection, conversation_id: &str, body: &str) -> AppResult<()> {
    conn.execute(
        "INSERT INTO drafts(conversation_id, body) VALUES (?1, ?2)
         ON CONFLICT(conversation_id) DO UPDATE SET body = excluded.body",
        params![conversation_id, body],
    )?;
    Ok(())
}

pub fn get_draft(conn: &Connection, conversation_id: &str) -> AppResult<Draft> {
    let body: String = conn
        .query_row(
            "SELECT body FROM drafts WHERE conversation_id = ?1",
            [conversation_id],
            |row| row.get(0),
        )
        .optional()?
        .unwrap_or_default();
    Ok(Draft {
        conversation_id: conversation_id.to_string(),
        body,
        attachments: list_attachments(conn, "draft", conversation_id)?,
    })
}

pub fn add_file_attachment(
    conn: &Connection,
    data_dir: &Path,
    owner_kind: &str,
    owner_id: &str,
    source_path: &str,
) -> AppResult<Attachment> {
    let source = PathBuf::from(source_path);
    if !source.exists() {
        return Err(AppError::msg("找不到要添加的文件"));
    }
    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("未命名文件")
        .to_string();
    let mime = mime_guess::from_path(&source)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    let kind = if mime.starts_with("image/") {
        "image"
    } else {
        "file"
    };
    let id = uuid::Uuid::new_v4().to_string();
    let stored = attachment_dir(data_dir).join(&id);
    fs::create_dir_all(attachment_dir(data_dir))?;
    fs::copy(&source, &stored)?;
    let position = next_attachment_position(conn, owner_kind, owner_id)?;
    conn.execute(
        "INSERT INTO attachments(id, owner_kind, owner_id, kind, name, mime, stored_path, text_content, position)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, NULL, ?8)",
        params![
            id,
            owner_kind,
            owner_id,
            kind,
            name,
            mime,
            stored.to_string_lossy().to_string(),
            position
        ],
    )?;
    touch_owner(conn, owner_kind, owner_id)?;
    get_attachment(conn, &id)
}

pub fn add_text_attachment(
    conn: &Connection,
    owner_kind: &str,
    owner_id: &str,
    name: Option<String>,
    text: &str,
) -> AppResult<Attachment> {
    let id = uuid::Uuid::new_v4().to_string();
    let position = next_attachment_position(conn, owner_kind, owner_id)?;
    let name = name
        .map(|n| n.trim().to_string())
        .filter(|n| !n.is_empty())
        .unwrap_or_else(|| "粘贴文本".into());
    conn.execute(
        "INSERT INTO attachments(id, owner_kind, owner_id, kind, name, mime, stored_path, text_content, position)
         VALUES (?1, ?2, ?3, 'text', ?4, 'text/plain', NULL, ?5, ?6)",
        params![id, owner_kind, owner_id, name, text, position],
    )?;
    touch_owner(conn, owner_kind, owner_id)?;
    get_attachment(conn, &id)
}

pub fn update_text_attachment(conn: &Connection, attachment_id: &str, text: &str) -> AppResult<()> {
    let att = get_attachment(conn, attachment_id)?;
    if att.kind != "text" {
        return Err(AppError::msg("只有文本附件可以直接改内容"));
    }
    conn.execute(
        "UPDATE attachments SET text_content = ?1 WHERE id = ?2",
        params![text, attachment_id],
    )?;
    touch_owner(conn, &att.owner_kind, &att.owner_id)?;
    Ok(())
}

pub fn replace_attachment_file(
    conn: &Connection,
    data_dir: &Path,
    attachment_id: &str,
    source_path: &str,
) -> AppResult<Attachment> {
    let att = get_attachment(conn, attachment_id)?;
    if att.kind == "text" {
        return Err(AppError::msg("文本附件请直接修改内容"));
    }
    let source = PathBuf::from(source_path);
    if !source.exists() {
        return Err(AppError::msg("找不到要替换的文件"));
    }
    delete_attachment_files(data_dir, &att);
    let name = source
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or("未命名文件")
        .to_string();
    let mime = mime_guess::from_path(&source)
        .first_or_octet_stream()
        .essence_str()
        .to_string();
    let kind = if mime.starts_with("image/") {
        "image"
    } else {
        "file"
    };
    let stored = attachment_dir(data_dir).join(attachment_id);
    fs::create_dir_all(attachment_dir(data_dir))?;
    fs::copy(&source, &stored)?;
    conn.execute(
        "UPDATE attachments SET kind = ?1, name = ?2, mime = ?3, stored_path = ?4, text_content = NULL
         WHERE id = ?5",
        params![
            kind,
            name,
            mime,
            stored.to_string_lossy().to_string(),
            attachment_id
        ],
    )?;
    touch_owner(conn, &att.owner_kind, &att.owner_id)?;
    get_attachment(conn, attachment_id)
}

pub fn delete_attachment(conn: &Connection, data_dir: &Path, attachment_id: &str) -> AppResult<()> {
    let att = get_attachment(conn, attachment_id)?;
    delete_attachment_files(data_dir, &att);
    conn.execute("DELETE FROM attachments WHERE id = ?1", [attachment_id])?;
    touch_owner(conn, &att.owner_kind, &att.owner_id)?;
    Ok(())
}

pub fn get_attachment(conn: &Connection, id: &str) -> AppResult<Attachment> {
    conn.query_row(
        "SELECT id, owner_kind, owner_id, kind, name, mime, stored_path, text_content, position
         FROM attachments WHERE id = ?1",
        [id],
        map_attachment,
    )
    .map_err(|_| AppError::msg("附件不存在"))
}

pub fn attachment_data_url(att: &Attachment) -> AppResult<Option<String>> {
    if att.kind == "text" {
        return Ok(None);
    }
    let Some(path) = &att.stored_path else {
        return Ok(None);
    };
    let bytes = fs::read(path)?;
    let encoded = base64::Engine::encode(&base64::engine::general_purpose::STANDARD, bytes);
    Ok(Some(format!("data:{};base64,{}", att.mime, encoded)))
}

pub fn move_draft_attachments_to_message(
    conn: &Connection,
    conversation_id: &str,
    message_id: &str,
) -> AppResult<()> {
    conn.execute(
        "UPDATE attachments SET owner_kind = 'message', owner_id = ?1
         WHERE owner_kind = 'draft' AND owner_id = ?2",
        params![message_id, conversation_id],
    )?;
    Ok(())
}

pub fn first_user_message_id(conn: &Connection, unit_id: &str) -> AppResult<String> {
    conn.query_row(
        "SELECT id FROM messages WHERE unit_id = ?1 AND role = 'user' ORDER BY position ASC LIMIT 1",
        [unit_id],
        |row| row.get(0),
    )
    .or_else(|_| {
        conn.query_row(
            "SELECT id FROM messages WHERE unit_id = ?1 ORDER BY position ASC LIMIT 1",
            [unit_id],
            |row| row.get(0),
        )
    })
    .map_err(Into::into)
}

pub fn list_aliases(conn: &Connection, unit_id: &str) -> AppResult<Vec<Alias>> {
    let mut stmt = conn.prepare(
        "SELECT id, unit_id, phrase, position FROM aliases WHERE unit_id = ?1 ORDER BY position ASC",
    )?;
    let rows = stmt.query_map([unit_id], |row| {
        Ok(Alias {
            id: row.get(0)?,
            unit_id: row.get(1)?,
            phrase: row.get(2)?,
            position: row.get(3)?,
        })
    })?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

pub fn add_alias(conn: &Connection, unit_id: &str, phrase: &str) -> AppResult<Alias> {
    let phrase = phrase.trim();
    if phrase.is_empty() {
        return Err(AppError::msg("简称不能为空"));
    }
    let position: i64 = conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM aliases WHERE unit_id = ?1",
        [unit_id],
        |row| row.get(0),
    )?;
    let id = uuid::Uuid::new_v4().to_string();
    conn.execute(
        "INSERT INTO aliases(id, unit_id, phrase, position) VALUES (?1, ?2, ?3, ?4)",
        params![id, unit_id, phrase, position],
    )?;
    touch_unit(conn, unit_id)?;
    Ok(Alias {
        id,
        unit_id: unit_id.to_string(),
        phrase: phrase.to_string(),
        position,
    })
}

pub fn delete_alias(conn: &Connection, alias_id: &str) -> AppResult<()> {
    let unit_id: String = conn.query_row(
        "SELECT unit_id FROM aliases WHERE id = ?1",
        [alias_id],
        |row| row.get(0),
    )?;
    conn.execute("DELETE FROM aliases WHERE id = ?1", [alias_id])?;
    touch_unit(conn, &unit_id)?;
    Ok(())
}

pub fn alias_summary(conn: &Connection, conversation_id: &str) -> AppResult<Vec<AliasSummaryItem>> {
    let pool = list_pool(conn, conversation_id)?;
    let mut items = Vec::new();
    for pool_item in pool {
        let preview = preview_of(&pool_item.unit);
        for alias in pool_item.unit.aliases {
            items.push(AliasSummaryItem {
                unit_id: pool_item.unit.id.clone(),
                unit_preview: preview.clone(),
                phrase: alias.phrase,
            });
        }
    }
    Ok(items)
}

pub fn latest_unit_id(conn: &Connection, conversation_id: &str) -> AppResult<Option<String>> {
    conn.query_row(
        "SELECT id FROM units WHERE source_conversation_id = ?1 ORDER BY created_at DESC LIMIT 1",
        [conversation_id],
        |row| row.get(0),
    )
    .optional()
    .map_err(Into::into)
}

fn next_attachment_position(conn: &Connection, owner_kind: &str, owner_id: &str) -> AppResult<i64> {
    conn.query_row(
        "SELECT COALESCE(MAX(position), -1) + 1 FROM attachments WHERE owner_kind = ?1 AND owner_id = ?2",
        params![owner_kind, owner_id],
        |row| row.get(0),
    )
    .map_err(Into::into)
}

fn attachment_dir(data_dir: &Path) -> PathBuf {
    data_dir.join("attachments")
}

fn delete_attachment_files(data_dir: &Path, att: &Attachment) {
    if let Some(path) = &att.stored_path {
        let _ = fs::remove_file(path);
    } else {
        let _ = fs::remove_file(attachment_dir(data_dir).join(&att.id));
    }
}

fn validate_role(role: &str) -> AppResult<()> {
    match role {
        "system" | "user" | "assistant" => Ok(()),
        _ => Err(AppError::msg("角色只能是系统、用户或助手")),
    }
}

fn touch_unit(conn: &Connection, unit_id: &str) -> AppResult<()> {
    conn.execute(
        "UPDATE units SET updated_at = ?1 WHERE id = ?2",
        params![now(), unit_id],
    )?;
    Ok(())
}

fn touch_conversation(conn: &Connection, conversation_id: &str) -> AppResult<()> {
    conn.execute(
        "UPDATE conversations SET updated_at = ?1 WHERE id = ?2",
        params![now(), conversation_id],
    )?;
    Ok(())
}

fn touch_owner(conn: &Connection, owner_kind: &str, owner_id: &str) -> AppResult<()> {
    if owner_kind == "message" {
        let unit_id: String = conn.query_row(
            "SELECT unit_id FROM messages WHERE id = ?1",
            [owner_id],
            |row| row.get(0),
        )?;
        touch_unit(conn, &unit_id)?;
    }
    Ok(())
}

pub fn workspace(conn: &Connection, token_status: Option<TokenStatus>) -> AppResult<Workspace> {
    let settings = settings_view(conn)?;
    let current = settings.current_conversation_id.clone();
    let pool = if let Some(id) = &current {
        list_pool(conn, id)?
    } else {
        Vec::new()
    };
    let draft = if let Some(id) = &current {
        Some(get_draft(conn, id)?)
    } else {
        None
    };
    let alias_summary = if let Some(id) = &current {
        alias_summary(conn, id)?
    } else {
        Vec::new()
    };
    let latest_unit_id = if let Some(id) = &current {
        latest_unit_id(conn, id)?
    } else {
        None
    };
    Ok(Workspace {
        settings,
        conversations: list_conversations(conn)?,
        groups: list_groups(conn)?,
        current_conversation_id: current,
        pool,
        draft,
        token_status,
        alias_summary,
        latest_unit_id,
    })
}
