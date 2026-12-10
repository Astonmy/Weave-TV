import conf from "@/utils/conf";

export const creationPort = 10888;

export function isHostedMode() {
  return process.env.WEAVETV_MULTI_TENANT_PROVIDER === "postgres";
}

// ACT: 只要明确使用共享 PostgreSQL，就必须启用认证门禁；不能沿用实例本地 settings.json 的关闭状态。
export function isEnabled() {
  return isHostedMode() || conf.get("settings", {}).multiTenantEnabled === true;
}
