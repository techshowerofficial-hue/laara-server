const {test}=require("node:test"),assert=require("node:assert/strict");
const {nextPrompt,validatePlan}=require("../src/services/cinematic/storyDirector");
const {auditDirectorPlan}=require("../src/services/cinematic/directorQuality");
const {CAMERA_GRAMMAR,RULEBOOK_VERSION}=require("../src/services/cinematic/cinematicRulebook");
const {requestBody}=require("../src/services/cinematic/runwayAdapter");
const id="aaaaaaaaaaaaaaaaaaaaaaaa";
const project={title:"Mountain crossing",premise:"A traveler leaps across a stream and notices a companion",days:2,secondsPerDay:10,aspectRatio:"16:9",visualStyle:"Cinematic realism",language:"English",cast:[{characterId:id,name:"Asha",description:"Blue wool cloak and brown boots",identityVersion:1}],episodes:[]};
const a={seconds:5,camera:"tracking",motion:"slow-motion",characterIds:[id],visual:"Asha gathers balance at the wet bank, leaps over the stream, then lands on the far stone.",lighting:"Warm late afternoon light from left, reflected blue water",dialogue:"",sound:"Water splash and boots on stone",direction:{framing:"Wide 35mm low-angle full body, clear landing area",cameraPath:"Lateral track left to right beside Asha, settle on landing",performance:"Focused eyes, braced shoulders, relieved exhale after contact",spatial:"Asha moves left to right, wet bank behind, far stone ahead",physics:"Boots push off ground; cloak trails; knees bend on stone contact",startState:"Asha crouches at wet bank, blue cloak, boots planted",endState:"Asha stands on far stone, blue cloak settling, looks right",transition:"Eyeline cut to her relieved expression",beats:[{seconds:2,action:"Shift weight and bend knees before takeoff"},{seconds:2,action:"Leap across stream, cloak trailing behind"},{seconds:1,action:"Land with knees absorbing impact"}]}};
const b={...a,camera:"close-up",motion:"normal",visual:"Asha looks right and smiles with relief; sunlight warms her cheek as she catches her breath.",lighting:"Same warm sunlight from the left",sound:"Quiet stream and breath",direction:{...a.direction,framing:"Close-up 85mm eye-level, eyes in focus",cameraPath:"Locked-off camera at eye level, hold on expression",performance:"Breath slows; eyes soften into a small relieved smile",spatial:"Asha on far stone faces right, stream behind",physics:"Cloak settles; natural skin texture and consistent shadow",startState:a.direction.endState,endState:"Asha smiles and lowers shoulders, facing right",transition:"Hold to end the scene",beats:[{seconds:2,action:"Look right and breathe out"},{seconds:3,action:"Smile slowly as shoulders relax"}]}};
const draft={title:"Crossing",summary:"Asha leaps across the stream and lands safely.",ending:"Asha smiles on the far bank.",shots:[a,b]};
test("rulebook reaches initial and retimed director requests; camera vocab is rich",()=>{
 assert.ok(CAMERA_GRAMMAR.angles.length>=10);
 for(const opts of [{adaptive:true},{condensedFrom:draft}]){
  const p=nextPrompt(project,opts);
  for(const word of ["LAARA DIRECTOR RULEBOOK","overhead","rack focus","micro-expression","screen direction","FINAL SELF REVIEW"])assert.ok(p.systemPrompt.includes(word),word);
 }
});
test("original action/reaction benchmark traverses strict director, audit and provider request without network",()=>{
 const plan=validatePlan(draft,project,{requireDirection:true});
 const audit=auditDirectorPlan(plan,project);
 assert.equal(audit.rulebookVersion,RULEBOOK_VERSION);
 assert.equal(audit.status,"READY_FOR_REVIEW");
 assert.equal(audit.checks.runtimeSeconds,10);
 const body=requestBody({frameBytes:Buffer.from("mock keyframe"),shot:plan.shots[0]});
 assert.match(body.promptText,/Lateral track/);assert.match(body.promptText,/0-2s Shift weight/);
 assert.match(body.promptText,/knees bend/);assert.equal(body.duration,5);
 assert.doesNotMatch(plan.shots[0].firstFramePrompt,/Leap across stream, cloak trailing/);
});
test("generic framing, light, physics and camera conflicts are flagged",()=>{
 const raw={...draft,shots:[{...a,lighting:"Cinematic",direction:{...a.direction,framing:"Amazing",cameraPath:"Static camera and full orbit",spatial:"Nice",physics:"Realistic",performance:"Good",transition:"Good"}},b]};
 const plan=validatePlan(raw,project,{requireDirection:true});
 const audit=auditDirectorPlan(plan,project);
 for(const code of ["CAMERA_FRAMING","CAMERA_CONFLICT","BLOCKING","PHYSICAL_REALISM","LIGHTING","ACTING","EDIT_DECISION"])assert.ok(audit.warnings.some(w=>w.code===code),code);
 assert.equal(audit.status,"REVIEW_REQUIRED");
});
test("short full orbit and beat mismatch are flagged without claiming rendered quality",()=>{
 const plan={...draft,shots:[{...a,seconds:3,direction:{...a.direction,cameraPath:"Fast full orbit around Asha"}}],durationSeconds:3};
 const audit=auditDirectorPlan(plan,project);
 assert.ok(audit.warnings.some(w=>w.code==="ORBIT_TIMING"));
 assert.ok(audit.warnings.some(w=>w.code==="BEAT_TIMING"));
 assert.match(audit.scope,/real rendered visual quality/);
});

test("scene-aware playbook reaches every director prompt, including condensed alternate",()=>{
 const {SCENE_PLAYBOOK,SCENE_GUIDANCE}=require("../src/services/cinematic/scenePlaybook");
 assert.equal(SCENE_PLAYBOOK.length,7);
 for(const p of SCENE_PLAYBOOK)for(const key of ["type","beats","camera","acting","vfx","avoid"])assert.ok(p[key].length>10);
 const intro={...project,premise:"Introduce Asha simply; she arrives at the old mountain shrine."};
 for(const opts of [{adaptive:true},{condensedFrom:draft}]){
   const p=nextPrompt(intro,opts);
   for(const pattern of SCENE_PLAYBOOK)assert.ok(p.systemPrompt.includes(pattern.type),pattern.type);
   assert.ok(p.systemPrompt.includes("beneath a raised hand"));
   assert.ok(p.systemPrompt.includes("clear physical space exists"));
   assert.ok(p.systemPrompt.includes("whose experience the audience follows"));
   assert.equal(JSON.parse(p.userPrompt).story,intro.premise);
 }
 assert.match(SCENE_GUIDANCE,/not from keywords or fixed templates/);
});
