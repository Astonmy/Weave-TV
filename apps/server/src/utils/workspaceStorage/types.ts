export type WorkspaceEntryType = "file" | "directory";

export type WorkspaceEntry = {
  name: string;
  path: string;
  type: WorkspaceEntryType;
};

export type WorkspaceStat = {
  type: WorkspaceEntryType;
  size: number;
  revision?: string;
};

export type WorkspaceListResult = {
  directory: string;
  empty: boolean;
  entries: WorkspaceEntry[];
};

// ACT: 适配器对外只接受“工作区 + 相对路径”，绝对路径和真实目录解析留在本地后端内部。
export type WorkspaceStorage = {
  readonly provider: "local" | "supabase";
  resolve(directory: string, path: string): Promise<{ directory: string }>;
  // ACT: 仅本地后端提供真实路径，用于 sendFile 等只能走磁盘的接口。
  absolutePath?: (directory: string, path: string) => Promise<string>;
  list(directory: string, path: string): Promise<WorkspaceListResult>;
  stat(directory: string, path: string): Promise<WorkspaceStat>;
  read(directory: string, path: string): Promise<Buffer>;
  write(directory: string, path: string, content: Uint8Array, exclusive: boolean): Promise<void>;
  mkdir(directory: string, path: string): Promise<void>;
  remove(directory: string, path: string, recursive: boolean): Promise<void>;
  rename(directory: string, source: string, target: string): Promise<void>;
  lock(directory: string, paths: string[]): Promise<() => void>;
};

export function missingPath(path: string) {
  return Object.assign(new Error(`文件或目录不存在：${path}`), { status: 404, code: "ENOENT" });
}

export function conflictPath(path: string) {
  return Object.assign(new Error(`已存在同名文件或目录：${path}`), { status: 409, code: "EEXIST" });
}

export function invalidPath() {
  return Object.assign(new Error("文件路径无效"), { status: 400 });
}

export function normalizeRelativePath(path: string) {
  if (path === "" || path === ".") return "";
  if (path.startsWith("/") || path.startsWith("\\") || /^[a-zA-Z]:/.test(path)) throw invalidPath();
  const parts = path.split(/[\\/]+/).filter(part => part !== "" && part !== ".");
  if (parts.some(part => part === ".." || /[<>:"|?*\x00-\x1f]/.test(part))) throw invalidPath();
  return parts.join("/");
}

export function parentOf(path: string) {
  const index = path.lastIndexOf("/");
  return index < 0 ? "" : path.slice(0, index);
}

export function joinPath(parent: string, name: string) {
  return parent ? `${parent}/${name}` : name;
}
