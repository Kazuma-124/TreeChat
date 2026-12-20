<script lang="ts">
  import { api } from "./api";
  import AttachmentList from "./AttachmentList.svelte";
  import { ROLE_LABELS, type Group, type Unit } from "./types";

  let {
    unit,
    groups,
    onclose,
    onchange,
  }: {
    unit: Unit;
    groups: Group[];
    onclose: () => void;
    onchange: () => Promise<void> | void;
  } = $props();

  let aliasDraft = $state("");
  let error = $state("");
  let targetGroup = $state("");
  $effect(() => {
    targetGroup = unit.home_group_id;
  });

  async function refreshUnit() {
    await onchange();
  }

  async function changeRole(messageId: string, role: string) {
    await api.updateMessageRole(messageId, role);
    await refreshUnit();
  }

  async function changeBody(messageId: string, body: string) {
    await api.updateMessageBody(messageId, body);
    await refreshUnit();
  }

  async function addMessage() {
    await api.addMessage(unit.id, "user");
    await refreshUnit();
  }

  async function removeMessage(messageId: string) {
    try {
      await api.deleteMessage(messageId);
      await refreshUnit();
    } catch (err) {
      error = String(err);
    }
  }

  async function addAlias() {
    if (!aliasDraft.trim()) return;
    await api.addAlias(unit.id, aliasDraft.trim());
    aliasDraft = "";
    await refreshUnit();
  }

  async function removeAlias(id: string) {
    await api.deleteAlias(id);
    await refreshUnit();
  }

  async function placeInGroup() {
    await api.addUnitToGroup(targetGroup, unit.id);
    await refreshUnit();
  }

  async function destroy() {
    const refs = unit.refs.map((item) => item.conversation_title).join("、") || "无";
    if (!confirm(`删除后所有池子都会去掉这个单元。当前引用：${refs}。确定删除？`)) return;
    await api.deleteUnit(unit.id);
    onclose();
    await onchange();
  }
</script>

<div class="modal-backdrop" onclick={onclose}>
  <div class="modal stack" onclick={(event) => event.stopPropagation()}>
    <div class="row">
      <h2>编辑上下文单元</h2>
      <span class="grow"></span>
      <button onclick={onclose}>关闭</button>
    </div>
    <div class="muted">ID {unit.id}</div>
    <div class="muted">
      引用 {unit.refs.length}
      {#if unit.refs.length}
        · {unit.refs.map((item) => item.conversation_title).join("、")}
      {/if}
    </div>
    {#if error}<div class="error">{error}</div>{/if}

    {#each unit.messages as message}
      <div class="card stack">
        <div class="row">
          <select value={message.role} onchange={(event) => changeRole(message.id, event.currentTarget.value)}>
            <option value="system">{ROLE_LABELS.system}</option>
            <option value="user">{ROLE_LABELS.user}</option>
            <option value="assistant">{ROLE_LABELS.assistant}</option>
          </select>
          <span class="grow"></span>
          <button class="danger" onclick={() => removeMessage(message.id)}>删除消息</button>
        </div>
        <textarea
          rows="5"
          value={message.body}
          onchange={(event) => changeBody(message.id, event.currentTarget.value)}
        ></textarea>
        <AttachmentList
          attachments={message.attachments}
          ownerKind="message"
          ownerId={message.id}
          onchange={refreshUnit}
        />
      </div>
    {/each}

    <button onclick={addMessage}>添加消息</button>

    <div class="card stack">
      <strong>简称记事本</strong>
      <div class="muted">由你手写这个单元里值得保留的名词、短语。</div>
      <div class="row">
        <input bind:value={aliasDraft} placeholder="例如：窗口余量" />
        <button onclick={addAlias}>记下</button>
      </div>
      {#each unit.aliases as alias}
        <div class="row">
          <span class="grow">{alias.phrase}</span>
          <button onclick={() => navigator.clipboard.writeText(alias.phrase)}>复制</button>
          <button class="danger" onclick={() => removeAlias(alias.id)}>删除</button>
        </div>
      {/each}
    </div>

    <div class="card stack">
      <strong>放到分组</strong>
      <div class="row">
        <select bind:value={targetGroup}>
          {#each groups as group}
            <option value={group.id}>{group.name}</option>
          {/each}
        </select>
        <button onclick={placeInGroup}>加入该分组</button>
      </div>
    </div>

    <button class="danger" onclick={destroy}>删除这个单元</button>
  </div>
</div>
