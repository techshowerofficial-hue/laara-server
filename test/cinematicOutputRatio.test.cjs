const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{execFile}=require("node:child_process"),{promisify}=require("node:util"),ffmpeg=require("ffmpeg-static"),run=promisify(execFile);
const {getFormat}=require("../src/services/cinematic/outputFormat");
const {normalizeStory,nextPrompt}=require("../src/services/cinematic/storyDirector");
const {renderAnimatic}=require("../src/services/cinematic/freePreview");
const {withTemporaryMediaDirectory}=require("../src/services/temporaryMediaService");
const {requestBody}=require("../src/services/cinematic/runwayAdapter");
test("ratio is validated, retained in director prompt, and mapped to provider output",()=>{const s=normalizeStory({title:"Fictional",premise:"Story",days:2,secondsPerDay:10,characterIds:["aaaaaaaaaaaaaaaaaaaaaaaa"],aspectRatio:"16:9"});assert.equal(s.aspectRatio,"16:9");assert.equal(JSON.parse(nextPrompt({...s,cast:[],episodes:[]}).userPrompt).aspectRatio,"16:9");assert.throws(()=>getFormat("5:4"));assert.equal(requestBody({frameBytes:Buffer.from("x"),shot:{seconds:4,aspectRatio:"1:1",visual:"Forest",camera:"wide",motion:"normal",lighting:"Sun"}}).ratio,"960:960");});
for(const [aspectRatio,size] of [["16:9","1280x720"],["1:1","960x960"]])test("real local MP4 "+aspectRatio+" format "+size,async()=>{await withTemporaryMediaDirectory(async dir=>{
 const png=path.join(dir,"sample.png");await run(ffmpeg,["-hide_banner","-loglevel","error","-y","-f","lavfi","-i","color=c=mediumpurple:s=720x1280","-frames:v","1","-threads","1",png]);
 const bytes=await fs.readFile(png);const out=await renderAnimatic({outputDirectory:dir,aspectRatio,shots:[{bytes,seconds:10,camera:"wide",motion:"normal"}]});
 const result=await run(ffmpeg,["-hide_banner","-i",out.path,"-f","null","-"],{maxBuffer:1024*1024});assert.ok(result.stderr.includes(size));assert.match(result.stderr,/Duration: 00:00:10\.00/);assert.equal(out.aspectRatio,aspectRatio);
 });});
