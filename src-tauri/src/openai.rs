use crate::error::{AppError, AppResult};
use futures_util::StreamExt;
use serde_json::{json, Value};

pub struct OpenAiConfig {
    pub api_key: String,
    pub api_base: String,
    pub model: String,
}

pub async fn count_input_tokens(
    client: &reqwest::Client,
    config: &OpenAiConfig,
    input: &[Value],
) -> AppResult<i64> {
    let url = format!("{}/responses/input_tokens", config.api_base.trim_end_matches('/'));
    let response = client
        .post(url)
        .bearer_auth(&config.api_key)
        .json(&json!({
            "model": config.model,
            "input": input
        }))
        .send()
        .await?;
    let status = response.status();
    let body: Value = response.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        return Err(AppError::msg(extract_error(&body, status.as_u16())));
    }
    body.get("input_tokens")
        .and_then(|v| v.as_i64())
        .ok_or_else(|| AppError::msg("token 计数接口没有返回 input_tokens"))
}

pub async fn stream_response<F>(
    client: &reqwest::Client,
    config: &OpenAiConfig,
    input: &[Value],
    mut on_delta: F,
) -> AppResult<String>
where
    F: FnMut(&str),
{
    let url = format!("{}/responses", config.api_base.trim_end_matches('/'));
    let response = client
        .post(url)
        .bearer_auth(&config.api_key)
        .json(&json!({
            "model": config.model,
            "input": input,
            "stream": true
        }))
        .send()
        .await?;
    let status = response.status();
    if !status.is_success() {
        let body: Value = response.json().await.unwrap_or(Value::Null);
        return Err(AppError::msg(extract_error(&body, status.as_u16())));
    }

    let mut stream = response.bytes_stream();
    let mut buffer = String::new();
    let mut output = String::new();
    let mut completed = false;
    let mut failed: Option<String> = None;

    while let Some(chunk) = stream.next().await {
        let chunk = chunk?;
        buffer.push_str(&String::from_utf8_lossy(&chunk));
        while let Some(index) = buffer.find('\n') {
            let mut line = buffer[..index].to_string();
            buffer = buffer[index + 1..].to_string();
            if line.ends_with('\r') {
                line.pop();
            }
            if let Some(data) = line.strip_prefix("data:") {
                let data = data.trim();
                if data.is_empty() || data == "[DONE]" {
                    continue;
                }
                let event: Value = serde_json::from_str(data).unwrap_or(Value::Null);
                let kind = event.get("type").and_then(|v| v.as_str()).unwrap_or("");
                match kind {
                    "response.output_text.delta" => {
                        if let Some(delta) = event.get("delta").and_then(|v| v.as_str()) {
                            output.push_str(delta);
                            on_delta(delta);
                        }
                    }
                    "response.completed" => {
                        completed = true;
                        if output.is_empty() {
                            if let Some(text) = extract_output_text(&event) {
                                output = text;
                            }
                        }
                    }
                    "response.failed" | "response.incomplete" | "error" => {
                        failed = Some(extract_error(&event, 0));
                    }
                    _ => {}
                }
            }
        }
    }

    if let Some(error) = failed {
        return Err(AppError::msg(error));
    }
    if !completed && output.is_empty() {
        return Err(AppError::msg("模型没有返回完整回复"));
    }
    Ok(output)
}

fn extract_output_text(event: &Value) -> Option<String> {
    let output = event.pointer("/response/output")?.as_array()?;
    let mut text = String::new();
    for item in output {
        if item.get("type").and_then(|v| v.as_str()) != Some("message") {
            continue;
        }
        if let Some(parts) = item.get("content").and_then(|v| v.as_array()) {
            for part in parts {
                if part.get("type").and_then(|v| v.as_str()) == Some("output_text") {
                    if let Some(piece) = part.get("text").and_then(|v| v.as_str()) {
                        text.push_str(piece);
                    }
                }
            }
        }
    }
    if text.is_empty() {
        None
    } else {
        Some(text)
    }
}

fn extract_error(body: &Value, status: u16) -> String {
    if let Some(message) = body.pointer("/error/message").and_then(|v| v.as_str()) {
        return message.to_string();
    }
    if let Some(message) = body.get("message").and_then(|v| v.as_str()) {
        return message.to_string();
    }
    if status > 0 {
        format!("接口请求失败（HTTP {status}）")
    } else {
        "模型回复失败".into()
    }
}
