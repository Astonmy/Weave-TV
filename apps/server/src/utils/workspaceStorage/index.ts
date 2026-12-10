import type { Request } from "express";
import { getWorkspaceStorageProvider } from "./config";
import { createLocalWorkspaceStorage } from "./local";
import { createSupabaseWorkspaceStorage } from "./supabase";
import type { WorkspaceStorage } from "./types";

// ACT: 默认沿用本地磁盘；设置 WEAVETV_STORAGE_PROVIDER=supabase 后工作区文件改走 DB + 对象存储。
export function createWorkspaceStorage(request: Request): WorkspaceStorage {
  if (getWorkspaceStorageProvider() === "supabase") return createSupabaseWorkspaceStorage(request);
  return createLocalWorkspaceStorage(request);
}

export { validateWorkspaceStorageConfig } from "./config";
export type { WorkspaceEntry, WorkspaceListResult, WorkspaceStat, WorkspaceStorage } from "./types";
