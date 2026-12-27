// Director Intelligence: timed beats and physical continuity before provider prompts.
const {DIRECTOR_RULES}=require("./cinematicRulebook");
function fail(message){const e=Error(message);e.status=400;throw e;}
function field(value,max,label){if(typeof value!=="string"||!value.trim()||value.trim().length>max)fail(label+" must be 1-"+max+" characters");return value.trim();}
function validateDirection(value,seconds,shotNumber){
 const label="Shot "+shotNumber+" ";
 if(!value||typeof value!=="object")fail(label+"director detail is missing.");
 if(!Array.isArray(value.beats)||value.beats.length<2||value.beats.length>3)fail(label+"needs 2-3 timed action beats.");
 let end=0;
 const beats=value.beats.map((b,i)=>{
   if(!b||!Number.isInteger(b.seconds)||b.seconds<1||end+b.seconds>seconds)fail(label+"action beat timing is invalid.");
   const start=end;end+=b.seconds;
   return {start,end,seconds:b.seconds,action:field(b.action,120,label+"beat "+(i+1))};
 });
 if(end!==seconds)fail(label+"action beats must exactly fill the shot.");
 return {
   framing:field(value.framing,110,label+"framing/lens"),cameraPath:field(value.cameraPath,130,label+"camera path"),
   performance:field(value.performance,130,label+"performance"),spatial:field(value.spatial,130,label+"scene geography"),
   physics:field(value.physics,130,label+"physical contact/VFX"),startState:field(value.startState,130,label+"start state"),
   endState:field(value.endState,130,label+"end state"),transition:field(value.transition,100,label+"transition"),beats
 };
}
const directorRequirements=[DIRECTOR_RULES,
 "Act as a film director, cinematographer, action choreographer, actor director and continuity supervisor. Never merely decorate a vague prompt with cinematic adjectives.",
 "For each shot choose motivated framing, focal length (24mm for scale, 50mm for action, 85mm for emotion), angle, camera path and focus. Avoid random camera movement or orbit in every scene.",
 "Break physical action into 2-3 timed beats with integer second durations summing to the shot duration. For a fictional jump show preparation, flight and contact/reaction if time permits; for conversation prioritize expression, glance, gesture and response. Keep one main action per shot.",
 "Describe blocking, screen direction, perspective, relative scale, coherent shadows, material textures, weight, grounded contact, gravity, clothes/hair response, debris only if appropriate, and subtle purposeful VFX. Avoid plastic skin, jitter, morphs, duplicated limbs and impossible camera paths.",
 "Start state matches previous shot end state unless explicitly cutting elsewhere. Preserve position, outfit, props, time of day, direction of travel and emotional state when continuous. Respect previous episode ending. End with an editable next cut.",
 "Use concise concrete visual directions; dialogue only if spoken within timing. Use original ambience or sound effects, no copied music. Design new shots, not exact replicas of existing videos. Never invent reference IDs or change locked identities."
].join("\n");
const directionShape={
 framing:"framing, lens, angle, focus, max 110 chars",cameraPath:"start/end orientation and motivated movement, max 130 chars",
 performance:"emotion, eyes, expression, gesture, posture, max 130 chars",spatial:"screen direction, scene geography and scale, max 130 chars",
 physics:"weight, contact, materials, shadows and effects, max 130 chars",
 startState:"body, outfit, position, props, lighting at frame one, max 130 chars",endState:"last frame state to match next shot, max 130 chars",
 transition:"cut, match cut, hold or dissolve with reason, max 100 chars",beats:[{seconds:"integer at least 1; 2-3 beats sum exactly to shot seconds",action:"specific movement or reaction, max 120 chars"}]
};
function compileKeyframeDirection(shot){
 const d=shot.direction;
 if(!d)return "";
 return ["FIRST FRAME ONLY. Render the exact starting pose; never combine later movement beats in a still.","Start: "+d.startState,"Framing/lens: "+d.framing,"Geography: "+d.spatial,"Performance: "+d.performance,"Surface and shadow realism: "+d.physics].join("\n");
}
function compileMotionDirection(shot){
 const d=shot.direction;
 if(!d)return [shot.visual,"Camera: "+shot.camera,"Movement: "+shot.motion,"Lighting: "+shot.lighting].join("\n");
 return [
 "Scene: "+shot.visual,
 "Framing: "+d.framing+"; camera "+d.cameraPath,
 "Start: "+d.startState+"; match the approved first frame.",
 "Action timing: "+d.beats.map(b=>b.start+"-"+b.end+"s "+b.action).join("; "),
 "Performance: "+d.performance,
 "Geography: "+d.spatial,
 "Lighting: "+shot.lighting+"; motion "+shot.motion,
 "Physics/VFX: "+d.physics,
 "End: "+d.endState,
 "Cut: "+d.transition,
 ...(shot.dialogue?["Dialogue: "+shot.dialogue]:[]),
 ...(shot.sound?["Ambience/SFX: "+shot.sound]:[])
 ].join("\n");
}
function motionProviderPrompt(shot,maxLength=2000){
 const guard="Preserve approved fictional character design, costume, face and proportions. Natural physics; no morphs, duplicate limbs, identity swaps, camera jumps, or recognizable music.";
 const prompt=compileMotionDirection(shot)+"\n"+guard;
 if(prompt.length>maxLength)fail("Director motion prompt exceeds provider limit; simplify before rendering.");
 return prompt;
}
function objectSchema(properties){return {type:"object",properties,required:Object.keys(properties),additionalProperties:false};}
function storyboardFormat(camera,motion,characterIds,{adaptive=false}={}){
 const string={type:"string"},integer={type:"integer"};
 const directions=objectSchema({framing:string,cameraPath:string,performance:string,spatial:string,physics:string,startState:string,endState:string,transition:string,beats:{type:"array",items:objectSchema({seconds:integer,action:string})}});
 const shot=objectSchema({seconds:integer,camera:{type:"string",enum:camera},motion:{type:"string",enum:motion},characterIds:{type:"array",items:{type:"string",...(characterIds.length?{enum:characterIds}:{})}},visual:string,lighting:string,dialogue:string,sound:string,direction:directions});
 return {type:"json_schema",name:"laara_cinematic_storyboard",strict:true,schema:objectSchema({title:string,summary:string,ending:string,...(adaptive?{pacing:objectSchema({recommendedSeconds:integer,storyBeats:integer,reason:string,continuation:string})}:{}),shots:{type:"array",items:shot}})};
}
module.exports={validateDirection,directorRequirements,directionShape,compileKeyframeDirection,compileMotionDirection,motionProviderPrompt,storyboardFormat};
