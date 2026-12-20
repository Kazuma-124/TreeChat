use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingsView {
    pub has_api_key: bool,
    pub api_base: String,
    pub model: String,
    pub context_window: i64,
    pub window_margin: i64,
    pub current_conversation_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SettingsUpdate {
    pub api_key: Option<String>,
    pub api_base: Option<String>,
    pub model: Option<String>,
    pub context_window: Option<i64>,
    pub window_margin: Option<i64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Conversation {
    pub id: String,
    pub title: String,
    pub operation_rule: String,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Group {
    pub id: String,
    pub kind: String,
    pub conversation_id: Option<String>,
    pub name: String,
    pub is_default: bool,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Attachment {
    pub id: String,
    pub owner_kind: String,
    pub owner_id: String,
    pub kind: String,
    pub name: String,
    pub mime: String,
    pub stored_path: Option<String>,
    pub text_content: Option<String>,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Message {
    pub id: String,
    pub unit_id: String,
    pub position: i64,
    pub role: String,
    pub body: String,
    pub attachments: Vec<Attachment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Alias {
    pub id: String,
    pub unit_id: String,
    pub phrase: String,
    pub position: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnitRef {
    pub conversation_id: String,
    pub conversation_title: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Unit {
    pub id: String,
    pub source_conversation_id: Option<String>,
    pub home_group_id: String,
    pub created_at: String,
    pub updated_at: String,
    pub messages: Vec<Message>,
    pub aliases: Vec<Alias>,
    pub refs: Vec<UnitRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct UnitSummary {
    pub id: String,
    pub preview: String,
    pub source_conversation_id: Option<String>,
    pub home_group_id: String,
    pub created_at: String,
    pub updated_at: String,
    pub message_count: i64,
    pub ref_count: i64,
    pub refs: Vec<UnitRef>,
    pub in_current_pool: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GroupItemNode {
    pub item_id: String,
    pub group_id: String,
    pub parent_id: Option<String>,
    pub position: i64,
    pub unit: UnitSummary,
    pub children: Vec<GroupItemNode>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PoolItem {
    pub item_id: String,
    pub position: i64,
    pub unit: Unit,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Draft {
    pub conversation_id: String,
    pub body: String,
    pub attachments: Vec<Attachment>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TokenStatus {
    pub pool_tokens: i64,
    pub send_tokens: i64,
    pub context_window: i64,
    pub window_margin: i64,
    pub exact: bool,
    pub lock_input: bool,
    pub can_send: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AliasSummaryItem {
    pub unit_id: String,
    pub unit_preview: String,
    pub phrase: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Workspace {
    pub settings: SettingsView,
    pub conversations: Vec<Conversation>,
    pub groups: Vec<Group>,
    pub current_conversation_id: Option<String>,
    pub pool: Vec<PoolItem>,
    pub draft: Option<Draft>,
    pub token_status: Option<TokenStatus>,
    pub alias_summary: Vec<AliasSummaryItem>,
    pub latest_unit_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateUnitInput {
    pub group_id: Option<String>,
    pub messages: Vec<CreateMessageInput>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CreateMessageInput {
    pub role: String,
    pub body: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MoveGroupItemInput {
    pub item_id: String,
    pub parent_id: Option<String>,
    pub index: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SendEvent {
    pub conversation_id: String,
    pub kind: String,
    pub text: Option<String>,
    pub unit_id: Option<String>,
    pub error: Option<String>,
}
