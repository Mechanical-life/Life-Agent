/**
 * MIT License
 *
 * Copyright (c) 2021-present Shigma
 *
 * Permission is hereby granted, free of charge, to any person obtaining a copy
 * of this software and associated documentation files (the "Software"), to deal
 * in the Software without restriction, including without limitation the rights
 * to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 * copies of the Software, and to permit persons to whom the Software is
 * furnished to do so, subject to the following conditions:
 *
 * The above copyright notice and this permission notice shall be included in
 * all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 * IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 * FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 * AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 * LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 * OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 * SOFTWARE.
 *
 * ---------------------------------------------------------------------------
 * 移植登记（批 1 报告 T1）：本文件移植自 cordiverse/cordis 仓库
 * `packages/core/src/utils.ts` 中的 `DisposableList` 类（MIT，台账 #4）。
 * 改编点：去掉对 cosmokit 的类型引用（原文件经 `WeakKey` 约束，本文件以
 * `object` 约束等价表达）；类逻辑（插入返回撤销函数、delete/clear/迭代顺序）
 * 与原文一致。源仓库：https://github.com/cordiverse/cordis
 * ---------------------------------------------------------------------------
 */

/**
 * An ordered list whose entries are removed through the disposers returned on insertion.
 * （effect 记账列表：注册即记账，条目只能经插入时返回的撤销函数摘除。）
 */
export class DisposableList<T extends object> {
  private sn = 0;
  private head = new Map<number, T>();
  private tail = new Map<number, T>();
  /* loop94: one value may be registered more than once (same dispose
     fn collected twice); track every registration so delete(value)
     removes all of them instead of orphaning all but the latest. */
  private weak = new WeakMap<T, Set<number>>();

  get length(): number {
    return this.head.size + this.tail.size;
  }

  private track(value: T, sn: number): void {
    let sns = this.weak.get(value);
    if (!sns) { sns = new Set(); this.weak.set(value, sns); }
    sns.add(sn);
  }

  private untrack(value: T, sn: number): void {
    const sns = this.weak.get(value);
    if (sns) { sns.delete(sn); if (!sns.size) this.weak.delete(value); }
  }

  push(value: T): () => boolean {
    /* loop94: validate before mutating — WeakMap.set used to throw
       AFTER tail.set, leaving a corrupt null entry in the list. */
    if (!value || (typeof value !== "object" && typeof value !== "function"))
      throw new TypeError("DisposableList.push: value must be an object");
    const sn = ++this.sn;
    this.tail.set(sn, value);
    this.track(value, sn);
    return () => { const removed = this.tail.delete(sn); if (removed) this.untrack(value, sn); return removed; };
  }

  unshift(value: T): () => boolean {
    if (!value || (typeof value !== "object" && typeof value !== "function"))
      throw new TypeError("DisposableList.unshift: value must be an object");
    const sn = -++this.sn;
    this.head.set(sn, value);
    this.track(value, sn);
    return () => { const removed = this.head.delete(sn); if (removed) this.untrack(value, sn); return removed; };
  }

  delete(value: T): boolean {
    if (!value || (typeof value !== "object" && typeof value !== "function")) return false;
    const sns = this.weak.get(value);
    if (!sns || !sns.size) return false;
    let removed = false;
    for (const sn of sns) removed = (sn < 0 ? this.head : this.tail).delete(sn) || removed;
    this.weak.delete(value);
    return removed;
  }

  clear(): T[] {
    const values = [...this];
    this.head.clear();
    this.tail.clear();
    for (const value of values) this.weak.delete(value);
    return values;
  }

  [Symbol.iterator](): IterableIterator<T> {
    /* loop94: always a snapshot — the tail used to be a live Map
       iterator, so deleting during iteration silently skipped the
       next entry while the head side was already snapshotted. */
    return [...this.head.values()].reverse().concat([...this.tail.values()]).values();
  }

  [Symbol.for("nodejs.util.inspect.custom")](): T[] {
    return [...this];
  }
}
