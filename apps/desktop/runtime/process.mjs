import { spawn } from "node:child_process";
let executable = process.execPath;
export const configureExecutable = (value) => {
  executable = value;
};
export const nodeExecutable = () => executable;
export function childEnvironment() {
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: "1" };
  for (const key of [
    "NODE_OPTIONS",
    "NODE_PATH",
    "WALLET_API_URL",
    "PREDICTION_API_PREFIX",
  ])
    delete env[key];
  return env;
}

/** No shell interpolation; limits output, duration and cancellation for every child. */
export function runJson(
  file,
  args,
  { input, signal, timeoutMs = 60000, env = process.env } = {},
) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new Error("操作已取消"));
      return;
    }
    const child = spawn(file, args, {
      env,
      shell: false,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "",
      finished = false;
    const finish = (error, result) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      if (error) {
        child.kill();
        reject(error);
      } else resolve(result);
    };
    const abort = () =>
      finish(new Error("操作已取消；若已提交交易，请先核实订单状态。"));
    const timer = setTimeout(
      () => finish(new Error("请求超时；执行结果可能未知，请先核实订单。")),
      timeoutMs,
    );
    signal?.addEventListener("abort", abort, { once: true });
    if (signal?.aborted) abort();
    child.on("error", (error) => finish(error));
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
      if (stdout.length > 4 * 1024 * 1024) finish(new Error("工具输出过大"));
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-4096);
    });
    child.on("close", (code) => {
      if (finished) return;
      if (code !== 0 && !stdout.trim()) {
        finish(
          new Error(
            `工具执行失败 (${code})：${stderr.trim().split("\n")[0]?.slice(0, 700) || "子进程未返回结果"}`,
          ),
        );
        return;
      }
      try {
        const result = JSON.parse(stdout);
        if (code !== 0 || result.success === false || result.error)
          throw new Error(
            result.error?.message || result.error || `工具失败 (${code})`,
          );
        finish(
          null,
          result.data && result.success === true ? result.data : result,
        );
      } catch (error) {
        finish(
          new Error(
            code !== 0
              ? `工具执行失败 (${code})：${error.message}`
              : `无法解析工具结果：${error.message}`,
          ),
        );
      }
    });
    child.stdin.on("error", () => {});
    child.stdin.end(input === undefined ? undefined : JSON.stringify(input));
  });
}
