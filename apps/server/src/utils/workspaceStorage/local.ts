import { lstat, mkdir, readFile, readdir } from "@weavetv/file";
import { join, relative, sep } from "node:path";
import type { Request } from "express";
import { resolveWorkspace } from "@/utils/workspace";
import {
  lockWorkspaceFiles,
  protectWorkspaceRoot,
  removeWorkspaceFile,
  renameWorkspaceFile,
  resolveWorkspacePath,
  writeWorkspaceFile,
} from "@/utils/workspace/files";
import type { WorkspaceEntry, WorkspaceListResult, WorkspaceStat, WorkspaceStorage } from "./types";
import { missingPath } from "./types";

export function createLocalWorkspaceStorage(request: Request): WorkspaceStorage {
  async function root(directory: string) {
    return resolveWorkspace(request, directory);
  }

  async function target(directory: string, path: string) {
    return resolveWorkspacePath(await root(directory), path);
  }

  return {
    provider: "local",
    async resolve(directory, path) {
      const resolved = await target(directory, path);
      return { directory: resolved.directory };
    },
    async absolutePath(directory, path) {
      return (await target(directory, path)).path;
    },
    async list(directory, path) {
      const resolved = await target(directory, path);
      const info = await lstat(resolved.path).catch(error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw missingPath(path);
        throw error;
      });
      if (!info.isDirectory()) throw Object.assign(new Error("只能列出文件夹内容"), { status: 400 });
      const entries = await readdir(resolved.path, { withFileTypes: true });
      const visible = entries.filter(entry => entry.isFile() || entry.isDirectory());
      const result: WorkspaceListResult = {
        directory: resolved.directory,
        empty: visible.length === 0,
        entries: visible.map<WorkspaceEntry>(entry => ({
          name: entry.name,
          path: relative(resolved.directory, join(resolved.path, entry.name)).split(sep).join("/"),
          type: entry.isDirectory() ? "directory" : "file",
        })).sort((a, b) => a.name.localeCompare(b.name, "zh-CN", { numeric: true })),
      };
      return result;
    },
    async stat(directory, path) {
      const resolved = await target(directory, path);
      const info = await lstat(resolved.path).catch(error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw missingPath(path);
        throw error;
      });
      const stat: WorkspaceStat = { type: info.isDirectory() ? "directory" : "file", size: info.size };
      return stat;
    },
    async read(directory, path) {
      const resolved = await target(directory, path);
      const info = await lstat(resolved.path).catch(error => {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") throw missingPath(path);
        throw error;
      });
      if (!info.isFile()) throw Object.assign(new Error("只能读取文件"), { status: 400 });
      return readFile(resolved.path);
    },
    async write(directory, path, content, exclusive) {
      const resolved = await target(directory, path);
      protectWorkspaceRoot(resolved.directory, resolved.path);
      await writeWorkspaceFile(resolved.path, content, exclusive);
    },
    async mkdir(directory, path) {
      const resolved = await target(directory, path);
      protectWorkspaceRoot(resolved.directory, resolved.path);
      await mkdir(resolved.path);
    },
    async remove(directory, path, recursive) {
      const resolved = await target(directory, path);
      protectWorkspaceRoot(resolved.directory, resolved.path);
      await removeWorkspaceFile(resolved.directory, resolved.path, recursive);
    },
    async rename(directory, source, targetPath) {
      const resolvedSource = await target(directory, source);
      const resolvedTarget = await resolveWorkspacePath(resolvedSource.directory, targetPath);
      protectWorkspaceRoot(resolvedSource.directory, resolvedSource.path);
      protectWorkspaceRoot(resolvedTarget.directory, resolvedTarget.path);
      await renameWorkspaceFile(resolvedSource.path, resolvedTarget.path);
    },
    async lock(directory, paths) {
      const workspace = await root(directory);
      const resolved = await Promise.all(paths.map(path => resolveWorkspacePath(workspace, path)));
      return lockWorkspaceFiles(resolved.map(item => item.path));
    },
  };
}
