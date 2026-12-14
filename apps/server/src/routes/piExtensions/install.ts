import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success, error } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().post("/", validateFields({
  name: z.string().min(4).max(160).regex(/^[^/\\:\x00-\x1f]+\.ts$/i),
  source: z.string().min(1).max(1024 * 1024),
}), async (req, res) => {
  if (!u.piExtensions.canManage(req)) return res.status(403).json(error("仅本机用户可管理 Pi 扩展", null, 403));
  res.json(success(await u.piExtensions.importExtension(req.body.name, req.body.source)));
});
