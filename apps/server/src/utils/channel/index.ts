import { WeaveTV } from "./weaveTv";
import type { Channel } from "./types";

const channels = new Map<string, Channel>([["weaveTv", new WeaveTV()]]);

export function getChannel(): Channel {
  const source = channels.get(process.env.WEAVETV_CHANNEL?.trim() || "weaveTv");
  if (!source) throw Object.assign(new Error("渠道未配置，请检查 WEAVETV_CHANNEL"), { status: 503 });
  return source;
}
