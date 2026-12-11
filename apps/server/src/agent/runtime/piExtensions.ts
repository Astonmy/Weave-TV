import { lstat, readFile } from "@weavetv/file";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
import conf from "@/utils/conf";
import { isEnabled } from "@/utils/multiTenant/mode";
import { t } from "@/lib/i18n";

export async function getEnabledPiExtensionPaths() {
  if (isEnabled()) return [];
  const ids = conf.get("enabledPiExtensions", []);
  if (!ids.length) return [];
  const directory = join(dirname(conf.path), "piExtensions");
  if (!(await lstat(directory)).isDirectory()) throw new Error(t`Pi 扩展目录无效`);
  return Promise.all([...new Set(ids)].map(async id => {
    if (!/^[a-f0-9]{64}$/.test(id)) throw new Error(t`Pi 扩展标识无效`);
    const path = join(directory, `${id}.ts`);
    if (!(await lstat(path)).isFile()) throw new Error(t`Pi 扩展必须是普通文件`);
    const hash = createHash("sha256").update(await readFile(path)).digest("hex");
    if (hash !== id) throw new Error(t`Pi 扩展内容已改变，请重新导入并启用`);
    return path;
  }));
}
