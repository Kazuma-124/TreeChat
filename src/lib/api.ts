import { invoke } from "@tauri-apps/api/core";
import type {
  Attachment,
  GroupItemNode,
  SettingsUpdate,
  SettingsView,
  TokenStatus,
  Unit,
  Workspace,
} from "./types";

export interface CreateUnitPayload {
  group_id?: string | null;
  messages: { role: string; body: string }[];
}

export const api = {
  workspace: () => invoke<Workspace>("get_workspace"),
  updateSettings: (update: SettingsUpdate) => invoke<SettingsView>("update_settings", { update }),
  createConversation: (title?: string) => invoke<string>("create_conversation", { title: title ?? null }),
  renameConversation: (id: string, title: string) => invoke<void>("rename_conversation", { id, title }),
  selectConversation: (id: string) => invoke<void>("select_conversation", { id }),
  deleteConversation: (id: string) => invoke<void>("delete_conversation", { id }),
  createUserGroup: (name: string) => invoke<string>("create_user_group", { name }),
  renameGroup: (id: string, name: string) => invoke<void>("rename_group", { id, name }),
  deleteUserGroup: (id: string) => invoke<void>("delete_user_group", { id }),
  listGroupTree: (groupId: string) => invoke<GroupItemNode[]>("list_group_tree", { groupId }),
  getUnit: (unitId: string) => invoke<Unit>("get_unit", { unitId }),
  createUnit: (input: CreateUnitPayload) => invoke<string>("create_unit", { input }),
  deleteUnit: (unitId: string) => invoke<void>("delete_unit", { unitId }),
  addUnitsToPool: (conversationId: string, unitIds: string[]) =>
    invoke<void>("add_units_to_pool", { conversationId, unitIds }),
  removeFromPool: (conversationId: string, unitId: string) =>
    invoke<void>("remove_from_pool", { conversationId, unitId }),
  reorderPool: (conversationId: string, unitIds: string[]) =>
    invoke<void>("reorder_pool", { conversationId, unitIds }),
  addUnitToGroup: (groupId: string, unitId: string) =>
    invoke<void>("add_unit_to_group", { groupId, unitId }),
  removeUnitFromGroup: (groupId: string, unitId: string) =>
    invoke<void>("remove_unit_from_group", { groupId, unitId }),
  moveGroupItem: (itemId: string, parentId: string | null, index: number) =>
    invoke<void>("move_group_item", { input: { item_id: itemId, parent_id: parentId, index } }),
  pathUnitIds: (itemId: string) => invoke<string[]>("path_unit_ids", { itemId }),
  updateMessageRole: (messageId: string, role: string) =>
    invoke<void>("update_message_role", { messageId, role }),
  updateMessageBody: (messageId: string, body: string) =>
    invoke<void>("update_message_body", { messageId, body }),
  addMessage: (unitId: string, role?: string) => invoke<string>("add_message", { unitId, role: role ?? "user" }),
  deleteMessage: (messageId: string) => invoke<void>("delete_message", { messageId }),
  saveDraft: (conversationId: string, body: string) => invoke<void>("save_draft", { conversationId, body }),
  addFileAttachment: (ownerKind: string, ownerId: string, sourcePath: string) =>
    invoke<Attachment>("add_file_attachment", { ownerKind, ownerId, sourcePath }),
  addTextAttachment: (ownerKind: string, ownerId: string, text: string, name?: string) =>
    invoke<Attachment>("add_text_attachment", { ownerKind, ownerId, name: name ?? null, text }),
  updateTextAttachment: (attachmentId: string, text: string) =>
    invoke<void>("update_text_attachment", { attachmentId, text }),
  replaceAttachmentFile: (attachmentId: string, sourcePath: string) =>
    invoke<Attachment>("replace_attachment_file", { attachmentId, sourcePath }),
  deleteAttachment: (attachmentId: string) => invoke<void>("delete_attachment", { attachmentId }),
  previewAttachment: (attachmentId: string) => invoke<string | null>("preview_attachment", { attachmentId }),
  addAlias: (unitId: string, phrase: string) => invoke("add_alias", { unitId, phrase }),
  deleteAlias: (aliasId: string) => invoke<void>("delete_alias", { aliasId }),
  countTokens: () => invoke<TokenStatus>("count_tokens"),
  sendMessage: () => invoke<string>("send_message"),
};
