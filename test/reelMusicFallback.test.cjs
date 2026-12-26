const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),crypto=require("node:crypto"),{execFile}=require("node:child_process"),{promisify}=require("node:util"),ffmpeg=require("ffmpeg-static");
const {selectReelMusic,eligibleTracks}=require("../src/services/reelMusicService");
const {ORIGINAL_CUES,createCueWav}=require("../src/services/originalReelMusic");
const {withTemporaryMediaDirectory}=require("../src/services/temporaryMediaService");
const {convertImageToReel}=require("../src/services/mediaConverterService");
const run=promisify(execFile);
test("five distinct original cues are valid non-silent 10-second PCM, no clipped samples",()=>{
 const hashes=new Set();
 for(const cue of ORIGINAL_CUES){
  const wav=createCueWav(cue);
  assert.equal(wav.subarray(0,4).toString(),"RIFF");
  assert.equal(wav.readUInt32LE(40)/(wav.readUInt32LE(24)*2),10);
  let peak=0;for(let i=44;i<wav.length;i+=2)peak=Math.max(peak,Math.abs(wav.readInt16LE(i)));
  assert.ok(peak>2000&&peak<32000);
  hashes.add(crypto.createHash("sha256").update(wav).digest("hex"));
 }
 assert.equal(hashes.size,5);
});
test("production missing audio library now creates a private original fallback, no music remains silent",async()=>{
 await withTemporaryMediaDirectory(async dir=>{
  const noLibrary=path.join(dir,"missing");
  assert.deepEqual(eligibleTracks("cute",noLibrary),[]);
  assert.throws(()=>selectReelMusic("cute",{libraryRoot:noLibrary,outputDirectory:path.dirname(dir),choose:()=>0}),/INVALID_TEMP_MEDIA_DIRECTORY/);
  assert.equal(selectReelMusic("none",{libraryRoot:noLibrary,outputDirectory:dir}),null);
  const track=selectReelMusic("cute",{libraryRoot:noLibrary,outputDirectory:dir,choose:()=>2});
  assert.equal(track.id,"laara-original-cute-03");
  assert.equal(track.source,"laara-original");
  assert.equal(path.dirname(track.filePath),dir);
  const image=path.join(dir,"fixture.png");
  await run(ffmpeg,["-hide_banner","-loglevel","error","-f","lavfi","-i","color=s=180x320:c=purple","-frames:v","1","-threads","1",image]);
  const result=await convertImageToReel({imagePath:image,duration:10,audioPath:track.filePath});
  const probe=await run(ffmpeg,["-hide_banner","-i",result.filePath,"-f","null","-"],{maxBuffer:1024*1024});
  assert.match(probe.stderr,/Duration: 00:00:10\.0/);
  assert.match(probe.stderr,/Audio: aac/);
 });
});
test("existing reviewed private music keeps priority; unconfirmed entries are ignored",async()=>{
 await withTemporaryMediaDirectory(async dir=>{
  const library=path.join(dir,"library");await fs.mkdir(library);
  const file=path.join(library,"approved.wav");await fs.writeFile(file,createCueWav(ORIGINAL_CUES[0]));
  await fs.writeFile(path.join(library,"catalog.json"),JSON.stringify({tracks:[{id:"music",title:"Review fixture",file:"approved.wav",mood:"cute",enabled:true,rightsConfirmed:true,license:"test original"},{id:"unverified",title:"Unverified",file:"approved.wav",mood:"cute",enabled:true,rightsConfirmed:false,license:"unknown"}]}));
  assert.equal(eligibleTracks("cute",library).length,1);
  assert.equal(selectReelMusic("cute",{libraryRoot:library,outputDirectory:dir,choose:()=>0}).id,"music");
 });
});
