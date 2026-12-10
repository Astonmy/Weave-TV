import { createHash } from "node:crypto";
import type { Request } from "express";
import { getSupabaseStorageConfig } from "./config";
import type { WorkspaceEntry, WorkspaceListResult, WorkspaceStat, WorkspaceStorage } from "./types";
import { conflictPath, invalidPath, joinPath, missingPath, normalizeRelativePath, parentOf } from "./types";

// ACT: 验证阶段直接走 Supabase REST（PostgREST + Storage），不引入 SDK 依赖；生产化时可换官方 SDK。
type SupabaseConfig = { url: string; key: string; bucket: string };

function readConfig(): SupabaseConfig {
  return getSupabaseStorageConfig();
}

function headers(config: SupabaseConfig, extra: Record<string, string> = {}) {
  return { apikey: config.key, Authorization: `Bearer ${config.key}`, ...extra };
}

function workspaceKey(owner: string, directory: string) {
  return createHash("sha256").update(JSON.stringify(["owner-scoped-v1", owner, directory])).digest("hex").slice(0, 32);
}

// ACT: 旧 directory-only 数据没有可验证的 owner，不能自动认领到某个账号。
const locks = new Map<string, Set<string>>();

function objectKey(workspace: string, path: string) {
  return `${workspace}/${path}`.split("/").map(encodeURIComponent).join("/");
}

async function readError(response: Response, fallback: string) {
  const text = await response.text().catch(() => "");
  try {
    const parsed = JSON.parse(text) as { message?: string; error?: string };
    return parsed.message ?? parsed.error ?? fallback;
  } catch {
    return text || fallback;
  }
}

type FileRow = { path: string; type: "file" | "directory"; size: number; revision: string | null };

export function createSupabaseWorkspaceStorage(request: Request): WorkspaceStorage {
  const identity = request.res?.locals.multiTenantUser;
  if (!identity || typeof identity.id !== "string" || !identity.id || !["admin", "user"].includes(identity.role)) {
    throw Object.assign(new Error("Supabase 工作区访问必须经过多租户身份认证"), { status: 401 });
  }
  const owner = `${identity.role}:${identity.id}`;
  const config = readConfig();

  async function rest(path: string, init: RequestInit = {}) {
    const response = await fetch(`${config.url}/rest/v1/${path}`, { ...init, headers: headers(config, (init.headers as Record<string, string> | undefined) ?? {}) });
    if (!response.ok) throw Object.assign(new Error(await readError(response, `Supabase 请求失败：${response.status}`)), { status: response.status === 404 ? 404 : 502 });
    return response;
  }

  async function rowsFor(workspace: string, prefix: string): Promise<FileRow[]> {
    const query = `workspace_files?workspace=eq.${encodeURIComponent(workspace)}&select=path,type,size,revision`;
    const escapedPrefix = prefix.replace(/[\\%_*]/g, "\\$&");
    const filter = prefix ? `&path=like.${encodeURIComponent(`${escapedPrefix}%`)}` : "";
    const rows: FileRow[] = [];
    let offset = 0;
    while (true) {
      const response = await rest(`${query}${filter}&order=path.asc&limit=500&offset=${offset}`);
      const page = await response.json() as FileRow[];
      rows.push(...page);
      if (page.length < 500) return rows;
      offset += page.length;
    }
  }

  async function rowFor(workspace: string, path: string): Promise<FileRow | null> {
    const response = await rest(`workspace_files?workspace=eq.${encodeURIComponent(workspace)}&path=eq.${encodeURIComponent(path)}&select=path,type,size,revision&limit=1`);
    const rows = await response.json() as FileRow[];
    return rows[0] ?? null;
  }

  async function upsertRows(workspace: string, rows: Omit<FileRow, "revision">[] & { revision?: string }[]) {
    const response = await fetch(`${config.url}/rest/v1/workspace_files?on_conflict=workspace,path`, {
      method: "POST",
      headers: headers(config, { "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" }),
      body: JSON.stringify(rows.map(row => ({ ...row, workspace, updated_at: new Date().toISOString() }))),
    });
    if (!response.ok) throw Object.assign(new Error(await readError(response, "Supabase 元数据写入失败")), { status: 502 });
  }

  async function deleteRows(workspace: string, paths: string[]) {
    if (paths.length === 0) return;
    const filter = paths.map(path => encodeURIComponent(path)).join(",");
    const response = await fetch(`${config.url}/rest/v1/workspace_files?workspace=eq.${encodeURIComponent(workspace)}&path=in.(${filter})`, {
      method: "DELETE",
      headers: headers(config, { Prefer: "return=minimal" }),
    });
    if (!response.ok) throw Object.assign(new Error(await readError(response, "Supabase 元数据删除失败")), { status: 502 });
  }

  async function download(workspace: string, path: string) {
    const response = await fetch(`${config.url}/storage/v1/object/${config.bucket}/${objectKey(workspace, path)}`, { headers: headers(config) });
    if (response.status === 404) throw missingPath(path);
    if (!response.ok) throw Object.assign(new Error(await readError(response, `Supabase 文件读取失败：${response.status}`)), { status: 502 });
    return Buffer.from(await response.arrayBuffer());
  }

  async function upload(workspace: string, path: string, bytes: Uint8Array, exclusive: boolean) {
    const response = await fetch(`${config.url}/storage/v1/object/${config.bucket}/${objectKey(workspace, path)}`, {
      method: "POST",
      headers: headers(config, { "Content-Type": "application/octet-stream", "x-upsert": exclusive ? "false" : "true" }),
      body: bytes,
    });
    if (response.ok) return;
    if (exclusive && response.status === 400) throw conflictPath(path);
    throw Object.assign(new Error(await readError(response, `Supabase 文件写入失败：${response.status}`)), { status: 502 });
  }

  async function removeObject(workspace: string, path: string) {
    const response = await fetch(`${config.url}/storage/v1/object/${config.bucket}/${objectKey(workspace, path)}`, { method: "DELETE", headers: headers(config) });
    if (!response.ok && response.status !== 404) throw Object.assign(new Error(await readError(response, `Supabase 文件删除失败：${response.status}`)), { status: 502 });
  }

  async function ensureParents(workspace: string, path: string) {
    const missing: { path: string; type: "directory"; size: number }[] = [];
    const parts = path.split("/").slice(0, -1);
    let prefix = "";
    for (const part of parts) {
      prefix = joinPath(prefix, part);
      const row = await rowFor(workspace, prefix);
      if (row && row.type !== "directory") throw Object.assign(new Error(`路径不是文件夹：${prefix}`), { status: 409, code: "ENOTDIR" });
      if (!row) missing.push({ path: prefix, type: "directory", size: 0 });
    }
    if (missing.length > 0) await upsertRows(workspace, missing);
  }

  function assertTarget(path: string) {
    if (!path) throw invalidPath();
  }

  return {
    provider: "supabase",
    async resolve(directory, path) {
      if (!directory.trim()) throw invalidPath();
      normalizeRelativePath(path);
      return { directory };
    },
    async list(directory, path) {
      const workspace = workspaceKey(owner, directory);
      const root = normalizeRelativePath(path);
      const rows = await rowsFor(workspace, root ? `${root}/` : "");
      const map = new Map<string, WorkspaceEntry>();
      for (const row of rows) {
        const rest = root ? row.path.slice(root.length + 1) : row.path;
        if (!rest) continue;
        const [head, ...tail] = rest.split("/");
        if (!head) continue;
        const childPath = joinPath(root, head);
        const type = tail.length > 0 || row.type === "directory" ? "directory" : "file";
        const existing = map.get(childPath);
        if (existing) existing.type = type;
        else map.set(childPath, { name: head, path: childPath, type });
      }
      const entries = [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true }));
      const result: WorkspaceListResult = { directory, empty: entries.length === 0, entries };
      return result;
    },
    async stat(directory, path) {
      const workspace = workspaceKey(owner, directory);
      const rel = normalizeRelativePath(path);
      const row = await rowFor(workspace, rel);
      if (!row) throw missingPath(path);
      const stat: WorkspaceStat = { type: row.type, size: row.size };
      if (row.revision) stat.revision = row.revision;
      return stat;
    },
    async read(directory, path) {
      const workspace = workspaceKey(owner, directory);
      const rel = normalizeRelativePath(path);
      const row = await rowFor(workspace, rel);
      if (!row) throw missingPath(path);
      if (row.type !== "file") throw Object.assign(new Error("只能读取文件"), { status: 400 });
      return download(workspace, rel);
    },
    async write(directory, path, content, exclusive) {
      const workspace = workspaceKey(owner, directory);
      const rel = normalizeRelativePath(path);
      assertTarget(rel);
      const existing = await rowFor(workspace, rel);
      if (exclusive && existing) throw conflictPath(path);
      if (existing?.type === "directory") throw Object.assign(new Error("目标是文件夹"), { status: 409, code: "EISDIR" });
      await ensureParents(workspace, rel);
      await upload(workspace, rel, content, exclusive);
      await upsertRows(workspace, [{ path: rel, type: "file", size: content.byteLength, revision: createHash("sha256").update(content).digest("hex") }]);
    },
    async mkdir(directory, path) {
      const workspace = workspaceKey(owner, directory);
      const rel = normalizeRelativePath(path);
      assertTarget(rel);
      if (await rowFor(workspace, rel)) throw conflictPath(path);
      const parent = parentOf(rel);
      if (parent) {
        const parentRow = await rowFor(workspace, parent);
        if (!parentRow) throw missingPath(parent);
        if (parentRow.type !== "directory") throw Object.assign(new Error(`路径不是文件夹：${parent}`), { status: 409, code: "ENOTDIR" });
      }
      await upsertRows(workspace, [{ path: rel, type: "directory", size: 0 }]);
    },
    async remove(directory, path, recursive) {
      const workspace = workspaceKey(owner, directory);
      const rel = normalizeRelativePath(path);
      assertTarget(rel);
      const row = await rowFor(workspace, rel);
      if (!row) throw missingPath(path);
      if (row.type === "directory") {
        const children = await rowsFor(workspace, `${rel}/`);
        if (children.length > 0 && !recursive) throw Object.assign(new Error("目录不为空"), { status: 409, code: "ENOTEMPTY" });
        for (const child of children) if (child.type === "file") await removeObject(workspace, child.path);
        await deleteRows(workspace, children.map(child => child.path));
      } else {
        await removeObject(workspace, rel);
      }
      await deleteRows(workspace, [rel]);
    },
    async rename(directory, source, target) {
      const workspace = workspaceKey(owner, directory);
      const from = normalizeRelativePath(source);
      const to = normalizeRelativePath(target);
      assertTarget(from);
      assertTarget(to);
      const row = await rowFor(workspace, from);
      if (!row) throw missingPath(source);
      if (await rowFor(workspace, to)) throw conflictPath(target);
      if (row.type === "file") {
        const bytes = await download(workspace, from);
        await ensureParents(workspace, to);
        await upload(workspace, to, bytes, true);
        await upsertRows(workspace, [{ path: to, type: "file", size: bytes.byteLength, revision: row.revision ?? createHash("sha256").update(bytes).digest("hex") }]);
        await removeObject(workspace, from);
        await deleteRows(workspace, [from]);
        return;
      }
      if (to.startsWith(`${from}/`)) throw invalidPath();
      const children = await rowsFor(workspace, `${from}/`);
      const moves: { from: string; to: string; row: FileRow }[] = [];
      for (const child of children) {
        const next = to + child.path.slice(from.length);
        if (await rowFor(workspace, next)) throw conflictPath(next);
        moves.push({ from: child.path, to: next, row: child });
      }
      await ensureParents(workspace, to);
      for (const move of moves) {
        if (move.row.type !== "file") continue;
        const bytes = await download(workspace, move.from);
        await ensureParents(workspace, move.to);
        await upload(workspace, move.to, bytes, true);
      }
      await upsertRows(workspace, [
        { path: to, type: "directory", size: 0 },
        ...moves.map(move => ({ path: move.to, type: move.row.type, size: move.row.size, revision: move.row.revision ?? undefined })),
      ]);
      for (const child of children) if (child.type === "file") await removeObject(workspace, child.path);
      await deleteRows(workspace, [from, ...children.map(child => child.path)]);
    },
    async lock(directory, paths) {
      const workspace = workspaceKey(owner, directory);
      const active = locks.get(workspace) ?? new Set<string>();
      const keys = paths.map(path => normalizeRelativePath(path));
      if (keys.some(key => active.has(key))) throw Object.assign(new Error("文件正在使用，请等待操作完成"), { status: 409, code: "EBUSY" });
      keys.forEach(key => active.add(key));
      locks.set(workspace, active);
      return () => keys.forEach(key => active.delete(key));
    },
  };
}
