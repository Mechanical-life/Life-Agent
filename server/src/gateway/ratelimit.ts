// 请求级固定窗口限流（SA 迁移补迁批，M-41；源 SA src/ratelimit.js
// v0.14 批 2）：一张 key → { start, count, windowMs } 的表，窗口
// 在该 key 下次命中时惰性重置；表涨过数千条时机会清扫过期桶，
// 内存有界、无定时器。刻意不持久化：重启即清零，对本闸守的端点
// 是宽容方向（最坏情况攻击者每次重启多得一个窗口——枚举敏感的
// 按账号限额在鉴权层另行落账，不在此处）。网关 BudgetGate 的
// 每分钟请求顶是滑动窗口的钱/速率闸，本件补的是 SA 那种任意
// key、任意窗口的通用固定窗口原语（端点面：登录尝试、webhook、
// 上传等），两者口径不同、并存。

export interface RateLimitVerdict {
  ok: boolean;
  /** 距窗口重置的秒数（向上取整，最小 1）；ok 时也给出当前窗口余量口径。 */
  retryAfter: number;
}

interface Bucket {
  start: number;
  count: number;
  windowMs: number;
}

const SWEEP_AT = 5000;

export class RateLimiter {
  private readonly buckets = new Map<string, Bucket>();
  private readonly now: () => number;
  /** loop88: 下次清扫的桶数门槛——原先 size>5000 后每次 hit 全表扫描，
   * 桶全未过期时攻击者以新 key 把每次命中拖成 O(n)。 */
  private nextSweepSize = SWEEP_AT;

  constructor(now: () => number = Date.now) {
    if (typeof now !== "function") throw new TypeError("RateLimiter: now must be a function");
    this.now = now;
  }

  /**
   * 记一次命中并给裁决。limit ≤ 0 ＝不限（恒 ok、retryAfter 0，
   * 与 SA 同口径）。超限时 retryAfter 为窗口剩余秒数。
   * loop88 fail-closed：NaN limit 原被 !limit 吞成不限、windowMs≤0
   * 每 hit 重置窗口等于不限、NaN window/now 产 retryAfter NaN 且
   * 窗口永不重置——坏规则/坏时钟一律 TypeError 响亮拒，不静默放行。
   */
  hit(key: string, rule: { limit: number; windowMs: number }, now: number = this.now()): RateLimitVerdict {
    if (typeof key !== "string" || !key) throw new TypeError("RateLimiter: key is required");
    if (!rule || typeof rule !== "object") throw new TypeError("RateLimiter: rule is required");
    const { limit, windowMs } = rule;
    if (typeof limit !== "number" || Number.isNaN(limit)) {
      throw new TypeError("RateLimiter: limit must be a number");
    }
    if (limit <= 0 || limit === Number.POSITIVE_INFINITY) return { ok: true, retryAfter: 0 };
    if (!Number.isInteger(limit)) throw new TypeError("RateLimiter: limit must be an integer");
    if (!Number.isFinite(windowMs) || windowMs <= 0) {
      throw new TypeError("RateLimiter: windowMs must be positive");
    }
    if (!Number.isFinite(now)) throw new TypeError("RateLimiter: now must be finite");
    let bucket = this.buckets.get(key);
    // loop88: 既有桶按其创建窗口过期（peek/sweep 同口径）；原先 hit
    // 用新规则窗口判过期、peek 用旧窗口，同一 key 两面结论相反。
    // 规则变更在下一窗口生效。
    if (!bucket || now - bucket.start >= bucket.windowMs) {
      bucket = { start: now, count: 0, windowMs };
      this.buckets.set(key, bucket);
    }
    bucket.count += 1;
    if (this.buckets.size > this.nextSweepSize) {
      for (const [k, v] of this.buckets) {
        if (now - v.start >= v.windowMs) this.buckets.delete(k);
      }
      this.nextSweepSize = Math.max(SWEEP_AT, this.buckets.size + 1000);
    }
    return {
      ok: bucket.count <= limit,
      // loop88: 时钟回退（now<start）时剩余封顶一个窗口，不报
      // 远超窗口的 retryAfter。
      retryAfter: Math.max(
        1,
        Math.ceil(Math.min(bucket.windowMs, bucket.start + bucket.windowMs - now) / 1000),
      ),
    };
  }

  /** 只读窥视某 key 的当前计数（不记命中；诊断/测试面用）。 */
  peek(key: string, now: number = this.now()): { count: number; windowMs: number } | null {
    const bucket = this.buckets.get(key);
    if (!bucket) return null;
    if (!Number.isFinite(now) || now - bucket.start >= bucket.windowMs) {
      if (Number.isFinite(now)) this.buckets.delete(key); // 过期桶顺手回收，size 口径真实
      return null;
    }
    return { count: bucket.count, windowMs: bucket.windowMs };
  }

  /** 当前桶数（内存水位可观测面）。 */
  get size(): number {
    return this.buckets.size;
  }
}

/** 模块级默认实例：与 SA 的单例 rateHit 相同的即取即用面。 */
export const defaultRateLimiter = new RateLimiter();

export function rateHit(
  key: string,
  rule: { limit: number; windowMs: number },
  now?: number,
): RateLimitVerdict {
  return defaultRateLimiter.hit(key, rule, now);
}
