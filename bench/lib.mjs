// Shared by the hidden checks. Each check runs in its own process: `node hidden.mjs <workspace> <check>`.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const load = (dir, file) => import(pathToFileURL(path.join(dir, file)));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function main(checks) {
  const [dir, name] = process.argv.slice(2);
  if (dir === '--list') {
    console.log(JSON.stringify(Object.entries(checks).map(([check, c]) => ({ check, kind: c.kind }))));
    return;
  }
  await checks[name].run(path.resolve(dir));
  process.exit(0);
}
