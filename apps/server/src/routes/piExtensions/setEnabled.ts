import { Router } from "express";
import { z } from "zod";
import { validateFields } from "@/lib/middleware";
import { success, error } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().put("/", validateFields({ id: z.string().regex(/^[a-f0-9]{64}$/), enabled: z.boolean() }), async (req, res) => {
  if (!u.piExtensions.canManage(req)) return res.status(403).json(error("仅本机用户可管理 Pi 扩展", null, 403));
  res.json(success(await u.piExtensions.setEnabled(req.body.id, req.body.enabled)));
});
