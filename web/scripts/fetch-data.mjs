// Fetch the latest website export written by the Databricks `web_export` task.
//
// Sources, in order:
//   UKPL_EXPORT_DIR=/path/to/web_export        a local export (scripts/run_local.py)
//   DATABRICKS_HOST + DATABRICKS_TOKEN          the Unity Catalog Volume, via the Files API
//     + UKPL_EXPORT_PATH=/Volumes/<catalog>/<schema>/web_export
//
// Downloads are kept in .next/cache (which Vercel keeps between Next.js builds), so an
// unchanged export is not downloaded twice, and if Databricks is unreachable (workspace
// stopped, token expired) the build still succeeds with the last export it saw.
//
// Output: .export/latest.json and the files it lists, relative to .export/.

import { createWriteStream } from "node:fs";
import { cp, mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

const root = path.resolve(import.meta.dirname, "..");
const target = path.join(root, ".export");
const cacheRoot = path.join(root, ".next", "cache", "ukpl-export");

async function exists(p) {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

async function fromLocal(dir) {
  const manifest = JSON.parse(await readFile(path.join(dir, "latest.json"), "utf8"));
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  for (const rel of Object.values(manifest.files).flat()) {
    await mkdir(path.dirname(path.join(target, rel)), { recursive: true });
    await cp(path.join(dir, rel), path.join(target, rel));
  }
  await writeFile(path.join(target, "latest.json"), JSON.stringify(manifest, null, 2));
  return manifest;
}

function filesApiUrl(host, volumePath) {
  const clean = volumePath.split("/").map(encodeURIComponent).join("/");
  return `${host.replace(/\/$/, "")}/api/2.0/fs/files${clean}`;
}

async function download(url, token, dest) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
      await mkdir(path.dirname(dest), { recursive: true });
      await pipeline(Readable.fromWeb(res.body), createWriteStream(dest + ".part"));
      await cp(dest + ".part", dest);
      await rm(dest + ".part");
      return;
    } catch (err) {
      if (attempt >= 4) throw err;
      console.warn(`  retry ${attempt} after: ${err.message}`);
      await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
}

async function fromDatabricks(host, token, volumePath) {
  const res = await fetch(filesApiUrl(host, `${volumePath}/latest.json`), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) throw new Error(`manifest: ${res.status} ${res.statusText}`);
  const manifest = await res.json();
  const runCache = path.join(cacheRoot, manifest.run_id);
  const files = Object.values(manifest.files).flat();
  console.log(`Export run ${manifest.run_id}: ${files.length} files`);

  let fetched = 0;
  const queue = [...files];
  async function worker() {
    while (queue.length) {
      const rel = queue.shift();
      const dest = path.join(runCache, rel);
      if (await exists(dest)) continue;
      await download(filesApiUrl(host, `${volumePath}/${rel}`), token, dest);
      fetched++;
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
  await writeFile(path.join(runCache, "latest.json"), JSON.stringify(manifest, null, 2));
  await writeFile(path.join(cacheRoot, "current"), manifest.run_id);
  console.log(`Downloaded ${fetched} files (${files.length - fetched} from build cache)`);
  return fromLocal(runCache);
}

async function fromCache() {
  const runId = (await readFile(path.join(cacheRoot, "current"), "utf8")).trim();
  console.warn(`Using cached export ${runId}`);
  return fromLocal(path.join(cacheRoot, runId));
}

async function main() {
  const { UKPL_EXPORT_DIR, DATABRICKS_HOST, DATABRICKS_TOKEN, UKPL_EXPORT_PATH } = process.env;
  let manifest;
  if (UKPL_EXPORT_DIR) {
    manifest = await fromLocal(path.resolve(UKPL_EXPORT_DIR.replace(/^~/, process.env.HOME)));
  } else if (DATABRICKS_HOST && DATABRICKS_TOKEN && UKPL_EXPORT_PATH) {
    try {
      manifest = await fromDatabricks(DATABRICKS_HOST, DATABRICKS_TOKEN, UKPL_EXPORT_PATH);
    } catch (err) {
      console.warn(`Databricks export unavailable: ${err.message}`);
      if (!(await exists(path.join(cacheRoot, "current")))) throw err;
      manifest = await fromCache();
    }
  } else if (await exists(path.join(target, "latest.json"))) {
    console.warn("No export source configured: reusing the existing .export folder");
    manifest = JSON.parse(await readFile(path.join(target, "latest.json"), "utf8"));
  } else {
    throw new Error(
      "No data. Set UKPL_EXPORT_DIR (local export) or DATABRICKS_HOST, DATABRICKS_TOKEN " +
        "and UKPL_EXPORT_PATH (e.g. /Volumes/ukpl_prod/property/web_export).",
    );
  }
  console.log(`Export ready: run ${manifest.run_id}, sales up to ${manifest.last_sale_date}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
