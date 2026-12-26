const {test}=require("node:test");
const assert=require("node:assert/strict");
const {normalizeStory,lockedCast,nextPrompt,validatePlan,visualIdentityPrompt,scoreIdentity}=require("../src/services/cinematic/storyDirector");
const id="aaaaaaaaaaaaaaaaaaaaaaaa",other="bbbbbbbbbbbbbbbbbbbbbbbb";
const body={title:"King of Bharat",premise:"A king protects a village",days:5,secondsPerDay:20,characterIds:[id],language:"Hindi"};
const cast=lockedCast([{_id:id,name:"King",description:"Golden costume",status:"active",referenceImage:{driveFileId:"private",mimeType:"image/png"}}]);
const project={...normalizeStory(body),cast,episodes:[]};
const shot={seconds:10,camera:"orbit",motion:"slow-motion",characterIds:[id],visual:"A hero enters the palace",lighting:"Golden hour",dialogue:"Namaste",sound:"Gentle wind"};
const draft={title:"Arrival",summary:"The king arrives.",ending:"The king sees a village.",shots:[shot,{...shot,camera:"close-up"}]};
test("validates days, runtime, cast and exact duration",()=>{const plan=validatePlan(draft,project);assert.equal(plan.episode,1);assert.equal(plan.shots.reduce((n,s)=>n+s.seconds,0),20);assert.throws(()=>normalizeStory({...body,days:0}));assert.throws(()=>normalizeStory({...body,characterIds:[id,id]}));assert.throws(()=>validatePlan({...draft,shots:[shot]},project));});
test("rejects unknown cast and unrecognized camera",()=>{assert.throws(()=>validatePlan({...draft,shots:[{...shot,characterIds:[other]},shot]},project));assert.throws(()=>validatePlan({...draft,shots:[{...shot,camera:"unknown"},shot]},project));});
test("next episode preserves ending and prior summaries but excludes private file IDs",()=>{const plan=validatePlan(draft,project);const p=nextPrompt({...project,episodes:[plan]});const data=JSON.parse(p.userPrompt);assert.equal(data.episode,2);assert.equal(data.priorSummaries[0].ending,plan.ending);assert.ok(!p.userPrompt.includes("private"));assert.throws(()=>nextPrompt({...project,days:1,episodes:[plan]}));});
test("locked identity remains stable and approved sheets only are eligible",()=>{let a=visualIdentityPrompt(shot,cast);assert.equal(a.references[0].referenceFileId,"private");assert.equal(a.references[0].sheetFileId,null);a=visualIdentityPrompt(shot,[{...cast[0],sheet:{approved:true,fileId:"sheet"}}]);assert.equal(a.references[0].sheetFileId,"sheet");assert.throws(()=>visualIdentityPrompt({...shot,characterIds:[other]},cast));});
test("identity review fails closed for drift, missing or malformed assessment",()=>{assert.equal(scoreIdentity(null,[id]).accepted,false);assert.equal(scoreIdentity({characters:[{characterId:id,identityMatch:.95,appearanceDrift:true}]},[id]).accepted,false);assert.equal(scoreIdentity({characters:[{characterId:id,identityMatch:.95,appearanceDrift:false}]},[id]).accepted,true);assert.equal(scoreIdentity({characters:[{characterId:other,identityMatch:1,appearanceDrift:false}]},[id]).accepted,false);});

test("approved six-angle character sheet locks with the reference and is reused",()=>{
 const {lockedCast}=require("../src/services/cinematic/storyDirector");
 const c={_id:"111111111111111111111111",name:"Hero",description:"Original design",status:"active",referenceImage:{driveFileId:"original",mimeType:"image/png"},sheet:{fileId:"six-views",referenceFileId:"original",approved:true}};
 assert.equal(lockedCast([c])[0].sheet.fileId,"six-views");
 assert.equal(lockedCast([{...c,sheet:{...c.sheet,approved:false}}])[0].sheet,null);
 assert.equal(lockedCast([{...c,referenceImage:{driveFileId:"replacement"}}])[0].sheet,null);
});

test("adaptive director schema requires a justified recommendation and never accepts inconsistent timing",()=>{
 const {nextPrompt,validateAdaptivePlan}=require("../src/services/cinematic/storyDirector");
 const project={...{days:2,secondsPerDay:30,aspectRatio:"16:9",premise:"The hero approaches the fort and pauses",episodes:[],cast:[{characterId:"x",name:"Hero"}]},scenePrompt:"Hero approaches the fort slowly"};
 const prompt=nextPrompt(project,{adaptive:true});assert.ok(prompt.textFormat.schema.properties.pacing);assert.match(prompt.systemPrompt,/not a fixed limit/);
 const shot={seconds:10,camera:"wide",motion:"slow-motion",characterIds:["x"],visual:"Hero approaches",lighting:"Dawn",dialogue:"",sound:"Wind",direction:{framing:"Wide 24mm",cameraPath:"Slow approach",performance:"Cautious gaze",spatial:"Hero center",physics:"Grounded steps",startState:"Hero on path",endState:"Hero stops",transition:"Cut on glance",beats:[{seconds:5,action:"Approach the fort"},{seconds:5,action:"Look toward the gate"}]}};
 const response={title:"Arrival",summary:"Arrived",ending:"At the gate",pacing:{recommendedSeconds:20,storyBeats:2,reason:"Two deliberate visual beats suffice.",continuation:""},shots:[shot,shot]};
 let d=validateAdaptivePlan(response,project);assert.equal(d.durationSeconds,20);assert.equal(d.pacing.selected,"recommended");assert.equal(d.pacing.wordCount,5);
 assert.throws(()=>validateAdaptivePlan({...response,pacing:{...response.pacing,recommendedSeconds:40}},project));assert.throws(()=>validateAdaptivePlan({...response,pacing:{...response.pacing,recommendedSeconds:61}},project));
});
