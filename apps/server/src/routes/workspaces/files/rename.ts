import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.post("/", validateFields({ directory: z.string().min(1).max(4096), path: z.string().max(4096), target: z.string().min(1).max(4096) }), async (req, res) => {
  const directory = req.body.directory as string;
  const path = req.body.path as string;
  const target = req.body.target as string;
  if (!path || path === ".") throw Object.assign(new Error("不能修改工作区根目录"), { status: 400 });
  const storage = u.workspaceStorage.createWorkspaceStorage(req);
  await storage.resolve(directory, path);
  await storage.resolve(directory, target);
  const release = await storage.lock(directory, [path, target]);
  try { await storage.rename(directory, path, target); }
  finally { release(); }
  res.json(success());
});
