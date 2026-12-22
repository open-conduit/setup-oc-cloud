// Puts the oc-cloud in this repository on PATH. Nothing is downloaded, so
// the ref a workflow pins (a tag, or better a commit) is exactly what runs.
// It runs on the Node this action runs on, whatever Node the job sets up.
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

const env = (name) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} isn't set: run this as a GitHub Action`);
  return value;
};

const root = import.meta.dirname;
const command = path.join(root, "package", "oc-cloud.mjs");
const { version } = JSON.parse(
  readFileSync(path.join(root, "package", "package.json"), "utf8"),
);

const bin = path.join(env("RUNNER_TEMP"), "oc-cloud-bin");
mkdirSync(bin, { recursive: true });
writeFileSync(
  path.join(bin, "oc-cloud"),
  `#!/bin/sh\nexec "${process.execPath}" "${command}" "$@"\n`,
  { mode: 0o755 },
);
if (process.platform === "win32") {
  writeFileSync(
    path.join(bin, "oc-cloud.cmd"),
    `@"${process.execPath}" "${command}" %*\r\n`,
  );
}

appendFileSync(env("GITHUB_PATH"), `${bin}\n`);
appendFileSync(env("GITHUB_OUTPUT"), `version=${version}\n`);
console.log(`oc-cloud ${version} is on PATH`);
