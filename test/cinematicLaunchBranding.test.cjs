const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),path=require("node:path"),{execFile}=require("node:child_process"),{promisify}=require("node:util"),ffmpeg=require("ffmpeg-static");
const {watermarkArgs,watermarkFilter,renderBrandedVideo}=require("../src/services/cinematic/launchBranding");
const {withTemporaryMediaDirectory}=require("../src/services/temporaryMediaService");
const {nextPrompt}=require("../src/services/cinematic/storyDirector");
const run=promisify(execFile);
test("launch watermark requires approval, never overwrites or uses arbitrary text",async()=>{
 const source=path.resolve("source.mp4"),out=path.resolve("branded.mp4");
 assert.throws(()=>watermarkArgs(source,source));
 assert.throws(()=>watermarkArgs(source,"relative.mp4"));
 const args=watermarkArgs(source,out);
 assert.ok(args.includes("-n"));assert.match(watermarkFilter(),/LAARA/);
 assert.ok(args.includes("0:a:0?"));
 await assert.rejects(renderBrandedVideo({source,destination:out}),/approved completed video/);
});
test("real local silent original test video gets visible watermark at safe inset for each ratio",async()=>{
 await withTemporaryMediaDirectory(async dir=>{
  for(const [width,height] of [[180,320],[320,180],[240,240]]){
   const source=path.join(dir,"source-"+width+"x"+height+".mp4"),out=path.join(dir,"branded-"+width+"x"+height+".mp4");
   await run(ffmpeg,["-hide_banner","-loglevel","error","-n","-f","lavfi","-i","color=c=black:s="+width+"x"+height+":r=24:d=1","-an","-c:v","libx264","-pix_fmt","yuv420p",source]);
   const r=await renderBrandedVideo({source,destination:out,approved:true});
   assert.equal(r.brand,"LAARA");assert.ok(r.bytes>0);
   const f=await run(ffmpeg,["-hide_banner","-loglevel","error","-i",out,"-frames:v","1","-f","rawvideo","-pix_fmt","gray","-"],{encoding:"buffer",maxBuffer:width*height*2});
   const pixels=f.stdout;assert.equal(pixels.length,width*height);
   let brightTopLeft=0,brightOutside=0;
   for(let y=0;y<height;y++)for(let x=0;x<width;x++)if(pixels[y*width+x]>80){
    if(x<width*0.5&&y<height*0.35)brightTopLeft++;else brightOutside++;
   }
   assert.ok(brightTopLeft>10,"watermark text should visibly affect frame pixels");assert.equal(brightOutside,0);
   const probe=await run(ffmpeg,["-hide_banner","-i",out,"-f","null","-"],{maxBuffer:1024*1024});
   assert.match(probe.stderr,new RegExp(width+"x"+height));assert.match(probe.stderr,/Duration: 00:00:01\.00/);assert.doesNotMatch(probe.stderr,/Stream #0:1.*Audio/);
  }
 });
});
test("director receives story-specific opening, payoff and branding separation rules",()=>{
 const p=nextPrompt({title:"Story",premise:"Asha arrives",days:1,secondsPerDay:10,aspectRatio:"9:16",visualStyle:"Cinematic realism",language:"Hindi",cast:[],episodes:[]},{adaptive:true});
 for(const word of ["first 1-3 seconds","payoff to the opening promise","not a fake cliffhanger","only after an approved final edit"])assert.ok(p.systemPrompt.includes(word),word);
});
