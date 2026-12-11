import { lstat, mkdir, readFile, withFileAccess, writeAtomic } from "@weavetv/file";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import type { Request } from "express";
import { DefaultResourceLoader, SettingsManager, type Extension } from "@earendil-works/pi-coding-agent";
import conf from "@/utils/conf";
import { isEnabled } from "@/utils/multiTenant/mode";
import { isLocalWorkspaceRequest } from "@/utils/workspace";
import { t } from "@/lib/i18n";

const maxBytes = 1024 * 1024;
const directory = join(dirname(conf.path), "piExtensions");
const diagnostics = new Map<string, string>();

export function reportLoadError(id: string, message?: string) {
  if (message) diagnostics.set(id, message);
  else diagnostics.delete(id);
}

const sdkToolNames = ["read", "write", "bash", "edit", "grep", "find", "ls", "powershell"];

export function canManage(req: Request) {
  return !isEnabled() && isLocalWorkspaceRequest(req);
}

export function list() {
  const names = conf.get("piExtensionNames", {});
  const enabled = new Set(conf.get("enabledPiExtensions", []));
  return [...new Set([...Object.keys(names), ...enabled])].map(id => ({ id, name: names[id] ?? `${id}.ts`, enabled: enabled.has(id), error: diagnostics.get(id) }));
}

async function extensionPath(id: string) {
  if (!/^[a-f0-9]{64}$/.test(id)) throw new Error(t`Pi 扩展标识无效`);
  if (!(await lstat(directory)).isDirectory()) throw new Error(t`Pi 扩展目录无效`);
  const path = join(directory, `${id}.ts`);
  const info = await lstat(path);
  if (!info.isFile() || info.size > maxBytes) throw new Error(t`Pi 扩展必须是 1 MB 以内的普通文件`);
  if (createHash("sha256").update(await readFile(path)).digest("hex") !== id) throw new Error(t`Pi 扩展内容已改变，请重新导入并启用`);
  return path;
}

export async function getEnabledPiExtensionPaths() {
  if (isEnabled()) return [];
  const paths = [];
  for (const id of new Set(conf.get("enabledPiExtensions", []))) {
    try { paths.push(await extensionPath(id)); }
    catch (error) { reportLoadError(id, error instanceof Error ? error.message : String(error)); }
  }
  return paths;
}

export function validateTools(extensions: Extension[], hostNames: string[]) {
  const reserved = new Set([...sdkToolNames, ...hostNames]);
  const tools = [];
  for (const extension of extensions) {
    if (!extension.tools.size) throw new Error(t`Pi 扩展没有注册工具，请检查是否调用了 pi.registerTool()`);
    for (const { definition } of extension.tools.values()) {
      const schema = definition.parameters;
      if (typeof definition.name !== "string" || !definition.name.trim() || typeof definition.execute !== "function"
        || !schema || typeof schema !== "object" || !("type" in schema) || schema.type !== "object") {
        throw new Error(t`Pi 工具定义无效，请检查工具名称、对象参数和 execute 函数`);
      }
      if (reserved.has(definition.name)) throw new Error(t`Pi 扩展工具名称冲突：${definition.name}`);
      reserved.add(definition.name);
      tools.push(definition);
    }
  }
  return tools;
}

export async function importExtension(name: string, source: string) {
  if (!source.trim() || Buffer.byteLength(source) > maxBytes) throw Object.assign(new Error(t`请选择 1 MB 以内的非空 TypeScript 文件`), { status: 400 });
  const id = createHash("sha256").update(source).digest("hex");
  await withFileAccess([directory + ".registry"], "write", async () => {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    if (!(await lstat(directory)).isDirectory()) throw new Error(t`Pi 扩展目录无效`);
    await writeAtomic(join(directory, `${id}.ts`), source, { mode: 0o600 });
    const names = conf.get("piExtensionNames", {});
    conf.set("piExtensionNames", { ...names, [id]: name });
  });
  return list();
}

export async function setEnabled(id: string, enabled: boolean) {
  return withFileAccess([directory + ".registry"], "write", async () => {
    const entry = list().find(item => item.id === id);
    if (!entry) throw Object.assign(new Error(t`找不到已导入的 Pi 扩展`), { status: 404 });
    if (entry.enabled === enabled) return list();
    const ids = new Set(conf.get("enabledPiExtensions", []));
    if (enabled) {
      ids.add(id);
      const paths = await Promise.all([...ids].map(extensionPath));
      const loader = new DefaultResourceLoader({ cwd: directory, agentDir: directory, settingsManager: SettingsManager.inMemory(),
        noExtensions: true, additionalExtensionPaths: paths, noContextFiles: true, noSkills: true, noPromptTemplates: true, noThemes: true });
      await loader.reload();
      const { extensions, errors } = loader.getExtensions();
      if (errors.length) throw Object.assign(new Error(t`Pi 扩展加载失败：${errors.map(item => item.error).join("\n")}`), { status: 400 });
      try { validateTools(extensions, []); }
      catch (error) { throw Object.assign(error as Error, { status: 409 }); }
    } else ids.delete(id);
    conf.set("enabledPiExtensions", [...ids]);
    reportLoadError(id);
    return list();
  });
}
