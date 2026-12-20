export type Role = "system" | "user" | "assistant";

export interface SettingsView {
  has_api_key: boolean;
  api_base: string;
  model: string;
  context_window: number;
  window_margin: number;
  current_conversation_id: string | null;
}

export interface SettingsUpdate {
  api_key?: string | null;
  api_base?: string | null;
  model?: string | null;
  context_window?: number | null;
  window_margin?: number | null;
}

export interface Conversation {
  id: string;
  title: string;
  operation_rule: string;
  created_at: string;
  updated_at: string;
}

export interface Group {
  id: string;
  kind: "conversation" | "user" | string;
  conversation_id: string | null;
  name: string;
  is_default: boolean;
  created_at: string;
}

export interface Attachment {
  id: string;
  owner_kind: string;
  owner_id: string;
  kind: "image" | "file" | "text" | string;
  name: string;
  mime: string;
  stored_path: string | null;
  text_content: string | null;
  position: number;
}

export interface Message {
  id: string;
  unit_id: string;
  position: number;
  role: Role | string;
  body: string;
  attachments: Attachment[];
}

export interface Alias {
  id: string;
  unit_id: string;
  phrase: string;
  position: number;
}

export interface UnitRef {
  conversation_id: string;
  conversation_title: string;
}

export interface Unit {
  id: string;
  source_conversation_id: string | null;
  home_group_id: string;
  created_at: string;
  updated_at: string;
  messages: Message[];
  aliases: Alias[];
  refs: UnitRef[];
}

export interface UnitSummary {
  id: string;
  preview: string;
  source_conversation_id: string | null;
  home_group_id: string;
  created_at: string;
  updated_at: string;
  message_count: number;
  ref_count: number;
  refs: UnitRef[];
  in_current_pool: boolean;
}

export interface GroupItemNode {
  item_id: string;
  group_id: string;
  parent_id: string | null;
  position: number;
  unit: UnitSummary;
  children: GroupItemNode[];
}

export interface PoolItem {
  item_id: string;
  position: number;
  unit: Unit;
}

export interface Draft {
  conversation_id: string;
  body: string;
  attachments: Attachment[];
}

export interface TokenStatus {
  pool_tokens: number;
  send_tokens: number;
  context_window: number;
  window_margin: number;
  exact: boolean;
  lock_input: boolean;
  can_send: boolean;
  reason: string | null;
}

export interface AliasSummaryItem {
  unit_id: string;
  unit_preview: string;
  phrase: string;
}

export interface Workspace {
  settings: SettingsView;
  conversations: Conversation[];
  groups: Group[];
  current_conversation_id: string | null;
  pool: PoolItem[];
  draft: Draft | null;
  token_status: TokenStatus | null;
  alias_summary: AliasSummaryItem[];
  latest_unit_id: string | null;
}

export interface SendEvent {
  conversation_id: string;
  kind: "delta" | "done" | "error" | string;
  text: string | null;
  unit_id: string | null;
  error: string | null;
}

export const ROLE_LABELS: Record<string, string> = {
  system: "系统",
  user: "用户",
  assistant: "助手",
};
