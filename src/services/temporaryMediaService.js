const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const ROOT = fs.realpathSync(os.tmpdir());
const PREFIX = "laara-generated-run-";
const MARKER = ".laara-workspace";
const MAX_AGE_MS = 24 * 60 * 60 * 1000;
const active = new Set();
function safePath(dir) {
  const resolved = path.resolve(dir);
  if (path.dirname(resolved) !== ROOT || !path.basename(resolved).startsWith(PREFIX)) throw new Error("INVALID_TEMP_MEDIA_DIRECTORY");
  return resolved;
}
function createTemporaryMediaDirectory() {
  const dir = fs.mkdtempSync(path.join(ROOT, PREFIX));
  active.add(dir);
  try { fs.writeFileSync(path.join(dir, MARKER), JSON.stringify({ pid: process.pid, createdAt: Date.now() }), {mode:0o600,flag:"wx"}); }
  catch (err) { active.delete(dir); try { fs.rmdirSync(dir); } catch {} throw err; }
  return dir;
}
function assertTemporaryMediaDirectory(dir) {
  if (!dir || !active.has(safePath(dir))) throw new Error("TEMP_MEDIA_WORKSPACE_REQUIRED");
  return safePath(dir);
}
async function cleanupTemporaryMediaDirectory(dir) {
  const resolved = assertTemporaryMediaDirectory(dir);
  try {
    const stat = await fs.promises.lstat(resolved);
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error("UNSAFE_TEMP_MEDIA_DIRECTORY");
    await fs.promises.rm(resolved,{recursive:true,force:true,maxRetries:2,retryDelay:150});
  } catch (error) {
    if (error.code !== "ENOENT") console.warn("LAARA temporary media cleanup deferred:",error.code || error.message);
  } finally { active.delete(resolved); }
}
async function withTemporaryMediaDirectory(work) {
  const dir = createTemporaryMediaDirectory();
  try { return await work(dir); } finally { await cleanupTemporaryMediaDirectory(dir); }
}
async function sweepStaleMediaDirectories(now = Date.now()) {
  for (const entry of await fs.promises.readdir(ROOT,{withFileTypes:true})) {
    if (!entry.isDirectory() || !entry.name.startsWith(PREFIX)) continue;
    const dir = safePath(path.join(ROOT,entry.name));
    if (active.has(dir)) continue;
    try {
      const st = await fs.promises.lstat(dir);
      if (!st.isDirectory() || st.isSymbolicLink()) continue;
      const markerPath=path.join(dir,MARKER);
      const markerStat=await fs.promises.lstat(markerPath);
      if (!markerStat.isFile() || markerStat.isSymbolicLink()) continue;
      const marker=JSON.parse(await fs.promises.readFile(markerPath,"utf8"));
      if (!Number.isInteger(marker.pid) || marker.pid<1 || !Number.isFinite(marker.createdAt) || now-marker.createdAt<MAX_AGE_MS || now-st.mtimeMs<MAX_AGE_MS) continue;
      try { process.kill(marker.pid,0); continue; } catch (e) { if(e.code!=="ESRCH") continue; }
      await fs.promises.rm(dir,{recursive:true,force:true,maxRetries:2,retryDelay:150});
    } catch (error) { if(error.code!=="ENOENT") console.warn("LAARA abandoned media cleanup skipped:",error.code || error.message); }
  }
}
function startTemporaryMediaCleanup(){
  const sweep=()=>sweepStaleMediaDirectories().catch(e=>console.warn("LAARA temp sweep deferred:",e.code||e.message));
  void sweep();
  const timer=setInterval(sweep,60*60*1000); timer.unref(); return timer;
}
module.exports={createTemporaryMediaDirectory,assertTemporaryMediaDirectory,cleanupTemporaryMediaDirectory,withTemporaryMediaDirectory,sweepStaleMediaDirectories,startTemporaryMediaCleanup};
