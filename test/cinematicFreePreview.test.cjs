const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{execFile}=require("node:child_process"),{promisify}=require("node:util"),ffmpeg=require("ffmpeg-static");
const {buildFreePreview,renderAnimatic}=require("../src/services/cinematic/freePreview");
const {withTemporaryMediaDirectory}=require("../src/services/temporaryMediaService");
const run=promisify(execFile);
const project={title:"Fictional King",days:5,secondsPerDay:23,cast:[{characterId:"demo",name:"King"}],episodes:[]};
test("offline template rehearses exact timing without generating or changing story state",()=>{const p=buildFreePreview(project);assert.equal(p.kind,"FREE_TIMING_PREVIEW");assert.equal(p.status,"DEMO_ONLY");assert.equal(p.shots.reduce((n,s)=>n+s.seconds,0),23);assert.deepEqual(project.episodes,[]);assert.equal(p.episode,1);assert.throws(()=>buildFreePreview({...project,days:0}));});
test("actual silent labelled animatic uses local FFmpeg and exact 10s timeline",async()=>{await withTemporaryMediaDirectory(async dir=>{
 const png=path.join(dir,"sample.png");
 await run(ffmpeg,["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","color=c=mediumpurple:s=720x1280","-frames:v","1","-threads","1",png]);
 const bytes=await fs.readFile(png);
 const out=await renderAnimatic({outputDirectory:dir,shots:[{bytes,seconds:4,camera:"wide",motion:"normal"},{bytes,seconds:6,camera:"tracking",motion:"slow-motion"}]});
 assert.equal(out.seconds,10);assert.ok((await fs.stat(out.path)).size>0);assert.equal(out.label,"STORYBOARD PREVIEW - NO AI VIDEO");
 const result=await run(ffmpeg,["-hide_banner","-i",out.path,"-f","null","-"],{maxBuffer:1024*1024});
 assert.match(result.stderr,/Duration: 00:00:10\.00/);
 assert.match(result.stderr,/720x1280/);
 assert.doesNotMatch(result.stderr,/Stream #0:1.*Audio/);
 });});
