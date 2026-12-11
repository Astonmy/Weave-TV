<template>
  <el-dialog :modelValue="true" title="Pi 工具扩展" width="min(520px, 92vw)" appendToBody @closed="emit('close')" @update:modelValue="open => { if (!open) emit('close'); }">
    <div class="piExtensions" :aria-busy="busy">
      <p v-if="canManage">仅导入可信的单文件 TypeScript 扩展。启用时，插件代码将以本机 WeaveTV 的权限执行。</p>
      <p v-else-if="loaded">仅本机用户可管理 Pi 扩展。</p>
      <div v-if="canManage" class="importRow">
        <el-button size="small" :disabled="busy" @click="picker?.click()">选择 .ts 文件</el-button>
        <input ref="picker" type="file" accept=".ts" hidden @change="importFile" />
        <el-text size="small" type="info">导入后手动启用，下次对话生效。</el-text>
      </div>
      <div v-for="item in extensions" :key="item.id" class="extensionRow">
        <div><strong>{{ item.name }}</strong><el-text v-if="item.error" type="danger" size="small">{{ item.error }}</el-text></div>
        <el-switch :modelValue="item.enabled" :aria-label="item.name" :disabled="busy" @change="value => toggle(item.id, value === true)" />
      </div>
      <el-alert v-if="message" :title="message" type="error" :closable="false" showIcon />
    </div>
  </el-dialog>
</template>

<script setup lang="ts">
import { onMounted, ref } from "vue";
import { translate } from "@weavetv/i18n/vue";
import http from "@/lib/http";

type Extension = { id: string; name: string; enabled: boolean; error?: string };
const emit = defineEmits<{ close: [] }>();
const extensions = ref<Extension[]>([]);
const picker = ref<HTMLInputElement>();
const busy = ref(false);
const canManage = ref(false);
const loaded = ref(false);
const message = ref("");

async function perform(action: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true;
  message.value = "";
  try { await action(); }
  catch (error) { message.value = error instanceof Error ? error.message : String(error); }
  finally { busy.value = false; }
}

onMounted(() => perform(async () => {
  const data = await http<{ canManage: boolean; extensions: Extension[] }>({ method: "GET", url: "/api/piExtensions/list" });
  extensions.value = data.extensions;
  canManage.value = data.canManage;
  loaded.value = true;
}));

async function importFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  await perform(async () => {
    if (!file.size || file.size > 1024 * 1024) throw new Error(translate("请选择 1 MB 以内的非空 TypeScript 文件"));
    const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(await file.arrayBuffer());
    extensions.value = await http<Extension[]>({ method: "POST", url: "/api/piExtensions/install", data: { name: file.name, source } });
  });
}

function toggle(id: string, enabled: boolean) {
  return perform(async () => {
    extensions.value = await http<Extension[]>({ method: "PUT", url: "/api/piExtensions/setEnabled", data: { id, enabled } });
  });
}
</script>

<style scoped lang="scss">
.piExtensions {
  display: grid;
  gap: 16px;
  p { margin: 0; color: var(--el-text-color-secondary); line-height: 1.6; }
  .importRow, .extensionRow { display: flex; align-items: center; gap: 12px; }
  .importRow { flex-wrap: wrap; }
  .extensionRow {
    justify-content: space-between;
    border-top: 1px solid var(--el-border-color-lighter);
    padding-top: 12px;
    > div { display: grid; gap: 4px; overflow-wrap: anywhere; }
  }
}
</style>
