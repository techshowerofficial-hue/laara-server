const express=require("express");
const mongoose=require("mongoose");
const fs=require("node:fs/promises");
const auth=require("../middleware/authMiddleware");
const Story=require("../models/CinematicStory");
const Character=require("../models/Character");
const {moderateText,moderateImage}=require("../services/ai/moderationService");
const {generateText}=require("../services/ai/openaiService");
const {generateImage}=require("../services/ai/imageGenerationService");
const {withTemporaryMediaDirectory}=require("../services/temporaryMediaService");
const {downloadCharacterReference,uploadCharacterToLibrary}=require("../services/googleDriveService");
const {normalizeStory,lockedCast,nextPrompt,validatePlan,validateAdaptivePlan}=require("../services/cinematic/storyDirector");
const {sceneRequest,visualDirectorInput}=require("../services/cinematic/sceneRequest");
const {auditDirectorPlan}=require("../services/cinematic/directorQuality");
const router=express.Router();
router.use(auth);
router.use((req,res,next)=>{
  const allowed=(process.env.LAARA_CINEMATIC_PILOT_USER_IDS||"").split(",").map(x=>x.trim());
  if(process.env.LAARA_ENABLE_CINEMATIC_PILOT!=="true"||!allowed.includes(String(req.user.userId))) return res.status(403).json({success:false,message:"Cinematic pilot is not enabled for this account."});
  next();
});
const handler=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){const status=e.status||((e.code==="CONTENT_BLOCKED")?400:(e.code==="MODERATION_UNAVAILABLE")?503:500);res.status(status).json({success:false,message:status===500?"Cinematic pilot request failed.":e.message});}};
const owner=req=>({userId:req.user.userId});
const query=req=>{if(!mongoose.isValidObjectId(req.params.id)){const e=Error("Invalid story ID.");e.status=400;throw e;}return {...owner(req),_id:req.params.id};};
const reject=(res,message,status=409)=>res.status(status).json({success:false,message});
const projectFolderName=story=>String(story.title||"Project").replace(/[\\/:*?"<>|]/g,"-").trim().slice(0,100)+" - "+story._id;
router.get("/",handler(async(req,res)=>{
 const stories=await Story.find(owner(req)).select("-cast.referenceFileId").sort({updatedAt:-1}).limit(30).lean();
 res.json({success:true,stories});
}));
router.post("/",handler(async(req,res)=>{
 const body=normalizeStory(req.body);
 const chars=await Character.find({...owner(req),_id:{$in:body.characterIds},status:"active"}).lean();
 if(chars.length!==body.characterIds.length)return reject(res,"Selected characters unavailable.",400);
 const ordered=body.characterIds.map(id=>chars.find(c=>String(c._id)===id));
 await moderateText([body.title,body.premise,body.visualStyle,body.language,...ordered.map(c=>c.name+" "+(c.description||""))].join("\n"));
 if(await Story.countDocuments(owner(req))>=10) return reject(res,"Pilot limited to ten stories.",400);
 const story=await Story.create({...body,userId:req.user.userId,cast:lockedCast(ordered)});
 res.status(201).json({success:true,story});
}));
router.get("/:id",handler(async(req,res)=>{
 const story=await Story.findOne(query(req)).lean();
 if(!story)return reject(res,"Story not found.",404);
 res.json({success:true,story});
}));
const canGenerate=(req,res)=>{
 if(process.env.LAARA_CINEMATIC_ALLOW_GENERATION!=="true"||req.body.confirmGeneration!==true) {reject(res,"Pilot generation is disabled or not explicitly confirmed.",403);return false;}
 return true;
};
const canPlan=(req,res)=>{
 if(process.env.LAARA_CINEMATIC_ALLOW_GENERATION==="true")return canGenerate(req,res);
 if(process.env.NODE_ENV!=="production"&&process.env.LAARA_CINEMATIC_ALLOW_STORYBOARD==="true"&&req.body.confirmGeneration===true)return true;
 reject(res,"Storyboard generation is disabled or not explicitly confirmed.",403);return false;
};
const quickUsers=new Set();
router.post("/quick-storyboard",handler(async(req,res)=>{
 if(!canPlan(req,res))return;
 const userId=String(req.user.userId);if(quickUsers.has(userId))return reject(res,"A quick storyboard is already generating.",409);
 quickUsers.add(userId);
 try{const storyboard=await require("../services/cinematic/quickStoryboard").quickStoryboard(req.body,{generateText,moderateText,moderateImage});res.json({success:true,storyboard,videoAvailable:false});}finally{quickUsers.delete(userId);}
}));
router.post("/:id/plan",handler(async(req,res)=>{
 if(!canPlan(req,res))return;
 const id=query(req);
 const story=await Story.findOneAndUpdate({...id,setupComplete:{$ne:false},busy:false,draft:null,$expr:{$lt:[{$size:"$episodes"},"$days"]}},{$set:{busy:true}},{new:true}).lean();
 if(!story)return reject(res,"Story unavailable, complete, busy, or already has a draft.");
 try{
   const selected=sceneRequest(story,req.body);
   const adaptive=req.body.durationMode==="adaptive";
   const prompts=nextPrompt(selected.project,{adaptive});
   await moderateText(prompts.userPrompt);
   const referenceImages=selected.includeVisualReferences?await visualDirectorInput({cast:selected.project.cast,userId:req.user.userId,download:downloadCharacterReference,moderateImage}):[];
   const result=await generateText({...prompts,referenceImages,maxOutputTokens:adaptive?10000:Math.min(10000,Math.max(3200,story.secondsPerDay*170)),storeResponse:false});
   const draft=adaptive?validateAdaptivePlan(result.text,selected.project):validatePlan(result.text,selected.project,{requireDirection:true});
   draft.aspectRatio=story.aspectRatio||"9:16";draft.durationSeconds=draft.durationSeconds||story.secondsPerDay;draft.visualStyle=story.visualStyle;draft.language=story.language;
   draft.scenePrompt=selected.scenePrompt;draft.selectedCharacterIds=selected.selectedCharacterIds;draft.visualReferencesUsed=selected.includeVisualReferences;
   draft.quality=auditDirectorPlan(draft,selected.project);
   await moderateText(JSON.stringify(draft));
   const updated=await Story.findOneAndUpdate({...id,revision:story.revision,busy:true},{$set:{draft,busy:false},$inc:{revision:1}},{new:true}).lean();
   if(!updated)return reject(res,"Story changed; reopen it.");
   res.json({success:true,story:updated});
 }finally{await Story.updateOne({...id,revision:story.revision,busy:true},{$set:{busy:false}});}
}));
// Keep the recommended storyboard as the source of truth. A shorter alternate is
// generated only on an explicit request and then cached; toggling never regenerates it.
router.post("/:id/pacing",handler(async(req,res)=>{
 const id=query(req),choice=req.body.choice;
 if(!["requested","recommended"].includes(choice))return reject(res,"Choose a supported pacing option.",400);
 const story=await Story.findOne(id).lean();
 const original=story?.draft,pacing=original?.pacing;
 if(!story||!pacing||story.busy||req.body.revision!==story.revision)return reject(res,"Storyboard not available or changed; reopen it.");
 if(choice===pacing.selected||pacing.requestedSeconds===pacing.recommendedSeconds)return res.json({success:true,story});
 const {alternatives:cached={},...current}=original;
 const alternatives={...cached,[pacing.selected]:current};
 let variant=alternatives[choice];
 if(variant){
  const draft={...variant,pacing:{...pacing,selected:choice,requestedReady:true},alternatives};
  const updated=await Story.findOneAndUpdate({...id,busy:false,revision:story.revision,draft:{$ne:null}},{$set:{draft},$inc:{revision:1}},{new:true}).lean();
  if(!updated)return reject(res,"Storyboard changed; reopen it.");
  return res.json({success:true,story:updated,reused:true});
 }
 if(choice!=="requested")return reject(res,"Recommended storyboard unavailable.");
 if(!canPlan(req,res))return;
 const claimed=await Story.findOneAndUpdate({...id,busy:false,revision:story.revision,draft:{$ne:null}},{$set:{busy:true}},{new:true}).lean();
 if(!claimed)return reject(res,"Storyboard changed; reopen it.");
 try{
  const source=alternatives.recommended;
  if(!source)return reject(res,"Recommended storyboard unavailable.");
  const selected=sceneRequest(story,{characterIds:source.selectedCharacterIds,scenePrompt:source.scenePrompt,includeVisualReferences:false});
  const exact={...selected.project,secondsPerDay:pacing.requestedSeconds,aspectRatio:source.aspectRatio,visualStyle:source.visualStyle,language:source.language};
  const prompts=nextPrompt(exact,{condensedFrom:source});
  await moderateText(prompts.userPrompt);
  // The initial recommended version already analyzed references. Retime uses its shot
  // directions, continuity, and locked names rather than downloading images again.
  const result=await generateText({...prompts,referenceImages:[],maxOutputTokens:Math.min(10000,Math.max(3200,pacing.requestedSeconds*170)),storeResponse:false});
  const retimed=validatePlan(result.text,exact,{requireDirection:true});
  variant={...retimed,aspectRatio:source.aspectRatio,durationSeconds:pacing.requestedSeconds,visualStyle:source.visualStyle,language:source.language,scenePrompt:source.scenePrompt,selectedCharacterIds:source.selectedCharacterIds,visualReferencesUsed:source.visualReferencesUsed,pacing:{...pacing,selected:"requested",requestedReady:true}};
  variant.quality=auditDirectorPlan(variant,exact);
  const draft={...variant,alternatives:{...alternatives,requested:variant}};
  await moderateText(JSON.stringify(variant));
  const updated=await Story.findOneAndUpdate({...id,revision:story.revision,busy:true},{$set:{draft,busy:false},$inc:{revision:1}},{new:true}).lean();
  if(!updated)return reject(res,"Storyboard changed; reopen it.");
  res.json({success:true,story:updated,reused:false});
 }finally{await Story.updateOne({...id,revision:story.revision,busy:true},{$set:{busy:false}});}
}));
router.post("/:id/approve",handler(async(req,res)=>{
 const id=query(req);
 const story=await Story.findOne(id).lean();
 if(!story||!story.draft||story.busy||req.body.revision!==story.revision)return reject(res,"No matching active storyboard draft.");
 const updated=await Story.findOneAndUpdate({...id,revision:story.revision,busy:false},{$push:{episodes:((({alternatives,...chosen})=>chosen)(story.draft))},$set:{draft:null},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"Story changed; reopen it.");
 res.json({success:true,story:updated});
}));
router.post("/:id/discard",handler(async(req,res)=>{
 const updated=await Story.findOneAndUpdate({...query(req),revision:req.body.revision,busy:false,draft:{$ne:null}},{$set:{draft:null},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"No matching active storyboard draft.");
 res.json({success:true,story:updated});
}));
// A six-angle reference is owned by the Character, not by an episode.
async function libraryCharacter(req){
 const story=await Story.findOne(query(req)).lean();
 if(!story||!mongoose.isValidObjectId(req.params.characterId))return null;
 const c=await Character.findOne({...owner(req),_id:req.params.characterId,status:"active"}).lean();
 if(!c?.referenceImage?.driveFileId)return null;
 const legacy=story.cast.find(x=>x.characterId===String(c._id)&&x.referenceFileId===c.referenceImage.driveFileId);
 if(c.scopeType?c.scopeType!=="project"||String(c.scopeId)!==String(story._id):!legacy)return null;
 const sheet=c.sheet?.referenceFileId===c.referenceImage.driveFileId?c.sheet:legacy?.sheet?{...legacy.sheet,referenceFileId:c.referenceImage.driveFileId}:null;
 return {story,c,sheet};
}
const sheetInfo=sheet=>sheet?{fileId:sheet.fileId,approved:!!sheet.approved}:null;
const librarySheet=handler(async(req,res)=>{
 if(!canGenerate(req,res))return;
 const target=await libraryCharacter(req);
 if(!target)return reject(res,"Character not found in project.",404);
 const {story,c,sheet}=target,ref=c.referenceImage.driveFileId;
 if(sheet?.fileId)return res.json({success:true,sheet:sheetInfo(sheet),reused:true});
 const filter={...owner(req),_id:c._id,status:"active","referenceImage.driveFileId":ref};
 const claimed=await Character.findOneAndUpdate({...filter,sheet:null,sheetGenerating:{$ne:true}},{$set:{sheetGenerating:true}},{new:true}).lean();
 if(!claimed)return reject(res,"Sheet is already saved or generation is in progress. Reopen the character.");
 try{
  await moderateText(c.name+" "+c.description);
  const bytes=await downloadCharacterReference({userId:req.user.userId,fileId:ref});
  await moderateImage(bytes,c.referenceImage.mimeType);
  const saved=await withTemporaryMediaDirectory(async(outputDirectory)=>{
   const prompt="Create a single 2-by-3 six-angle character turnaround reference sheet. All six panels depict the exact same named character: front full body, left profile, right profile, back full body, three-quarter full body, and close-up face. Preserve identity, physique, costume, face geometry, colors and materials across every view. Neutral backdrop and consistent lighting. No extra characters. "+c.name+" "+c.description;
   const output=await generateImage({prompt,references:[{name:c.name,description:c.description,bytes,mimeType:c.referenceImage.mimeType}],outputDirectory});
   const data=await fs.readFile(output.generatedPath);
   await moderateImage(data,"image/png");
   const uploaded=await uploadCharacterToLibrary({userId:req.user.userId,characterId:c._id,characterName:c.name,fileName:"six-angle-character-sheet.png",buffer:data,mimeType:"image/png"});
   return {fileId:uploaded.fileId,mimeType:"image/png",referenceFileId:ref,approved:false};
  });
  const updated=await Character.findOneAndUpdate({...filter,sheetGenerating:true},{$set:{sheet:saved,sheetGenerating:false}},{new:true}).lean();
  if(!updated)return reject(res,"Character changed; reopen it.");
  res.json({success:true,sheet:sheetInfo(saved),reused:false});
 }finally{await Character.updateOne({...filter,sheetGenerating:true},{$set:{sheetGenerating:false}});}
});
router.post("/:id/library/:characterId/sheet",librarySheet);
// Old clients may request a sheet; share the same one-time claim, never charge twice.
router.post("/:id/characters/:characterId/sheet",librarySheet);
router.get("/:id/library/:characterId/sheet",handler(async(req,res)=>{
 const target=await libraryCharacter(req);
 if(!target?.sheet?.fileId)return reject(res,"Sheet not found.",404);
 const bytes=await downloadCharacterReference({userId:req.user.userId,fileId:target.sheet.fileId});
 res.set("Cache-Control","no-store").json({success:true,sheet:sheetInfo(target.sheet),image:"data:image/png;base64,"+bytes.toString("base64")});
}));
router.post("/:id/library/:characterId/approve-sheet",handler(async(req,res)=>{
 const target=await libraryCharacter(req);
 if(!target?.sheet?.fileId||req.body.fileId!==target.sheet.fileId)return reject(res,"No matching sheet ready for approval.");
 const {story,c,sheet}=target;
 if(story.busy||story.draft)return reject(res,"Finish the active storyboard before changing identity references.");
 const approved={...sheet,approved:true};
 const saved=await Character.updateOne({...owner(req),_id:c._id,status:"active","referenceImage.driveFileId":approved.referenceFileId,sheetGenerating:{$ne:true}},{$set:{sheet:approved}});
 if(!saved.matchedCount)return reject(res,"Character changed; reopen its sheet.");
 await Story.updateOne({...query(req),busy:false,draft:null,cast:{$elemMatch:{characterId:String(c._id),referenceFileId:approved.referenceFileId}}},{$set:{"cast.$.sheet":{fileId:approved.fileId,mimeType:"image/png",approved:true}},$inc:{revision:1}});
 res.json({success:true,sheet:sheetInfo(approved)});
}));
router.get("/:id/characters/:characterId/sheet",handler(async(req,res)=>{
 const story=await Story.findOne(query(req)).lean();
 const sheet=story?.cast.find(c=>c.characterId===req.params.characterId)?.sheet;
 if(!sheet)return reject(res,"Sheet not found.",404);
 const bytes=await downloadCharacterReference({userId:req.user.userId,fileId:sheet.fileId});
 res.set("Cache-Control","no-store").json({success:true,image:"data:image/png;base64,"+bytes.toString("base64")});
}));
router.post("/:id/characters/:characterId/approve-sheet",handler(async(req,res)=>{
 const updated=await Story.findOneAndUpdate({...query(req),revision:req.body.revision,busy:false,cast:{$elemMatch:{characterId:req.params.characterId,"sheet.approved":false,"sheet.fileId":{$type:"string"}}}},{$set:{"cast.$.sheet.approved":true},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"No matching sheet ready for approval.");
 res.json({success:true,story:updated});
}));
async function privateFrameUpload({userId,storyId,episode,shot,bytes}){
 const {getDriveClient,findOrCreateFolder}=require("../services/googleDriveService");
 const {Readable}=require("node:stream");
 const {drive}=await getDriveClient(userId);
 const root=await findOrCreateFolder({drive,name:"Laara",parentId:"root"});
 const cinematic=await findOrCreateFolder({drive,name:"Cinematic Stories",parentId:root.id});
 const story=await findOrCreateFolder({drive,name:"Story-"+storyId,parentId:cinematic.id});
 const folder=await findOrCreateFolder({drive,name:"Episode-"+episode,parentId:story.id});
 const saved=await drive.files.create({requestBody:{name:"shot-"+shot+"-keyframe.png",mimeType:"image/png",parents:[folder.id]},media:{mimeType:"image/png",body:Readable.from(bytes)},fields:"id"});
 return {fileId:saved.data.id};
}
router.post("/:id/episodes/:episode/shots/:shot/frame",handler(async(req,res)=>{
 if(!canGenerate(req,res))return;
 const id=query(req),episode=Number(req.params.episode),shotNum=Number(req.params.shot);
 if(!Number.isInteger(episode)||episode<1||!Number.isInteger(shotNum)||shotNum<1)return reject(res,"Invalid episode or shot.",400);
 const story=await Story.findOneAndUpdate({...id,busy:false,revision:req.body.revision},{$set:{busy:true}},{new:true}).lean();
 if(!story)return reject(res,"Story changed or is busy.");
 try{
   const shot=story.episodes.find(e=>e.episode===episode)?.shots.find(s=>s.shot===shotNum);
   if(!shot||shot.frame)return reject(res,"Shot unavailable or already has a saved keyframe.");
   const {generateApprovedFrame,reviewFrame}=require("../services/cinematic/frameService");
   const {openai}=require("../services/ai/openaiService");
   const frame=await generateApprovedFrame({shot,cast:story.cast,userId:req.user.userId,storyId:String(story._id),episode,dependencies:{download:downloadCharacterReference,generate:generateImage,moderateImage,moderateText,temp:withTemporaryMediaDirectory,review:args=>reviewFrame({...args,client:openai}),upload:privateFrameUpload}});
   shot.frame=frame;
   const updated=await Story.findOneAndUpdate({...id,busy:true,revision:story.revision},{$set:{episodes:story.episodes,busy:false},$inc:{revision:1}},{new:true}).lean();
   if(!updated)return reject(res,"Story changed; reopen it.");
   res.json({success:true,story:updated});
 }finally{await Story.updateOne({...id,revision:story.revision,busy:true},{$set:{busy:false}});}
}));
router.get("/:id/episodes/:episode/shots/:shot/frame",handler(async(req,res)=>{
 const story=await Story.findOne(query(req)).lean();
 const frame=story?.episodes.find(e=>e.episode===Number(req.params.episode))?.shots.find(s=>s.shot===Number(req.params.shot))?.frame;
 if(!frame)return reject(res,"Keyframe not found.",404);
 const bytes=await downloadCharacterReference({userId:req.user.userId,fileId:frame.fileId});
 res.set("Cache-Control","no-store").json({success:true,image:"data:image/png;base64,"+bytes.toString("base64")});
}));
router.post("/:id/episodes/:episode/shots/:shot/approve-frame",handler(async(req,res)=>{
 const id=query(req),story=await Story.findOne(id).lean();
 const shot=story?.episodes.find(e=>e.episode===Number(req.params.episode))?.shots.find(s=>s.shot===Number(req.params.shot));
 if(!shot?.frame||shot.frame.status!=="REVIEW_REQUIRED"||story.busy||story.revision!==req.body.revision)return reject(res,"No matching keyframe pending approval.");
 shot.frame.status="APPROVED";
 const updated=await Story.findOneAndUpdate({...id,revision:story.revision,busy:false},{$set:{episodes:story.episodes},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"Story changed; reopen it.");
 res.json({success:true,story:updated});
}));
router.get("/:id/free-timing-preview",handler(async(req,res)=>{
 const story=await Story.findOne(query(req)).lean();
 if(!story)return reject(res,"Story not found.",404);
 const {buildFreePreview}=require("../services/cinematic/freePreview");
 res.json({success:true,preview:buildFreePreview(story)});
}));
router.post("/:id/episodes/:episode/animatic",handler(async(req,res)=>{
 const id=query(req),episodeNumber=Number(req.params.episode);
 if(!Number.isInteger(episodeNumber)||episodeNumber<1)return reject(res,"Invalid episode.",400);
 const story=await Story.findOneAndUpdate({...id,busy:false,revision:req.body.revision},{$set:{busy:true}},{new:true}).lean();
 if(!story)return reject(res,"Story changed or is busy.");
 try{
  const episode=story.episodes.find(e=>e.episode===episodeNumber);
  if(!episode||episode.animatic)return reject(res,"Approved storyboard missing or a preview already exists.");
  if(episode.shots.some(s=>s.frame?.status!=="APPROVED"))return reject(res,"Approve all keyframes before rendering the free animatic.",400);
  const {renderAnimatic}=require("../services/cinematic/freePreview");
  const {getDriveClient,findOrCreateFolder}=require("../services/googleDriveService");
  const file=await withTemporaryMediaDirectory(async outputDirectory=>{
   const shots=[];
   for(const s of episode.shots)shots.push({...s,bytes:await downloadCharacterReference({userId:req.user.userId,fileId:s.frame.fileId})});
   const rendered=await renderAnimatic({shots,outputDirectory,aspectRatio:episode.aspectRatio||episode.shots?.[0]?.aspectRatio||story.aspectRatio||"9:16"});
   const {drive}=await getDriveClient(req.user.userId);
   const root=await findOrCreateFolder({drive,name:"Laara",parentId:"root"});
   const cinematic=await findOrCreateFolder({drive,name:"Cinematic Stories",parentId:root.id});
   const project=await findOrCreateFolder({drive,name:projectFolderName(story),parentId:cinematic.id});
   const folder=await findOrCreateFolder({drive,name:"Episode-"+episodeNumber,parentId:project.id});
   const saved=await drive.files.create({requestBody:{name:"storyboard-preview.mp4",mimeType:"video/mp4",parents:[folder.id]},media:{mimeType:"video/mp4",body:require("node:fs").createReadStream(rendered.path)},fields:"id"});
   return {fileId:saved.data.id,duration:rendered.seconds,aspectRatio:rendered.aspectRatio,label:rendered.label,status:"ANIMATIC_ONLY"};
  });
  episode.animatic=file;
  const updated=await Story.findOneAndUpdate({...id,busy:true,revision:story.revision},{$set:{episodes:story.episodes,busy:false},$inc:{revision:1}},{new:true}).lean();
  if(!updated)return reject(res,"Story changed; reopen it.");
  res.json({success:true,story:updated});
 }finally{await Story.updateOne({...id,revision:story.revision,busy:true},{$set:{busy:false}});}
}));
router.post("/:id/free-reference-animatic",handler(async(req,res)=>{
 const id=query(req);
 const story=await Story.findOneAndUpdate({...id,busy:false,revision:req.body.revision,demoAnimatic:null},{$set:{busy:true}},{new:true}).lean();
 if(!story)return reject(res,"Story changed, busy, or reference demo already exists.");
 try{
   const {buildFreePreview,renderAnimatic}=require("../services/cinematic/freePreview");
   const {getDriveClient,findOrCreateFolder}=require("../services/googleDriveService");
   const selected=sceneRequest(story,req.body).project;
   const preview=buildFreePreview(selected);
   const refs=[];
   for(const c of selected.cast){
     const active=await Character.findOne({...owner(req),_id:c.characterId,status:"active","referenceImage.driveFileId":c.referenceFileId}).lean();
     if(!active)return reject(res,"A saved character reference is no longer available.",400);
     const bytes=await downloadCharacterReference({userId:req.user.userId,fileId:c.referenceFileId});
     // Safety moderation is required, but no paid image/text/video generation is used.
     await moderateImage(bytes,c.referenceMimeType);
     refs.push({bytes});
   }
   const file=await withTemporaryMediaDirectory(async outputDirectory=>{
     const shots=preview.shots.map((s,i)=>({...s,bytes:refs[i%refs.length].bytes}));
     const rendered=await renderAnimatic({shots,outputDirectory,aspectRatio:story.aspectRatio||"9:16"});
     const {drive}=await getDriveClient(req.user.userId);
     const root=await findOrCreateFolder({drive,name:"Laara",parentId:"root"});
     const cinematic=await findOrCreateFolder({drive,name:"Cinematic Stories",parentId:root.id});
     const folder=await findOrCreateFolder({drive,name:projectFolderName(story),parentId:cinematic.id});
     const saved=await drive.files.create({requestBody:{name:"free-reference-preview.mp4",mimeType:"video/mp4",parents:[folder.id]},media:{mimeType:"video/mp4",body:require("node:fs").createReadStream(rendered.path)},fields:"id"});
     return {fileId:saved.data.id,duration:rendered.seconds,aspectRatio:rendered.aspectRatio,label:"REFERENCE-ONLY TIMING PREVIEW",status:"DEMO_ONLY"};
   });
   const updated=await Story.findOneAndUpdate({...id,revision:story.revision,busy:true},{$set:{demoAnimatic:file,busy:false},$inc:{revision:1}},{new:true}).lean();
   if(!updated)return reject(res,"Story changed; reopen it.");
   res.json({success:true,story:updated});
 }finally{await Story.updateOne({...id,revision:story.revision,busy:true},{$set:{busy:false}});}
}));
router.post("/:id/episodes/:episode/render-estimate",handler(async(req,res)=>{
 const story=await Story.findOne(query(req)).lean();
 const episode=story?.episodes.find(e=>e.episode===Number(req.params.episode));
 if(!episode)return reject(res,"Approved storyboard not found.",404);
 const {estimateShots}=require("../services/cinematic/renderEstimate");
 res.json({success:true,estimate:estimateShots(episode,req.body.shots)});
}));
router.get("/:id/characters/:characterId/reference",handler(async(req,res)=>{
 const story=await Story.findOne(query(req)).lean();
 const c=story?.cast.find(x=>x.characterId===req.params.characterId);
 if(!c)return reject(res,"Character reference unavailable.",404);
 const bytes=await downloadCharacterReference({userId:req.user.userId,fileId:c.referenceFileId});
 res.set("Cache-Control","no-store").json({success:true,image:"data:"+c.referenceMimeType+";base64,"+bytes.toString("base64")});
}));
router.post("/:id/cast/add",handler(async(req,res)=>{
 const id=query(req),story=await Story.findOne(id).lean();
 const characterId=req.body.characterId;
 if(!story||story.busy||story.revision!==req.body.revision||story.draft)return reject(res,"Finish or discard the active draft before changing the cast.");
 if(!mongoose.isValidObjectId(characterId)||story.cast.length>=30||story.cast.some(c=>c.characterId===characterId))return reject(res,"Choose a new character; a project may contain up to thirty locked characters.",400);
 const c=await Character.findOne({...owner(req),_id:characterId,status:"active"}).lean();
 if(!c||c.scopeType&&(c.scopeType!=="project"||String(c.scopeId)!==String(story._id)))return reject(res,"Character not found in this project.",404);
 if(story.cast.some(x=>String(x.name).trim().toLowerCase()===String(c.name).trim().toLowerCase()))return reject(res,"Character names must be distinct in this studio.",400);
 const [locked]=lockedCast([c]);
 await moderateText(locked.name+" "+locked.description);
 const updated=await Story.findOneAndUpdate({...id,busy:false,revision:story.revision,draft:null},{$push:{cast:locked},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"Story changed; reopen it.");
 res.json({success:true,story:updated});
}));
router.post("/projects",handler(async(req,res)=>{
 const title=typeof req.body.title==="string"?req.body.title.trim():"";
 if(!title||title.length>100)return reject(res,"Enter a project name of 1–100 characters.",400);
 if(await Story.countDocuments(owner(req))>=10)return reject(res,"Pilot limited to ten projects.",400);
 const story=await Story.create({title,userId:req.user.userId,premise:"",days:1,secondsPerDay:30,aspectRatio:"9:16",visualStyle:"Cinematic realism",language:"Hindi",cast:[],setupComplete:false});
 res.status(201).json({success:true,story});
}));
// Store project membership separately from the account reference library. Existing
// completed projects preserve their locked cast (and any approved sheets).
router.post("/:id/cast/select",handler(async(req,res)=>{
 const id=query(req),story=await Story.findOne(id).lean();
 if(!story||story.busy||story.draft||story.revision!==req.body.revision)return reject(res,"Project changed or has an active draft.");
 const ids=req.body.characterIds;
 if(!Array.isArray(ids)||ids.length>30||ids.some(x=>typeof x!=="string"||!mongoose.isValidObjectId(x))||new Set(ids).size!==ids.length)return reject(res,"Select up to thirty distinct project characters.",400);
 const prior=new Map(story.cast.map(c=>[String(c.characterId),c]));
 if(story.setupComplete!==false&&[...prior.keys()].some(x=>!ids.includes(x)))return reject(res,"Existing locked characters must remain in this project.",400);
 const newIds=ids.filter(x=>!prior.has(x));
 const chars=await Character.find({...owner(req),_id:{$in:newIds},status:"active"}).lean();
 if(chars.length!==newIds.length||chars.some(c=>c.scopeType&&(c.scopeType!=="project"||String(c.scopeId)!==String(story._id))))return reject(res,"Selected characters unavailable in this project.",400);
 const additions=lockedCast(newIds.map(x=>chars.find(c=>String(c._id)===x)));
 const cast=ids.map(x=>prior.get(x)||additions.find(c=>c.characterId===x));
 if(new Set(cast.map(c=>c.name.trim().toLowerCase())).size!==cast.length)return reject(res,"Character names must be distinct in this project.",400);
 if(additions.length)await moderateText(additions.map(c=>c.name+" "+c.description).join("\n"));
 const updated=await Story.findOneAndUpdate({...id,revision:story.revision,busy:false,draft:null},{$set:{cast},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"Project changed; reopen it.");
 res.json({success:true,story:updated});
}));
// Change the plan for future episodes only. Existing shots retain their format and duration.
router.post("/:id/settings",handler(async(req,res)=>{
 const id=query(req),story=await Story.findOne(id).lean();
 if(!story||story.setupComplete===false||story.busy||story.draft||story.revision!==req.body.revision)return reject(res,"Finish the current draft or reopen the project before changing settings.");
 const {days,secondsPerDay,aspectRatio}=req.body;
 if(!Number.isInteger(days)||days<Math.max(1,story.episodes.length)||days>30||!Number.isInteger(secondsPerDay)||secondsPerDay<10||secondsPerDay>60||!["9:16","16:9","1:1"].includes(aspectRatio))return reject(res,"Select 1-30 episodes, 10-60 seconds per episode, and a supported ratio. Existing episodes must be preserved.",400);
 // Snapshot legacy episodes before changing the project-level defaults.
 const episodes=story.episodes.map(e=>({...e,aspectRatio:e.aspectRatio||e.shots?.[0]?.aspectRatio||story.aspectRatio||"9:16",durationSeconds:e.durationSeconds||e.shots?.reduce((sum,shot)=>sum+shot.seconds,0)||story.secondsPerDay,visualStyle:e.visualStyle||story.visualStyle,language:e.language||story.language}));
 const updated=await Story.findOneAndUpdate({...id,busy:false,draft:null,revision:story.revision},{$set:{days,secondsPerDay,aspectRatio,episodes},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"Project changed; reopen it.");
 res.json({success:true,story:updated});
}));
router.post("/:id/setup",handler(async(req,res)=>{
 const id=query(req),story=await Story.findOne({...id,setupComplete:false}).lean();
 if(!story)return reject(res,"Project setup is already saved or unavailable.");
 const body=normalizeStory({...req.body,title:story.title});
 const chars=await Character.find({...owner(req),_id:{$in:body.characterIds},status:"active"}).lean();
 if(chars.length!==body.characterIds.length||chars.some(c=>c.scopeType&&(c.scopeType!=="project"||String(c.scopeId)!==String(story._id))))return reject(res,"Selected characters unavailable in this project.",400);
 const ordered=body.characterIds.map(id=>chars.find(c=>String(c._id)===id));
 await moderateText([body.title,body.premise,body.visualStyle,body.language,...ordered.map(c=>c.name+" "+(c.description||""))].join("\n"));
 const cast=lockedCast(ordered).map(c=>{const prior=story.cast.find(x=>x.characterId===c.characterId&&x.referenceFileId===c.referenceFileId);return prior?.sheet?.approved?{...c,sheet:prior.sheet}:c;});
 const updated=await Story.findOneAndUpdate({...id,setupComplete:false,revision:story.revision,busy:false},{$set:{premise:body.premise,days:body.days,secondsPerDay:body.secondsPerDay,aspectRatio:body.aspectRatio,visualStyle:body.visualStyle,language:body.language,cast,setupComplete:true},$inc:{revision:1}},{new:true}).lean();
 if(!updated)return reject(res,"Project setup changed; reopen it.");
 res.json({success:true,story:updated});
}));
module.exports=router;
