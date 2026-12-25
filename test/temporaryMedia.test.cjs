const assert=require("node:assert/strict");
const fs=require("node:fs"); const path=require("node:path");
const { withTemporaryMediaDirectory,assertTemporaryMediaDirectory,cleanupTemporaryMediaDirectory }=require("../src/services/temporaryMediaService");
(async()=>{
 let a,b,failed;
 const results=await Promise.all([
   withTemporaryMediaDirectory(async dir=>{a=dir; assert.equal(assertTemporaryMediaDirectory(dir),dir); fs.writeFileSync(path.join(dir,"image.png"),"photo"); await new Promise(r=>setTimeout(r,30));assert.ok(fs.existsSync(path.join(dir,"image.png")));return "stored-in-drive";}),
   withTemporaryMediaDirectory(async dir=>{b=dir;fs.writeFileSync(path.join(dir,"reel.mp4"),"reel");return "stored-in-drive";})
 ]); assert.notEqual(a,b);assert.deepEqual(results,["stored-in-drive","stored-in-drive"]);assert.equal(fs.existsSync(a),false);assert.equal(fs.existsSync(b),false);
 await assert.rejects(withTemporaryMediaDirectory(async dir=>{failed=dir;fs.writeFileSync(path.join(dir,"partial.mp4"),"partial");throw Error("upload failed");}),/upload failed/);assert.equal(fs.existsSync(failed),false);
 await assert.rejects(cleanupTemporaryMediaDirectory(process.cwd()),/INVALID_TEMP_MEDIA_DIRECTORY/);
 console.log("PASS: isolated workspaces, concurrent runs, success/failure cleanup, rejects unrelated paths.");
})().catch(e=>{console.error(e);process.exitCode=1});
