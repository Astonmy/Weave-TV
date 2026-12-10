import { Router } from "express";
import { z } from "zod";
import u from "@/utils";
import { validateFields } from "@/lib/middleware";
import { success } from "@/lib/responseFormat";

const router = Router();

export default router.get("/", validateFields({ directory: z.string().min(1).max(4096), path: z.string().max(4096).optional() }, "query"), async (req, res) => {
  const storage = u.workspaceStorage.createWorkspaceStorage(req);
  const result = await storage.list(req.query.directory as string, (req.query.path as string | undefined) ?? "");
  res.set("Cache-Control", "no-store").json(success(result));
});
