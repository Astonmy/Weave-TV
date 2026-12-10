export type WorkspaceStorageProvider = "local" | "supabase";
export type SupabaseStorageConfig = { url: string; key: string; bucket: string };

export function getWorkspaceStorageProvider(environment: NodeJS.ProcessEnv = process.env): WorkspaceStorageProvider {
  const provider = environment.WEAVETV_STORAGE_PROVIDER;
  if (provider === undefined || provider === "local") return "local";
  if (provider === "supabase") return "supabase";
  throw new Error("WEAVETV_STORAGE_PROVIDER 仅支持 local 或 supabase");
}

export function getSupabaseStorageConfig(environment: NodeJS.ProcessEnv = process.env): SupabaseStorageConfig {
  if (getWorkspaceStorageProvider(environment) !== "supabase") throw new Error("Supabase 工作区存储尚未启用");

  const url = (environment.WEAVETV_SUPABASE_URL ?? "").trim().replace(/\/+$/, "");
  const key = environment.WEAVETV_SUPABASE_SERVICE_KEY?.trim() ?? "";
  const bucket = environment.WEAVETV_SUPABASE_BUCKET?.trim() || "weave-tv";
  let parsedUrl: URL | undefined;
  try { parsedUrl = new URL(url); } catch { /* 由下方统一报告配置无效。 */ }
  if (!parsedUrl || !["http:", "https:"].includes(parsedUrl.protocol) || !parsedUrl.hostname
    || parsedUrl.username || parsedUrl.password || parsedUrl.search || parsedUrl.hash
    || !key || key.length > 16384 || !bucket || bucket.length > 255 || bucket.includes("/")) {
    throw new Error("Supabase 工作区存储配置无效，请检查 WEAVETV_SUPABASE_URL、WEAVETV_SUPABASE_SERVICE_KEY 和 WEAVETV_SUPABASE_BUCKET");
  }
  return { url, key, bucket };
}

export function validateWorkspaceStorageConfig(environment: NodeJS.ProcessEnv = process.env) {
  if (getWorkspaceStorageProvider(environment) === "supabase") getSupabaseStorageConfig(environment);
}
