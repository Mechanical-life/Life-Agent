// 进程入口（骨架冒烟用）：启动即打印健康检查 JSON 后退出。
// e2e 测试以函数级调用验证；本文件保证「进程可启动」有真实落点。
import { healthCheck } from "./index.js";

const result = healthCheck();
console.log(JSON.stringify(result));
