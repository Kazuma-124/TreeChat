<script lang="ts">
  import { listen } from "@tauri-apps/api/event";
  import { onMount } from "svelte";
  import { api } from "$lib/api";
  import AttachmentList from "$lib/AttachmentList.svelte";
  import NestedList from "$lib/NestedList.svelte";
  import UnitEditor from "$lib/UnitEditor.svelte";
  import type {
    GroupItemNode,
    SendEvent,
    TokenStatus,
    Unit,
    Workspace,
  } from "$lib/types";

  let workspace = $state<Workspace | null>(null);
  let tree = $state<GroupItemNode[]>([]);
  let selectedGroupId = $state<string | null>(null);
  let selectedItemId = $state<string | null>(null);
  let selectedNode = $state<GroupItemNode | null>(null);
  let editingUnit = $state<Unit | null>(null);
  let tokenStatus = $state<TokenStatus | null>(null);
  let draftBody = $state("");
  let sending = $state(false);
  let streamText = $state("");
  let error = $state("");
  let showSettings = $state(false);
  let apiKey = $state("");
  let apiBase = $state("");
  let model = $state("");
  let contextWindow = $state(128000);
  let windowMargin = $state(10000);
  let newGroupName = $state("");
  let newUnitGroupId = $state("");
  let poolDrop = $state(false);
  let tokenTimer: ReturnType<typeof setTimeout> | null = null;

  const currentId = $derived(workspace?.current_conversation_id ?? null);
  const lockInput = $derived(Boolean(tokenStatus?.lock_input) || sending);

  onMount(() => {
    let unlisten: (() => void) | undefined;
    if ("__TAURI_INTERNALS__" in window) {
      listen<SendEvent>("send-event", (event) => {
        if (event.payload.conversation_id !== currentId) return;
        if (event.payload.kind === "delta" && event.payload.text) {
          streamText += event.payload.text;
        }
        if (event.payload.kind === "error") {
          error = event.payload.error ?? "发送失败";
        }
      }).then((fn) => {
        unlisten = fn;
      });
      refresh();
    } else {
      error = "请通过 TreeChat 桌面窗口打开。";
    }
    return () => unlisten?.();
  });

  async function refresh() {
    error = "";
    workspace = await api.workspace();
    if (!selectedGroupId) {
      selectedGroupId =
        workspace.groups.find((group) => group.conversation_id === workspace?.current_conversation_id)?.id ??
        workspace.groups[0]?.id ??
        null;
    }
    if (workspace.draft) draftBody = workspace.draft.body;
    apiBase = workspace.settings.api_base;
    model = workspace.settings.model;
    contextWindow = workspace.settings.context_window;
    windowMargin = workspace.settings.window_margin;
    newUnitGroupId =
      workspace.groups.find((group) => group.is_default)?.id ?? workspace.groups[0]?.id ?? "";
    await refreshTree();
    if (editingUnit) {
      editingUnit = await api.getUnit(editingUnit.id);
    }
    scheduleTokenCount();
  }

  async function refreshTree() {
    if (!selectedGroupId) {
      tree = [];
      return;
    }
    tree = await api.listGroupTree(selectedGroupId);
  }

  function scheduleTokenCount() {
    if (tokenTimer) clearTimeout(tokenTimer);
    tokenTimer = setTimeout(async () => {
      try {
        tokenStatus = await api.countTokens();
      } catch (err) {
        tokenStatus = null;
        error = String(err);
      }
    }, 350);
  }

  async function run(action: () => Promise<void>) {
    try {
      error = "";
      await action();
      await refresh();
    } catch (err) {
      error = String(err);
    }
  }

  async function saveDraft() {
    if (!currentId) return;
    await api.saveDraft(currentId, draftBody);
    scheduleTokenCount();
  }

  async function send() {
    if (!currentId || sending) return;
    sending = true;
    streamText = "";
    error = "";
    try {
      await api.saveDraft(currentId, draftBody);
      await api.sendMessage();
      draftBody = "";
      streamText = "";
      await refresh();
    } catch (err) {
      error = String(err);
    } finally {
      sending = false;
    }
  }

  async function openUnit(unitId: string) {
    editingUnit = await api.getUnit(unitId);
  }

  function findNode(nodes: GroupItemNode[], itemId: string): GroupItemNode | null {
    for (const node of nodes) {
      if (node.item_id === itemId) return node;
      const child = findNode(node.children, itemId);
      if (child) return child;
    }
    return null;
  }

  function siblingsOf(node: GroupItemNode): GroupItemNode[] {
    if (!node.parent_id) return tree;
    const parent = findNode(tree, node.parent_id);
    return parent?.children ?? [];
  }

  async function moveNode(node: GroupItemNode, parentId: string | null, index: number) {
    await api.moveGroupItem(node.item_id, parentId, index);
    await refreshTree();
  }
</script>

{#if !workspace}
  <div class="panel" style="margin: 24px; padding: 24px;">正在打开 TreeChat…</div>
{:else}
  <div class="app">
    <section class="panel">
      <div class="panel-head">
        <h2>对话</h2>
        <span class="grow"></span>
        <button onclick={() => run(() => api.createConversation().then(() => undefined))}>新建</button>
      </div>
      <div class="panel-body stack">
        {#each workspace.conversations as conversation}
          <div class="stack">
            <button
              class="list-item"
              class:active={conversation.id === workspace.current_conversation_id}
              onclick={() => run(async () => {
                await api.selectConversation(conversation.id);
                selectedGroupId = workspace?.groups.find((group) => group.conversation_id === conversation.id)?.id ?? selectedGroupId;
              })}
            >
              {conversation.title}
            </button>
            <div class="row">
              <button onclick={() => {
                const title = prompt("对话名称", conversation.title);
                if (title) run(() => api.renameConversation(conversation.id, title));
              }}>改名</button>
              <button class="danger" onclick={() => {
                if (confirm("删除对话不会删除全局单元。确定删除？")) {
                  run(() => api.deleteConversation(conversation.id));
                }
              }}>删除</button>
            </div>
          </div>
        {/each}
      </div>
      <div class="panel-head">
        <button class="grow" onclick={() => (showSettings = true)}>设置</button>
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>对话上下文池</h2>
        <span class="grow"></span>
        {#if tokenStatus}
          <span class={tokenStatus.lock_input || !tokenStatus.can_send && tokenStatus.send_tokens > 0 ? "token-bad" : "token-ok"}>
            {tokenStatus.exact ? "精确" : "估算"}
            池 {tokenStatus.pool_tokens} / 发送 {tokenStatus.send_tokens}
            · 窗口 {tokenStatus.context_window} · 余量 {tokenStatus.window_margin}
          </span>
        {/if}
      </div>
      <div
        class="panel-body stack"
        class:dropzone={poolDrop}
        ondragover={(event) => { event.preventDefault(); poolDrop = true; }}
        ondragleave={() => (poolDrop = false)}
        ondrop={(event) => {
          event.preventDefault();
          poolDrop = false;
          const unitId = event.dataTransfer?.getData("text/unit-id");
          if (unitId && currentId) run(() => api.addUnitsToPool(currentId, [unitId]));
        }}
      >
        <div class="muted">发送顺序就是这里的列表顺序，本次输入永远在最后。把右侧单元拖进来即可入池。</div>
        {#if tokenStatus?.reason}<div class="error">{tokenStatus.reason}</div>{/if}
        {#each workspace.pool as item, index}
          <div class="card stack">
            <div class="row">
              <span class="badge">{index + 1}</span>
              <button class="grow list-item" onclick={() => openUnit(item.unit.id)}>{item.unit.messages.map((message) => message.body).filter(Boolean).join(" / ") || "空单元"}</button>
            </div>
            <div class="muted">
              引用 {item.unit.refs.length}
              {#if item.unit.refs.length}
                · {item.unit.refs.map((ref) => ref.conversation_title).join("、")}
              {/if}
            </div>
            {#if item.unit.aliases.length}
              <div class="row">
                {#each item.unit.aliases as alias}
                  <button onclick={() => navigator.clipboard.writeText(alias.phrase)}>{alias.phrase}</button>
                {/each}
              </div>
            {/if}
            <div class="unit-actions">
              <button disabled={index === 0} onclick={() => {
                const ids = workspace!.pool.map((poolItem) => poolItem.unit.id);
                [ids[index - 1], ids[index]] = [ids[index], ids[index - 1]];
                run(() => api.reorderPool(currentId!, ids));
              }}>上移</button>
              <button disabled={index === workspace.pool.length - 1} onclick={() => {
                const ids = workspace!.pool.map((poolItem) => poolItem.unit.id);
                [ids[index + 1], ids[index]] = [ids[index], ids[index + 1]];
                run(() => api.reorderPool(currentId!, ids));
              }}>下移</button>
              <button onclick={() => openUnit(item.unit.id)}>编辑</button>
              <button onclick={() => run(() => api.removeFromPool(currentId!, item.unit.id))}>移出池子</button>
            </div>
          </div>
        {/each}

        {#if workspace.latest_unit_id && !workspace.pool.some((item) => item.unit.id === workspace?.latest_unit_id)}
          <div class="card row">
            <span class="grow">最近形成的单元还没自动入池。</span>
            <button class="primary" onclick={() => run(() => api.addUnitsToPool(currentId!, [workspace!.latest_unit_id!]))}>加入当前池</button>
            <button onclick={() => openUnit(workspace!.latest_unit_id!)}>查看</button>
          </div>
        {/if}

        {#if streamText}
          <div class="stream">{streamText}</div>
        {/if}

        <div class="card stack">
          <strong>本次输入</strong>
          <textarea
            rows="6"
            bind:value={draftBody}
            disabled={lockInput}
            placeholder={lockInput ? "池子已超出窗口，先移出部分单元" : "在这里手写正文。粘贴进输入框的内容算正文。"}
            oninput={saveDraft}
          ></textarea>
          {#if workspace.draft}
            <AttachmentList
              attachments={workspace.draft.attachments}
              ownerKind="draft"
              ownerId={workspace.draft.conversation_id}
              disabled={lockInput}
              onchange={refresh}
            />
          {/if}
          <div class="composer-actions">
            <button class="primary" disabled={sending || lockInput || tokenStatus?.can_send === false} onclick={send}>
              {sending ? "正在发送…" : "发送"}
            </button>
            {#if !workspace.settings.has_api_key}
              <span class="muted">先在设置里填写 API Key</span>
            {/if}
          </div>
        </div>

        <div class="card stack">
          <strong>当前池简称汇总</strong>
          <div class="muted">只汇总当前对话上下文池里各单元手写记下的名词和短语。</div>
          {#if workspace.alias_summary.length === 0}
            <div class="muted">当前池还没有简称。</div>
          {/if}
          {#each workspace.alias_summary as item}
            <div class="row">
              <button onclick={() => navigator.clipboard.writeText(item.phrase)}>{item.phrase}</button>
              <span class="muted grow">{item.unit_preview}</span>
            </div>
          {/each}
        </div>
        {#if error}<div class="error">{error}</div>{/if}
      </div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <h2>全部上下文单元</h2>
      </div>
      <div class="panel-body stack">
        <div class="stack">
          {#each workspace.groups as group}
            <button
              class="list-item"
              class:active={group.id === selectedGroupId}
              onclick={async () => {
                selectedGroupId = group.id;
                selectedItemId = null;
                selectedNode = null;
                await refreshTree();
              }}
            >
              {group.kind === "conversation" ? "对话 · " : group.is_default ? "默认 · " : "分组 · "}{group.name}
            </button>
          {/each}
        </div>
        <div class="row">
          <input bind:value={newGroupName} placeholder="新分组名称" />
          <button onclick={() => run(async () => {
            if (!newGroupName.trim()) return;
            selectedGroupId = await api.createUserGroup(newGroupName.trim());
            newGroupName = "";
          })}>建分组</button>
        </div>
        {#if selectedGroupId}
          <div class="row">
            <button onclick={() => {
              const group = workspace?.groups.find((item) => item.id === selectedGroupId);
              const name = prompt("分组名称", group?.name ?? "");
              if (name) run(() => api.renameGroup(selectedGroupId!, name));
            }}>改名</button>
            <button class="danger" onclick={() => {
              const group = workspace?.groups.find((item) => item.id === selectedGroupId);
              if (group?.kind === "user" && !group.is_default && confirm("删除分组后，其中单元会回到默认分组。")) {
                run(async () => {
                  await api.deleteUserGroup(selectedGroupId!);
                  selectedGroupId = null;
                });
              }
            }}>删除分组</button>
          </div>
        {/if}

        <div class="card stack">
          <strong>从零新建单元</strong>
          <select bind:value={newUnitGroupId}>
            {#each workspace.groups as group}
              <option value={group.id}>{group.name}</option>
            {/each}
          </select>
          <button onclick={() => run(async () => {
            const unitId = await api.createUnit({
              group_id: newUnitGroupId || null,
              messages: [{ role: "user", body: "" }],
            });
            selectedGroupId = newUnitGroupId || selectedGroupId;
            await openUnit(unitId);
          })}>新建</button>
        </div>

        <NestedList
          nodes={tree}
          {selectedItemId}
          onselect={(node) => { selectedItemId = node.item_id; selectedNode = node; openUnit(node.unit.id); }}
          onadd={(node) => currentId && run(() => api.addUnitsToPool(currentId, [node.unit.id]))}
          onpath={(node) => currentId && run(async () => {
            const ids = await api.pathUnitIds(node.item_id);
            await api.addUnitsToPool(currentId, ids);
          })}
          onnest={(node) => selectedNode && selectedNode.item_id !== node.item_id && run(() => moveNode(node, selectedNode!.item_id, 0).then(() => undefined))}
          onup={(node) => {
            const siblings = siblingsOf(node);
            const index = siblings.findIndex((item) => item.item_id === node.item_id);
            if (index > 0) run(() => moveNode(node, node.parent_id, index - 1).then(() => undefined));
          }}
          ondown={(node) => {
            const siblings = siblingsOf(node);
            const index = siblings.findIndex((item) => item.item_id === node.item_id);
            if (index >= 0 && index < siblings.length - 1) run(() => moveNode(node, node.parent_id, index + 1).then(() => undefined));
          }}
          onpromote={(node) => {
            if (!node.parent_id) return;
            const parent = findNode(tree, node.parent_id);
            run(() => moveNode(node, parent?.parent_id ?? null, 999).then(() => undefined));
          }}
        />
        {#if selectedNode && selectedGroupId}
          <button onclick={() => run(() => api.removeUnitFromGroup(selectedGroupId!, selectedNode!.unit.id))}>从当前分组移出</button>
        {/if}
      </div>
    </section>
  </div>
{/if}

{#if editingUnit && workspace}
  <UnitEditor
    unit={editingUnit}
    groups={workspace.groups}
    onclose={() => (editingUnit = null)}
    onchange={refresh}
  />
{/if}

{#if showSettings && workspace}
  <div class="modal-backdrop" onclick={() => (showSettings = false)}>
    <div class="modal stack" onclick={(event) => event.stopPropagation()}>
      <div class="row">
        <h2>设置</h2>
        <span class="grow"></span>
        <button onclick={() => (showSettings = false)}>关闭</button>
      </div>
      <label class="stack">
        <span>API Key {workspace.settings.has_api_key ? "（已保存，留空则不改）" : ""}</span>
        <input type="password" bind:value={apiKey} placeholder="sk-..." />
      </label>
      <label class="stack">
        <span>接口地址</span>
        <input bind:value={apiBase} />
      </label>
      <label class="stack">
        <span>模型</span>
        <input bind:value={model} />
      </label>
      <label class="stack">
        <span>模型窗口</span>
        <input type="number" bind:value={contextWindow} />
      </label>
      <label class="stack">
        <span>窗口余量（暂用讨论中的 10000，可改）</span>
        <input type="number" bind:value={windowMargin} />
      </label>
      <button class="primary" onclick={() => run(async () => {
        await api.updateSettings({
          api_key: apiKey.trim() ? apiKey.trim() : null,
          api_base: apiBase,
          model,
          context_window: Number(contextWindow),
          window_margin: Number(windowMargin),
        });
        apiKey = "";
        showSettings = false;
      })}>保存</button>
    </div>
  </div>
{/if}
