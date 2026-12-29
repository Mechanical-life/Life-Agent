// 能力缝的定义层：Service 定义、Provider 注册、能力广告与协商。
// 语义借 DSH 能力缝（capability seam：一个 Service 定义 + 多 Provider +
// 能力广告协商、不支持先拒绝，借设计，台账 #5）；实现自研。
// 与 host.ts 的关系：能力缝运行时（单活动实现）归 Host；多 Provider 共存的
// 注册表与选优归本文件，胜出者再经 Host.provide() 进入能力缝被消费。

import type { Fiber } from "./fiber.js";

/** 类型化的服务定义令牌：key 是能力缝的稳定键，泛型只作类型标记。 */
export interface ServiceToken<S = unknown> {
  readonly key: string;
  readonly description?: string;
  readonly __type?: S;
}

export function defineService<S = unknown>(key: string, description?: string): ServiceToken<S> {
  if (!key || typeof key !== "string") {
    throw new TypeError("defineService: key must be a non-empty string");
  }
  const token: ServiceToken<S> = description === undefined ? { key } : { key, description };
  return Object.freeze(token);
}

/** 能力广告：能力名 → 等级（非负整数，越高越强）；未列出的能力按 0（不支持）。 */
export type CapabilityAdvertisement = Readonly<Record<string, number>>;

/** 能力需求：能力名 → 最低等级；不满足任一项即出局（不支持先拒绝）。 */
export type CapabilityRequirements = Readonly<Record<string, number>>;

export interface ProviderRegistration<S = unknown> {
  service: string;
  providerId: string;
  value: S;
  capabilities: CapabilityAdvertisement;
}

/**
 * 协商（纯函数）：在满足全部最低等级的候选里选优。
 * 选优序：①需求能力等级总和降序；②全部广告能力等级总和降序；
 * ③注册序升序（先到者胜，保证确定性）。无合格候选返回 null。
 */
export function negotiate<S = unknown>(
  registrations: readonly ProviderRegistration<S>[],
  requirements: CapabilityRequirements,
): ProviderRegistration<S> | null {
  const requiredCaps = Object.entries(requirements);
  const eligible = registrations.filter((reg) =>
    requiredCaps.every(([cap, min]) => (reg.capabilities[cap] ?? 0) >= min),
  );
  if (!eligible.length) return null;
  const score = (reg: ProviderRegistration<S>): [number, number] => {
    let required = 0;
    for (const [cap] of requiredCaps) required += reg.capabilities[cap] ?? 0;
    let total = 0;
    for (const level of Object.values(reg.capabilities)) total += level;
    return [required, total];
  };
  let best = eligible[0]!;
  let bestScore = score(best);
  for (const reg of eligible.slice(1)) {
    const s = score(reg);
    if (s[0] > bestScore[0] || (s[0] === bestScore[0] && s[1] > bestScore[1])) {
      best = reg;
      bestScore = s;
    }
  }
  return best;
}

/**
 * Provider 注册表：注册绑定 fiber 生命周期（注册即记账，卸载自动摘除），
 * 同服务多 Provider 共存，`select` 按需求协商选优。
 */
export class ProviderRegistry {
  private registrations: ProviderRegistration[] = [];

  register<S = unknown>(fiber: Fiber, registration: ProviderRegistration<S>): void {
    fiber.effect(() => {
      this.registrations.push(registration as ProviderRegistration);
      return () => {
        const index = this.registrations.indexOf(registration as ProviderRegistration);
        if (index !== -1) this.registrations.splice(index, 1);
      };
    }, `register-provider(${registration.service}/${registration.providerId})`);
  }

  list<S = unknown>(service: string): ProviderRegistration<S>[] {
    return this.registrations.filter((r) => r.service === service) as ProviderRegistration<S>[];
  }

  select<S = unknown>(
    service: string,
    requirements: CapabilityRequirements,
  ): ProviderRegistration<S> | null {
    return negotiate(this.list<S>(service), requirements);
  }

  get size(): number {
    return this.registrations.length;
  }
}
