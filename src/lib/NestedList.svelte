<script lang="ts">
  import type { GroupItemNode } from "./types";
  import NestedList from "./NestedList.svelte";

  let {
    nodes,
    selectedItemId,
    onselect,
    onadd,
    onpath,
    onnest,
    onup,
    ondown,
    onpromote,
  }: {
    nodes: GroupItemNode[];
    selectedItemId: string | null;
    onselect: (node: GroupItemNode) => void;
    onadd: (node: GroupItemNode) => void;
    onpath: (node: GroupItemNode) => void;
    onnest: (node: GroupItemNode) => void;
    onup: (node: GroupItemNode) => void;
    ondown: (node: GroupItemNode) => void;
    onpromote: (node: GroupItemNode) => void;
  } = $props();
</script>

<div class="stack">
  {#each nodes as node (node.item_id)}
    <div
      class="card stack"
      class:active={selectedItemId === node.item_id}
      draggable="true"
      ondragstart={(event) => {
        event.dataTransfer?.setData("text/unit-id", node.unit.id);
        event.dataTransfer?.setData("text/item-id", node.item_id);
      }}
    >
      <button class="list-item" class:active={selectedItemId === node.item_id} onclick={() => onselect(node)}>
        <div>{node.unit.preview}</div>
        <div class="muted">
          引用 {node.unit.ref_count}
          {#if node.unit.refs.length}
            · {node.unit.refs.map((item) => item.conversation_title).join("、")}
          {/if}
          {#if node.unit.in_current_pool} · 已在当前池 {/if}
        </div>
      </button>
      <div class="unit-actions">
        <button onclick={() => onadd(node)}>入池</button>
        <button onclick={() => onpath(node)}>选中路径</button>
        <button onclick={() => onnest(node)}>挂到选中项下</button>
        <button onclick={() => onup(node)}>上移</button>
        <button onclick={() => ondown(node)}>下移</button>
        <button onclick={() => onpromote(node)}>提升一级</button>
      </div>
      {#if node.children.length}
        <div class="nested">
          <NestedList
            nodes={node.children}
            {selectedItemId}
            {onselect}
            {onadd}
            {onpath}
            {onnest}
            {onup}
            {ondown}
            {onpromote}
          />
        </div>
      {/if}
    </div>
  {/each}
</div>
