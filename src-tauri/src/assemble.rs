use crate::error::AppResult;
use crate::models::{Attachment, Draft, Message, PoolItem};
use crate::store;
use rusqlite::Connection;
use serde_json::{json, Value};

pub fn build_input(
    _conn: &Connection,
    pool: &[PoolItem],
    draft: Option<&Draft>,
) -> AppResult<Vec<Value>> {
    let mut input = Vec::new();
    for item in pool {
        for message in &item.unit.messages {
            input.push(message_to_input(message)?);
        }
    }
    if let Some(draft) = draft {
        if !draft.body.trim().is_empty() || !draft.attachments.is_empty() {
            input.push(draft_to_input(draft)?);
        }
    }
    Ok(input)
}

pub fn pool_only_input(pool: &[PoolItem]) -> AppResult<Vec<Value>> {
    let mut input = Vec::new();
    for item in pool {
        for message in &item.unit.messages {
            input.push(message_to_input(message)?);
        }
    }
    Ok(input)
}

fn message_to_input(message: &Message) -> AppResult<Value> {
    parts_to_message(&message.role, &message.body, &message.attachments)
}

fn draft_to_input(draft: &Draft) -> AppResult<Value> {
    parts_to_message("user", &draft.body, &draft.attachments)
}

fn parts_to_message(role: &str, body: &str, attachments: &[Attachment]) -> AppResult<Value> {
    let mut text = body.to_string();
    let mut media = Vec::new();
    for att in attachments {
        match att.kind.as_str() {
            "text" => {
                if !text.is_empty() {
                    text.push_str("\n\n");
                }
                text.push_str(&format!(
                    "[附件: {}]\n{}",
                    att.name,
                    att.text_content.clone().unwrap_or_default()
                ));
            }
            "image" => {
                if let Some(url) = store::attachment_data_url(att)? {
                    media.push(json!({
                        "type": "input_image",
                        "image_url": url
                    }));
                }
            }
            _ => {
                if let Some(url) = store::attachment_data_url(att)? {
                    media.push(json!({
                        "type": "input_file",
                        "filename": att.name,
                        "file_data": url
                    }));
                }
            }
        }
    }

    if media.is_empty() {
        return Ok(json!({
            "role": role,
            "content": text
        }));
    }

    let text_type = if role == "assistant" {
        "output_text"
    } else {
        "input_text"
    };
    let mut content = vec![json!({
        "type": text_type,
        "text": text
    })];
    content.extend(media);
    Ok(json!({
        "role": role,
        "content": content
    }))
}

pub fn estimate_tokens(input: &[Value]) -> i64 {
    let mut total = 8;
    for item in input {
        total += 6;
        total += estimate_value(item);
    }
    total
}

fn estimate_value(value: &Value) -> i64 {
    match value {
        Value::String(text) => estimate_text(text),
        Value::Array(items) => items.iter().map(estimate_value).sum(),
        Value::Object(map) => {
            let mut total = 0;
            if let Some(Value::String(kind)) = map.get("type") {
                if kind == "input_image" {
                    total += 850;
                } else if kind == "input_file" {
                    total += 1200;
                }
            }
            for (key, child) in map {
                if key == "image_url" || key == "file_data" {
                    continue;
                }
                total += estimate_value(child);
            }
            total
        }
        _ => 0,
    }
}

fn estimate_text(text: &str) -> i64 {
    let mut cjk = 0i64;
    let mut other = 0i64;
    for ch in text.chars() {
        if ch.is_whitespace() {
            continue;
        }
        if (ch as u32) > 0x2E80 {
            cjk += 1;
        } else {
            other += 1;
        }
    }
    cjk + (other + 3) / 4
}

pub fn has_sendable_draft(draft: &Draft) -> bool {
    !draft.body.trim().is_empty() || !draft.attachments.is_empty()
}

pub fn empty_input() -> Vec<Value> {
    vec![json!({"role": "user", "content": ""})]
}

#[allow(dead_code)]
pub fn conn_build(
    conn: &Connection,
    conversation_id: &str,
    include_draft: bool,
) -> AppResult<Vec<Value>> {
    let pool = store::list_pool(conn, conversation_id)?;
    if include_draft {
        let draft = store::get_draft(conn, conversation_id)?;
        build_input(conn, &pool, Some(&draft))
    } else {
        pool_only_input(&pool)
    }
}
