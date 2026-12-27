const {test}=require("node:test"),assert=require("node:assert/strict");
const user="aaaaaaaaaaaaaaaaaaaaaaaa",other="bbbbbbbbbbbbbbbbbbbbbbbb",storyId="cccccccccccccccccccccccc",characterId="dddddddddddddddddddddddd";
const rows=new Map(),one=filter=>{const row=rows.get(String(filter._id));return row&&row.userId===filter.userId&&(!("revision" in filter)||row.revision===filter.revision)&&(!("busy" in filter)||row.busy===filter.busy)&&(!("draft" in filter)||(filter.draft===null?row.draft===null:row.draft!==null))&&(!filter.$expr||row.episodes.length<row.days)?row:null;};
const clone=x=>x==null?x:structuredClone(x),query=v=>({lean:async()=>clone(v)});
const apply=(r,u)=>{if(u.$set)Object.assign(r,u.$set);if(u.$inc)for(const [k,v] of Object.entries(u.$inc))r[k]+=v;if(u.$push)for(const [k,v] of Object.entries(u.$push))r[k].push(v);return r;};
const db={findOne:f=>query(one(f)),findOneAndUpdate:(f,u)=>{const r=one(f);return query(r?apply(r,u):null);},updateOne:async(f,u)=>{const r=one(f);if(r)apply(r,u);},countDocuments:async()=>rows.size,create:async o=>{const row={...o,_id:storyId,revision:0,busy:false,episodes:[],draft:null};rows.set(storyId,row);return clone(row);}};
const mock=(p,exports)=>{const id=require.resolve(p);require.cache[id]={id,filename:id,loaded:true,exports};};
let calls=0,blocked=false,malformed=false,libraryCharacter=null,imageCalls=0;
mock("../src/models/CinematicStory",db);
const matchCharacter=f=>libraryCharacter&&String(f._id)===characterId&&f.userId===user&&(!("sheet" in f)||libraryCharacter.sheet===null)&&(!("sheetGenerating" in f)||(f.sheetGenerating===true?libraryCharacter.sheetGenerating===true:libraryCharacter.sheetGenerating!==true));
mock("../src/models/Character",{findOneAndUpdate:(f,u)=>query(matchCharacter(f)?apply(libraryCharacter,u):null),updateOne:async(f,u)=>{if(!matchCharacter(f))return {matchedCount:0};apply(libraryCharacter,u);return {matchedCount:1,modifiedCount:1}},findOne:f=>query(libraryCharacter&&String(f._id)===characterId&&f.userId===user?libraryCharacter:null),find:f=>({lean:async()=>f.userId===user&&f._id.$in.includes(characterId)?[{_id:characterId,status:"active",name:"King",description:"Golden robe",referenceImage:{driveFileId:"private",mimeType:"image/png"}}]:[]})});
mock("../src/middleware/authMiddleware",(req,res,next)=>next());
mock("../src/services/ai/moderationService",{moderateText:async()=>{if(blocked){const e=Error("safety unavailable");e.code="MODERATION_UNAVAILABLE";throw e;}},moderateImage:async()=>{}});
mock("../src/services/ai/openaiService",{generateText:async prompts=>{calls++;const s={seconds:10,camera:"orbit",motion:"slow-motion",characterIds:[characterId],visual:"Hero enters",lighting:"Sunlight",dialogue:"Hello",sound:"Wind",direction:{framing:"Wide 24mm",cameraPath:"Slow push in",performance:"Calm gaze",spatial:"King in center",physics:"Grounded feet, contact shadows",startState:"King facing the gate",endState:"King near the gate",transition:"Cut on gaze",beats:[{seconds:5,action:"Approach the gate"},{seconds:5,action:"Pause and look"}]}};const adaptive=!!prompts.textFormat.schema.properties.pacing;const input=JSON.parse(prompts.userPrompt);const secs=adaptive?30:input.seconds;const shots=Array.from({length:secs/10},()=>s);return {text:malformed?"bad":JSON.stringify({title:"Arrival",summary:"Arrived",ending:"Sees a village",...(adaptive?{pacing:{recommendedSeconds:30,storyBeats:3,reason:"Allow a motivated establishing shot, slow motion on the arrival, and a reaction hold.",continuation:"Village meeting in the next episode"}}:{}),shots})};}});
mock("../src/services/ai/imageGenerationService",{generateImage:async({outputDirectory})=>{imageCalls++;const generatedPath=require("node:path").join(outputDirectory,"mock-six.png");await require("node:fs/promises").writeFile(generatedPath,Buffer.from("fake image bytes"));return {generatedPath};}});
mock("../src/services/googleDriveService",{downloadCharacterReference:async()=>Buffer.from("fake reference"),uploadCharacterToLibrary:async()=>({fileId:"mock-generated-sheet",folderId:"mock-folder"})});
process.env.LAARA_ENABLE_CINEMATIC_PILOT="true";process.env.LAARA_CINEMATIC_PILOT_USER_IDS=user;process.env.LAARA_CINEMATIC_ALLOW_GENERATION="true";
const router=require("../src/routes/cinematicRoutes");
async function run(path,method,body={},who=user){
 let result,nextCalled=false;
 const req={user:{userId:who},params:{id:storyId,characterId},body};
 const res={status(n){this.code=n;return this},json(o){result={status:this.code||200,body:o};return result}};
 router.stack[1].handle(req,res,()=>{nextCalled=true});
 if(!nextCalled)return result;
 const layer=router.stack.find(x=>x.route?.path===path&&x.route.methods[method]);
 await layer.route.stack[0].handle(req,res);return result;
}
test("pilot account scope, correct cast, paid confirmation, draft approval and fail-closed moderation",async()=>{
 const body={title:"Cinematic story",premise:"A king visits a town",days:2,secondsPerDay:20,characterIds:[characterId]};
 assert.equal((await run("/","post",body,other)).status,403);
 assert.equal((await run("/","post",{...body,characterIds:[other]})).status,400);
 let r=await run("/","post",body);assert.equal(r.status,201);
 const preview=await run("/:id/free-timing-preview","get");assert.equal(preview.status,200);assert.equal(preview.body.preview.kind,"FREE_TIMING_PREVIEW");assert.equal(preview.body.preview.shots.reduce((sum,s)=>sum+s.seconds,0),20);assert.equal(rows.get(storyId).episodes.length,0);assert.equal(calls,0);
 assert.equal((await run("/:id/plan","post",{})).status,403);assert.equal(calls,0);
 assert.equal((await run("/:id/plan","post",{confirmGeneration:true})).status,400);assert.equal(calls,0);
 blocked=true;r=await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId]});assert.equal(r.status,503);assert.equal(calls,0);assert.equal(rows.get(storyId).busy,false);blocked=false;
 malformed=true;r=await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId]});assert.equal(r.status,400);assert.equal(rows.get(storyId).draft,null);assert.equal(rows.get(storyId).busy,false);malformed=false;
 r=await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId]});assert.equal(r.status,200);assert.equal(r.body.story.draft.episode,1);
 assert.equal((await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId]})).status,409);
 assert.equal((await run("/:id/approve","post",{revision:0})).status,409);
 r=await run("/:id/approve","post",{revision:r.body.story.revision});assert.equal(r.status,200);assert.equal(r.body.story.episodes.length,1);assert.equal(r.body.story.draft,null);
 r=await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId]});assert.equal(r.body.story.draft.episode,2);
});

test("named project begins empty; explicit character membership is scoped and locked",async()=>{
 rows.clear();const before=calls;
 let r=await run("/projects","post",{title:"Ramayan"});assert.equal(r.status,201);assert.deepEqual(r.body.story.cast,[]);
 assert.equal((await run("/:id/cast/select","post",{characterIds:[other],revision:0})).status,400);
 assert.equal((await run("/:id/cast/select","post",{characterIds:[characterId],revision:0},other)).status,403);
 r=await run("/:id/cast/select","post",{characterIds:[characterId],revision:0});
 assert.equal(r.status,200);assert.equal(r.body.story.cast[0].characterId,characterId);assert.equal(calls,before);
 assert.equal((await run("/:id/cast/select","post",{characterIds:[],revision:0})).status,409);
 r=await run("/:id/cast/select","post",{characterIds:[],revision:1});assert.equal(r.status,200);assert.deepEqual(r.body.story.cast,[]);
});

test("saved six-angle sheet is reused without another image generation; scope verified",async()=>{
 rows.clear();await run("/projects","post",{title:"Ramayan"});
 libraryCharacter={_id:characterId,userId:user,scopeType:"project",scopeId:storyId,status:"active",name:"King",referenceImage:{driveFileId:"original",mimeType:"image/png"},sheet:{fileId:"saved-sheet",referenceFileId:"original",approved:true,mimeType:"image/png"}};
 assert.equal((await run("/:id/library/:characterId/sheet","post",{})).status,403);
 let r=await run("/:id/library/:characterId/sheet","post",{confirmGeneration:true});assert.equal(r.status,200);assert.equal(r.body.reused,true);assert.equal(r.body.sheet.fileId,"saved-sheet");
 r=await run("/:id/library/:characterId/sheet","post",{confirmGeneration:true});assert.equal(r.status,200);assert.equal(r.body.reused,true);
 libraryCharacter.scopeId=other;assert.equal((await run("/:id/library/:characterId/sheet","post",{confirmGeneration:true})).status,404);
 libraryCharacter=null;
});

test("two confirmed sheet requests generate at most one image and approval is reusable",async()=>{
 rows.clear();await run("/projects","post",{title:"Ramayan"});
 libraryCharacter={_id:characterId,userId:user,scopeType:"project",scopeId:storyId,status:"active",name:"King",description:"Costume",referenceImage:{driveFileId:"original",mimeType:"image/png"},sheet:null,sheetGenerating:false};
 const prior=imageCalls;
 const results=await Promise.all([run("/:id/library/:characterId/sheet","post",{confirmGeneration:true}),run("/:id/library/:characterId/sheet","post",{confirmGeneration:true})]);
 assert.equal(imageCalls,prior+1);assert.ok(results.some(r=>r.status===200));assert.equal(libraryCharacter.sheet.fileId,"mock-generated-sheet");
 const approval=await run("/:id/library/:characterId/approve-sheet","post",{fileId:"mock-generated-sheet"});assert.equal(approval.status,200);assert.equal(libraryCharacter.sheet.approved,true);
 const next=await run("/:id/library/:characterId/sheet","post",{confirmGeneration:true});assert.equal(next.body.reused,true);assert.equal(imageCalls,prior+1);
 libraryCharacter=null;
});

test("future episode plan changes preserve past durations, ratio and storyboard drafts",async()=>{
 rows.clear();await run("/projects","post",{title:"Ramayan"});
 const row=rows.get(storyId);Object.assign(row,{setupComplete:true,days:3,secondsPerDay:20,aspectRatio:"9:16",episodes:[{episode:1,summary:"Arrival",ending:"Next",shots:[{seconds:20,aspectRatio:"9:16"}]}]});
 let r=await run("/:id/settings","post",{revision:0,days:5,secondsPerDay:30,aspectRatio:"16:9"});
 assert.equal(r.status,200);assert.equal(r.body.story.days,5);assert.equal(r.body.story.aspectRatio,"16:9");assert.equal(r.body.story.secondsPerDay,30);assert.equal(r.body.story.episodes[0].durationSeconds,20);assert.equal(r.body.story.episodes[0].aspectRatio,"9:16");assert.equal(r.body.story.episodes[0].shots[0].aspectRatio,"9:16");
 assert.equal((await run("/:id/settings","post",{revision:0,days:5,secondsPerDay:30,aspectRatio:"16:9"})).status,409);
 assert.equal((await run("/:id/settings","post",{revision:1,days:0,secondsPerDay:30,aspectRatio:"16:9"})).status,400);
 row.draft={episode:2};assert.equal((await run("/:id/settings","post",{revision:1,days:5,secondsPerDay:30,aspectRatio:"1:1"})).status,409);
});

test("director recommends an expressive duration and caches exact user alternate without regenerating",async()=>{
 rows.clear();const before=calls;
 const body={title:"Pacing story",premise:"A king reaches a village and notices the gate",days:2,secondsPerDay:20,characterIds:[characterId]};
 let r=await run("/","post",body);assert.equal(r.status,201);
 r=await run("/:id/plan","post",{confirmGeneration:true,durationMode:"adaptive",characterIds:[characterId],scenePrompt:"The king walks slowly toward the village, pauses and notices the gate"});
 assert.equal(r.status,200);let draft=r.body.story.draft;assert.equal(draft.durationSeconds,30);assert.equal(draft.pacing.requestedSeconds,20);assert.equal(draft.pacing.recommendedSeconds,30);assert.equal(draft.pacing.selected,"recommended");assert.equal(draft.pacing.requestedReady,false);assert.equal(draft.shots.reduce((n,s)=>n+s.seconds,0),30);assert.equal(calls,before+1);
 let revision=r.body.story.revision;
 assert.equal((await run("/:id/pacing","post",{revision,choice:"requested"})).status,403);assert.equal(calls,before+1);
 malformed=true;r=await run("/:id/pacing","post",{revision,choice:"requested",confirmGeneration:true});assert.equal(r.status,400);assert.equal(rows.get(storyId).draft.pacing.selected,"recommended");assert.equal(rows.get(storyId).busy,false);malformed=false;
 r=await run("/:id/pacing","post",{revision,choice:"requested",confirmGeneration:true});assert.equal(r.status,200);draft=r.body.story.draft;assert.equal(draft.durationSeconds,20);assert.equal(draft.pacing.selected,"requested");assert.equal(draft.pacing.requestedReady,true);assert.equal(draft.shots.reduce((n,s)=>n+s.seconds,0),20);
 const generated=calls;
 r=await run("/:id/pacing","post",{revision:r.body.story.revision,choice:"recommended"});assert.equal(r.status,200);assert.equal(r.body.story.draft.durationSeconds,30);assert.equal(r.body.story.draft.pacing.selected,"recommended");
 r=await run("/:id/pacing","post",{revision:r.body.story.revision,choice:"requested"});assert.equal(r.status,200);assert.equal(r.body.story.draft.durationSeconds,20);assert.equal(calls,generated);
 r=await run("/:id/approve","post",{revision:r.body.story.revision});assert.equal(r.status,200);assert.equal(r.body.story.episodes[0].durationSeconds,20);assert.equal(r.body.story.episodes[0].alternatives,undefined);assert.equal(r.body.story.secondsPerDay,20);
});

test("storyboard-only local gate permits selected text planning without image access",async()=>{rows.clear();const generation=process.env.LAARA_CINEMATIC_ALLOW_GENERATION;const nodeEnv=process.env.NODE_ENV;process.env.LAARA_CINEMATIC_ALLOW_GENERATION="false";process.env.LAARA_CINEMATIC_ALLOW_STORYBOARD="true";process.env.NODE_ENV="development";try{const prior=calls,images=imageCalls;await run("/","post",{title:"Test",premise:"A king visits a town",days:2,secondsPerDay:20,characterIds:[characterId]});assert.equal((await run("/:id/plan","post",{characterIds:[characterId]})).status,403);assert.equal((await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId]},other)).status,403);const result=await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId],durationMode:"adaptive",includeVisualReferences:true});assert.equal(result.status,200);assert.ok(result.body.story.draft.shots[0].firstFramePrompt);assert.ok(result.body.story.draft.shots[0].motionPrompt);assert.equal(calls,prior+1);assert.equal(imageCalls,images);assert.equal((await run("/:id/library/:characterId/sheet","post",{confirmGeneration:true})).status,403);process.env.NODE_ENV="production";await run("/:id/discard","post",{revision:result.body.story.revision});assert.equal((await run("/:id/plan","post",{confirmGeneration:true,characterIds:[characterId]})).status,403);assert.equal(imageCalls,images);}finally{process.env.LAARA_CINEMATIC_ALLOW_GENERATION=generation;delete process.env.LAARA_CINEMATIC_ALLOW_STORYBOARD;if(nodeEnv===undefined)delete process.env.NODE_ENV;else process.env.NODE_ENV=nodeEnv;}});
