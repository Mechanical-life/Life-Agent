// 框架入口（骨架）：汇总各层模块描述符，提供装配清单与健康检查函数。
// 产品功能不在批 0 范围；这里只有装配示例与健康检查，供四层测试自检骨架本身。

import { moduleInfo as kernel } from "./kernel/index.js";
import { moduleInfo as access } from "./access/index.js";
import { moduleInfo as gateway } from "./gateway/index.js";
import { moduleInfo as tools } from "./tools/index.js";
import { moduleInfo as sandbox } from "./sandbox/index.js";
import { moduleInfo as protocol, type HealthResponse } from "./protocol/index.js";
import { moduleInfo as plugins } from "./plugins/index.js";
import { moduleInfo as memory } from "./memory/index.js";
import { moduleInfo as browser } from "./browser/index.js";
import { moduleInfo as runtime } from "./runtime/index.js";

export interface ModuleDescriptor {
  name: string;
  layer: string;
  responsibility: string;
}

/** 示例装配（骨架自检用）：按定版分层顺序返回全部模块描述符。 */
export function assembleSkeleton(): ModuleDescriptor[] {
  return [kernel, access, gateway, tools, sandbox, protocol, plugins, memory, browser, runtime].map(
    (m) => ({ name: m.name, layer: m.layer, responsibility: m.responsibility }),
  );
}

/** 健康检查（函数级）：装配成功且模块数 > 0 时返回 ok。 */
export function healthCheck(): HealthResponse {
  const modules = assembleSkeleton();
  return { status: "ok", modules: modules.length };
}
