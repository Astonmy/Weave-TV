<template>
  <div class="workspaceMenu">
    <el-card shadow="never" :bodyStyle="{ padding: '2px 4px' }">
      <div class="menuContent">
        <el-button class="toolButton" text aria-label="返回项目库" title="返回项目库" @click="exitVisible = true">
          <icon-logout :size="18" aria-hidden="true" />
        </el-button>
        <span v-if="projectName" class="projectName" :title="projectName">{{ projectName }}</span>
        <el-button class="toolButton" text :aria-label="hasDesktopUpdate ? '设置，有新版本可用' : '设置'" title="设置" @click="emit('openSettings')">
          <el-badge isDot :hidden="!hasDesktopUpdate">
            <icon-settings :size="18" aria-hidden="true" />
          </el-badge>
        </el-button>
      </div>
    </el-card>
    <el-dialog v-model="exitVisible" title="返回项目库" width="360px" alignCenter appendToBody>
      <span>是否关闭当前项目并返回项目库？画布与工作区文件会保留在磁盘上。</span>
      <template #footer>
        <el-button @click="exitVisible = false">取消</el-button>
        <el-button type="primary" :loading="leaving" @click="exitProject">返回项目库</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from "vue";
import { useRouter } from "vue-router";
import { IconLogout, IconSettings } from "@tabler/icons-vue";
import { hasDesktopUpdate } from "@/stores/desktopUpdate";
import { useWorkspaceStore } from "@/stores/workspace";

const emit = defineEmits<{ openSettings: [] }>();
const router = useRouter();
const workspaceStore = useWorkspaceStore();
const projectName = computed(() => workspaceStore.project?.name ?? "");
const exitVisible = ref(false);
const leaving = ref(false);

async function exitProject() {
  if (leaving.value) return;
  leaving.value = true;
  try {
    await router.push("/home");
  } finally {
    leaving.value = false;
  }
}
</script>

<style scoped lang="scss">
.workspaceMenu {
  .menuContent {
    display: flex;
    align-items: center;
    gap: 2px;

    .toolButton {
      width: 28px;
      height: 28px;
      margin: 0;
      padding: 0;
    }

    .projectName {
      max-width: 180px;
      overflow: hidden;
      padding: 0 8px;
      color: var(--el-text-color-regular);
      font-size: 12px;
      font-weight: 500;
      line-height: 1.6;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  }
}
</style>
