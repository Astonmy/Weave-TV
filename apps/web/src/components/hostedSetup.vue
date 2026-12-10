<template>
  <main class="hostedSetup">
    <header class="setupHeader">
      <img v-if="logoUrl" class="brandLogo" :src="logoUrl" alt="" />
      <span>WeaveTV</span>
    </header>
    <section class="setupCard" aria-labelledby="setupTitle">
      <p class="eyebrow">{{ translate("首次部署") }}</p>
      <h1 id="setupTitle">{{ translate("创建超级管理员") }}</h1>
      <p class="setupDescription">{{ translate("此初始化入口只在尚未创建管理员时可用。创建后，请从管理员账号登录。") }}</p>
      <form class="setupForm" :aria-busy="saving" @submit.prevent="save">
        <label class="formField">
          <span>{{ translate("管理员账号") }}</span>
          <input v-model="userName" name="username" autocomplete="username" required maxlength="64" :disabled="saving" />
        </label>
        <label class="formField">
          <span>{{ translate("管理员密码") }}</span>
          <input v-model="password" name="password" type="password" autocomplete="new-password" required minlength="8" maxlength="128" :disabled="saving" />
        </label>
        <label class="formField">
          <span>{{ translate("确认密码") }}</span>
          <input v-model="passwordConfirm" name="passwordConfirm" type="password" autocomplete="new-password" required minlength="8" maxlength="128" :disabled="saving" />
        </label>
        <label class="formField">
          <span>{{ translate("一次性部署密钥") }}</span>
          <input v-model="bootstrapSecret" name="bootstrapSecret" type="password" autocomplete="off" required minlength="32" maxlength="256" :disabled="saving" />
        </label>
        <p class="secretHint">{{ translate("部署密钥只用于创建首个管理员，不会保存到账号资料中。管理员创建后，此入口将自动关闭。") }}</p>
        <p v-if="requestError" class="requestError" role="alert">{{ requestError }}</p>
        <button class="submitButton" type="submit" :disabled="saving">
          {{ saving ? translate("正在初始化…") : translate("创建管理员") }}
        </button>
      </form>
    </section>
  </main>
</template>

<script setup lang="ts">
import { ref } from "vue";
import { translate } from "@weavetv/i18n/vue";
import type { UserRequest } from "@weavetv/multi-tenant-user-web/types";

const props = defineProps<{ request: UserRequest; logoUrl?: string }>();
const userName = ref("");
const password = ref("");
const passwordConfirm = ref("");
const bootstrapSecret = ref("");
const requestError = ref("");
const saving = ref(false);

async function save() {
  if (saving.value) return;
  const account = userName.value.trim();
  if (!account || account.length > 64 || /[\s\u0000-\u001f\u007f]/.test(account)) {
    requestError.value = translate("账号无效，请使用 1 到 64 个非空白字符");
    return;
  }
  if (password.value.length < 8 || password.value.length > 128) {
    requestError.value = translate("密码长度应为 8 到 128 个字符");
    return;
  }
  if (password.value !== passwordConfirm.value) {
    requestError.value = translate("两次输入的密码不一致");
    return;
  }
  if (bootstrapSecret.value.length < 32 || bootstrapSecret.value.length > 256) {
    requestError.value = translate("部署密钥长度应为 32 到 256 个字符");
    return;
  }
  saving.value = true;
  requestError.value = "";
  try {
    await props.request({
      method: "POST",
      url: "/api/multiTenant/setup",
      data: { userName: account, password: password.value, enabled: true },
      headers: { "X-WeaveTV-Bootstrap-Secret": bootstrapSecret.value },
    });
    password.value = "";
    passwordConfirm.value = "";
    bootstrapSecret.value = "";
    window.location.reload();
  } catch (cause) {
    requestError.value = cause instanceof Error ? cause.message : translate("管理员初始化失败，请检查部署配置");
  } finally {
    saving.value = false;
  }
}
</script>

<style lang="scss" scoped>
.hostedSetup {
  display: grid;
  min-height: 100svh;
  grid-template-rows: auto 1fr;
  padding: 26px clamp(20px, 5vw, 72px);
  color: var(--el-text-color-primary);
  background: radial-gradient(ellipse at 75% 28%, color-mix(in srgb, var(--el-color-primary) 8%, transparent), transparent 46%), var(--el-bg-color);
  font-family: var(--el-font-family), "PingFang SC", "Microsoft YaHei", sans-serif;

  .setupHeader { display: flex; align-items: center; gap: 10px; font-size: 18px; font-weight: 650; }
  .brandLogo { width: 30px; height: 30px; object-fit: contain; }
  .setupCard { width: min(100%, 430px); align-self: center; justify-self: center; padding: 34px; border: 1px solid var(--el-border-color); border-radius: 18px; background: color-mix(in srgb, var(--el-bg-color) 94%, transparent); box-shadow: 0 24px 80px rgb(0 0 0 / 8%); }
  .eyebrow { margin: 0 0 10px; color: var(--el-color-primary); font-size: 12px; font-weight: 700; letter-spacing: .12em; text-transform: uppercase; }
  h1 { margin: 0; font-size: 27px; line-height: 1.3; letter-spacing: -.03em; }
  .setupDescription { margin: 12px 0 26px; color: var(--el-text-color-secondary); font-size: 14px; line-height: 1.7; }
  .setupForm { display: grid; gap: 16px; }
  .formField { display: grid; gap: 7px; color: var(--el-text-color-regular); font-size: 13px; font-weight: 550; }
  .formField input { box-sizing: border-box; width: 100%; min-height: 43px; padding: 9px 12px; border: 1px solid var(--el-border-color); border-radius: 9px; outline: none; background: var(--el-fill-color-blank); color: var(--el-text-color-primary); font: inherit; }
  .formField input:focus-visible { border-color: var(--el-color-primary); box-shadow: 0 0 0 3px color-mix(in srgb, var(--el-color-primary) 18%, transparent); }
  .formField input:disabled { opacity: .65; }
  .secretHint { margin: -5px 0 0; color: var(--el-text-color-secondary); font-size: 12px; line-height: 1.6; }
  .requestError { margin: 0; color: var(--el-color-danger); font-size: 13px; line-height: 1.5; }
  .submitButton { min-height: 44px; border: 0; border-radius: 9px; background: var(--el-color-primary); color: var(--el-color-white); font: inherit; font-weight: 650; cursor: pointer; }
  .submitButton:hover:not(:disabled) { filter: brightness(1.08); }
  .submitButton:focus-visible { outline: 3px solid color-mix(in srgb, var(--el-color-primary) 35%, transparent); outline-offset: 2px; }
  .submitButton:disabled { opacity: .55; cursor: not-allowed; }
}

@media (max-width: 520px) {
  .hostedSetup { padding: 18px; .setupCard { padding: 25px 20px; } }
}
</style>
