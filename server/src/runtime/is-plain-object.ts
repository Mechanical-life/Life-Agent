// isPlainObject 共享叶（D75 去重）：同一谓词原在 runtime/connector、
// runtime/models、runtime/update-fetch、runtime/update、access/
// json-output、kernel/loop/{deduction,interview,plan,text-protocol}、
// packages/{agent-package,manifest} 十一处各一份（七处 !== null、
// 三处 !!value、一处 const 箭头；唯一 falsy 的 object 是 null，
// 三种写法对一切输入同值，含已撤销 Proxy 的抛错形）。现收口本叶，
// 调用点零改、十一模块导出面零改（原定义均未导出）。名实登记：
// 本谓词不查原型，Date/Map/Set/类实例照样通过——与十一副本原义
// 逐字一致，不借去重收紧。零依赖，不进 runtime/index.ts 公共面
// （内部接缝，同 D52 crc32 / D74 sha256-hex 口径）。

export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** D76 同绑定别名：isRecord 十一副本（tools/{rich-card,peer-fetch,
 * validate}、runtime/bot-profiles、kernel/{egress,outbox}、memory/
 * pack、packages/profile-defaults、plugins/{compat,manifest,
 * permissions}）+ 后缀形 protocol/briefing isRecordShape、packages/
 * store isRecord105 + 同义异名 protocol/queue isPlainRecord、access/
 * compat isObj（const 箭头）、tools/capability62 isObj（无类型箭头）
 * 共十六处原各一份（三写法：!== null 十、
 * !!value 二、Boolean 四；唯一 falsy 的 object 是 null，三写法对一
 * 切输入同值，含已撤销 Proxy 抛错形）。现以同绑定别名收口本叶，
 * 各模块 import 时改名回原名，调用点零改、导出面零改（原定义均未
 * 导出）。isRecord === isPlainObject 同一函数对象。 */
export { isPlainObject as isRecord };
