import { Router } from "express";
import { success } from "@/lib/responseFormat";
import u from "@/utils";

export default Router().get("/", (req, res) => {
  const canManage = u.piExtensions.canManage(req);
  res.set("Cache-Control", "no-store").json(success({ canManage, extensions: canManage ? u.piExtensions.list() : [] }));
});
