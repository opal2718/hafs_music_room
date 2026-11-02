import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const [tool, ...args] = process.argv.slice(2);
const entries = {
  vinext: "node_modules/vinext/dist/cli.js",
  wrangler: "node_modules/wrangler/bin/wrangler.js",
};
if (!Object.hasOwn(entries, tool)) throw new Error("Expected vinext or wrangler.");

// Keep tool logs and local database state with the project. Account credentials
// stay in Wrangler's normal login storage, outside the source repository.
const environment = { ...process.env };
const defaults = {
  WRANGLER_LOG_PATH: path.join(root, ".wrangler/logs"),
  WRANGLER_SEND_METRICS: "false",
  WRANGLER_REGISTRY_PATH: path.join(root, ".wrangler/dev-registry"),
  MINIFLARE_REGISTRY_PATH: path.join(root, ".wrangler/registry"),
};
for (const [key, value] of Object.entries(defaults)) environment[key] ??= value;
if (tool === "vinext") environment.CLOUDFLARE_CF_FETCH_ENABLED ??= "false";

const result = spawnSync(process.execPath, [path.join(root, entries[tool]), ...args], {
  cwd: root,
  env: environment,
  stdio: "inherit",
});
if (result.error) throw result.error;
if (result.signal) process.kill(process.pid, result.signal);
else process.exitCode = result.status ?? 1;
