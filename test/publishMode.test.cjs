const assert=require("node:assert/strict");
const path=require("node:path");
const fs=require("node:fs");
const workspaces=[];let failUpload=false;
const root=path.resolve(__dirname,"../src");
function stub(rel,exports){const f=require.resolve(path.join(root,rel));require.cache[f]={id:f,filename:f,loaded:true,exports};}
const calls={uploads:[],conversions:[],instagram:0,music:0};
stub("services/reelMusicService",{normalizeMusicMood:x=>x||"none",selectReelMusic:()=>{calls.music++;return {id:"cute-01",mood:"cute",title:"Test",filePath:"existing-approved-audio.mp3"}}});
stub("services/googleDriveService",{
  uploadGeneratedImage:async x=>{assert.ok(fs.existsSync(x.filePath));if(failUpload)throw Error("mock Drive failure");calls.uploads.push(x);return {fileId:"image-"+calls.uploads.length,mimeType:x.mimeType,publicUrl:x.makePublic?"https://example.invalid/photo":null}},
  uploadGeneratedVideo:async x=>{assert.ok(fs.existsSync(x.filePath));if(failUpload)throw Error("mock Drive failure");calls.uploads.push(x);return {fileId:"video-"+calls.uploads.length,mimeType:x.mimeType,publicUrl:x.makePublic?"https://example.invalid/reel":null}},
  downloadCharacterReference:async ({userId,fileId})=>{assert.equal(userId,"owner");assert.equal(fileId,"video-1");return Buffer.from("mock-video")}
});
stub("services/mediaConverterService",{convertImageToReel:async x=>{calls.conversions.push(x);const filePath=path.join(path.dirname(x.imagePath),"demo.mp4");fs.writeFileSync(filePath,"mock video");return {fileName:"demo.mp4",filePath}}});
stub("services/instagramPhotoService",{normalizeInstagramPhoto:async(source)=> {const file=path.join(path.dirname(source),"preview.jpg");fs.writeFileSync(file,"mock jpeg");return file}});
for(const node of ["promptGenerator","characterReference","imageGenerator","captionHashtag"])stub("engine/nodes/"+node+"Node",{execute:async ({input,context})=>{const generatedPath=path.join(context.mediaDirectory,"image.png");if(node==="imageGenerator"){workspaces.push(context.mediaDirectory);fs.writeFileSync(generatedPath,"mock image");}return {...input,generatedPath,caption:"hello",hashtags:["#test"]};}});
let saved;
stub("services/executionService",{startNodeExecution:async()=>{},completeNodeExecution:async()=>{},failNodeExecution:async()=>{},getExecutionById:async ({userId,executionId})=>userId==="owner"&&executionId==="test"?saved:null});
stub("engine/nodes/instagramNode",{execute:async ({input})=>{calls.instagram++;return {...input,mediaId:"published"}}});
stub("engine/employeeEngine",{runEmployee:async()=>{throw Error("not allowed")}});
const {runImageEmployee}=require("../src/engine/employees/imageEmployee");
const {downloadDraftMedia}=require("../src/controllers/executionController");
const run=(publishMode,triggerMode,outputFormat="reel")=>runImageEmployee({employee:{_id:"employee",type:"image_reel",schedule:{triggerMode},content:{publishMode,outputFormat,musicMood:"cute"}},userId:"owner",executionId:"test",input:{publishMode:"auto",musicMood:"cute",previewFileId:"forged"}});
const res=()=>({code:200,headers:{},sendStatus(code){this.code=code;return this},set(h){this.headers=h;return this},send(buffer){this.buffer=buffer;return this},status(code){this.code=code;return this},json(data){this.data=data;return this}});
(async()=>{
 for(const trigger of ["MANUAL","AUTOMATIC"]){
   const prior=calls.uploads.length, draft=await run("draft",trigger);
   assert.equal(draft.output.publicationStatus,"READY_FOR_MANUAL_UPLOAD");
   assert.equal("generatedPath" in draft.output,false);
   assert.equal(draft.output.googleDrive.publicUrl,null);
   assert.equal(calls.instagram,0);assert.equal(calls.music,0);assert.equal(calls.conversions.at(-1).audioPath,undefined);
   assert.ok(calls.uploads.slice(prior).every(u=>u.makePublic===false));
   assert.ok(draft.output.previewFileId.startsWith("image-"));
   if(trigger==="MANUAL")saved={status:"success",finalOutput:draft.output};
 }
 const photo=await run("draft","MANUAL","photo");assert.equal(photo.output.previewFileId,null);assert.equal(calls.uploads.at(-1).makePublic,false);
 const out=await run("auto","AUTOMATIC");assert.equal(out.output.publicationStatus,"PUBLISHED");assert.equal(calls.instagram,1);assert.equal(calls.music,1);assert.equal(calls.conversions.at(-1).audioPath,"existing-approved-audio.mp3");assert.equal(calls.uploads.at(-1).makePublic,true);
 const manualAuto=await run("auto","MANUAL");assert.equal(manualAuto.output.publicationStatus,"PUBLISHED");assert.equal(calls.instagram,2);assert.equal(calls.music,2);assert.equal(calls.uploads.at(-1).makePublic,true);
 const wrong=res();await downloadDraftMedia({user:{userId:"other"},params:{executionId:"test"},query:{}},wrong);assert.equal(wrong.code,404);
 const good=res();await downloadDraftMedia({user:{userId:"owner"},params:{executionId:"test"},query:{}},good);assert.equal(good.code,200);assert.equal(good.headers["Cache-Control"],"private, no-store");assert.equal(good.buffer.toString(),"mock-video");
 assert.ok(workspaces.every(dir=>!fs.existsSync(dir)));failUpload=true;await assert.rejects(run("draft","MANUAL"),/mock Drive failure/);assert.ok(workspaces.every(dir=>!fs.existsSync(dir)));
 console.log("PASS manual and scheduled drafts: no music, no Instagram, private media; manual and scheduled auto publish verified; owner-only download.");
})().catch(e=>{console.error(e);process.exitCode=1});
