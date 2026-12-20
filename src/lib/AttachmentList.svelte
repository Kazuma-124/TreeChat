<script lang="ts">
  import { open } from "@tauri-apps/plugin-dialog";
  import { api } from "./api";
  import type { Attachment } from "./types";

  let {
    attachments,
    ownerKind,
    ownerId,
    disabled = false,
    onchange,
  }: {
    attachments: Attachment[];
    ownerKind: string;
    ownerId: string;
    disabled?: boolean;
    onchange: () => Promise<void> | void;
  } = $props();

  let editingId = $state<string | null>(null);
  let editingText = $state("");
  let previews = $state<Record<string, string>>({});
  let error = $state("");

  $effect(() => {
    for (const att of attachments) {
      if (att.kind === "image" && !previews[att.id]) {
        api.previewAttachment(att.id).then((url) => {
          if (url) previews = { ...previews, [att.id]: url };
        });
      }
    }
  });

  async function pickFiles() {
    error = "";
    const selected = await open({ multiple: true });
    const paths = Array.isArray(selected) ? selected : selected ? [selected] : [];
    try {
      for (const path of paths) {
        await api.addFileAttachment(ownerKind, ownerId, path);
      }
      await onchange();
    } catch (err) {
      error = String(err);
    }
  }

  async function addClipboardText() {
    error = "";
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        error = "剪贴板里没有文本";
        return;
      }
      await api.addTextAttachment(ownerKind, ownerId, text);
      await onchange();
    } catch (err) {
      error = String(err);
    }
  }

  async function replaceFile(att: Attachment) {
    const selected = await open({ multiple: false });
    if (!selected || Array.isArray(selected)) return;
    await api.replaceAttachmentFile(att.id, selected);
    await onchange();
  }

  async function remove(att: Attachment) {
    await api.deleteAttachment(att.id);
    await onchange();
  }

  async function saveText(att: Attachment) {
    await api.updateTextAttachment(att.id, editingText);
    editingId = null;
    await onchange();
  }
</script>

<div class="stack">
  <div class="row">
    <strong>附件</strong>
    <span class="muted">和正文分开管理，发送时再合并</span>
    <span class="grow"></span>
    <button disabled={disabled} onclick={pickFiles}>添加文件</button>
    <button disabled={disabled} onclick={addClipboardText}>把剪贴板存为附件</button>
  </div>
  {#if error}<div class="error">{error}</div>{/if}
  {#each attachments as att}
    <div class="card stack">
      <div class="row">
        <span class="badge">{att.kind === "image" ? "图片" : att.kind === "text" ? "文本" : "文件"}</span>
        <span class="grow">{att.name}</span>
        {#if att.kind === "text"}
          <button disabled={disabled} onclick={() => { editingId = att.id; editingText = att.text_content ?? ""; }}>编辑</button>
        {:else}
          <button disabled={disabled} onclick={() => replaceFile(att)}>替换</button>
        {/if}
        <button class="danger" disabled={disabled} onclick={() => remove(att)}>删除</button>
      </div>
      {#if att.kind === "image" && previews[att.id]}
        <img class="preview-img" src={previews[att.id]} alt={att.name} />
      {/if}
      {#if att.kind === "text" && editingId === att.id}
        <textarea rows="6" bind:value={editingText}></textarea>
        <div class="row">
          <button class="primary" onclick={() => saveText(att)}>保存文本</button>
          <button onclick={() => (editingId = null)}>取消</button>
        </div>
      {:else if att.kind === "text"}
        <div class="muted">{(att.text_content ?? "").slice(0, 180)}</div>
      {/if}
    </div>
  {/each}
</div>
