// Deterministic editorial preflight, not a prediction of the generated video's quality.
// Keep subjective warnings advisory; structural timing and cast validation are enforced separately.
const clean=value=>String(value||"").trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N} ]/gu," ").replace(/\s+/g," ");
const words=value=>clean(value).split(" ").filter(Boolean);
const generic=new Set(["cinematic","beautiful","epic","amazing","realistic","dramatic","stunning","high quality","best quality","action","hero","nice","good","very cinematic"]);
const topicTokens=(value)=>words(value).filter(x=>x.length>2&&!["the","and","with","from","into","over","for","then","same","shot","camera","scene","character","frame","her","his","their","this"].includes(x));
const repeated=(x,y)=>{const a=clean(x),b=clean(y);return !!a&&a===b;};
const overlap=(x,y)=>{const a=new Set(topicTokens(x)),b=new Set(topicTokens(y));if(!a.size||!b.size)return 0;return [...a].filter(t=>b.has(t)).length/Math.min(a.size,b.size);};
const directorQualityGuidance=[
"EDITORIAL QUALITY PASS (before output): identify the scene's specific intention, turning point, and payoff. For sparse or weak prompts, add coherent setting, blocking, emotion and motivated visual detail consistent with the user's story; never replace the premise, invent unrequested historical facts, or pad runtime.",
"Use an establishing frame only when geography needs it; then prioritize action, reaction, close-up or wide framing according to narrative purpose. Prefer distinct meaningful shot progression over repetitive camera gimmicks.",
"Each shot needs readable start pose, primary action, intentional end state and next cut. In continuous movement, carry costume, body position, screen direction, prop placement, and lighting across the cut. In an intentional time/location change, make the transition clear.",
"Spoken dialogue must be realistically performable in the shot (roughly two to three words per second; allow extra time for emotional pauses). If it cannot fit, use a short line, silent reaction, or a separate shot. Never rush a speech to meet the duration.",
"Slow motion needs a specific emotional or physical moment, not blanket slowdown. For action use anticipation, payoff and aftermath. Renderable physical directions and believable timing are more valuable than generic hype. Avoid repeating the same visual shot description."
].join("\n");
function auditDirectorPlan(draft,project={}){
 const warnings=[];const shots=Array.isArray(draft?.shots)?draft.shots:[];
 const add=(code,message,shot=null)=>warnings.push({code,message,...(shot===null?{}:{shot})});
 const total=shots.reduce((sum,s)=>sum+(Number(s.seconds)||0),0);
 const expected=draft?.durationSeconds||project.secondsPerDay||total;
 const pacing=draft?.pacing;
 const secondsMatch=total===expected&&total>0;
 const language=String(draft?.language||project.language||"").toLowerCase();
 const wordRate=language.includes("hindi")?2.4:2.7;
 let timedBeats=0,dialogueWords=0;
 const seen=new Map();
 for(let i=0;i<shots.length;i++){
  const s=shots[i],number=s.shot||i+1,d=s.direction||{},spoken=words(s.dialogue).length;
  dialogueWords+=spoken;timedBeats+=(d.beats||[]).length;
  const budget=Math.max(1,Math.floor(Number(s.seconds)*wordRate));
  if(spoken>budget)add("DIALOGUE_TIMING","Dialogue has "+spoken+" words for "+s.seconds+"s. Shorten the line or give the performance more time.",number);
  const visual=clean(s.visual);
  if(visual.length<18||generic.has(visual)||topicTokens(s.visual).length<3)add("GENERIC_VISUAL","Replace generic visual wording with specific subject, action and environment.",number);
  if(!d.startState||!d.endState||!d.cameraPath||!(d.beats||[]).length)add("DIRECTION_DETAIL","Check starting pose, timed action, camera movement and ending pose.",number);
  const signature=visual+"|"+clean(s.camera)+"|"+clean(s.motion);
  if(seen.has(signature))add("REPEATED_SHOT","Nearly identical visual and camera direction already appeared in shot "+seen.get(signature)+". Keep only if the repetition has a story purpose.",number);
  else seen.set(signature,number);
  if(s.motion==="slow-motion"&&/(?:^| )(?:slow motion|cinematic|dramatic)(?: |$)/i.test(clean(s.visual))&&topicTokens(d.performance+" "+(d.beats||[]).map(b=>b.action).join(" ")).length<5)add("SLOW_MOTION_PURPOSE","Tie the slow motion to a specific readable action or expression.",number);
  if(i>0){
   const prev=shots[i-1],end=prev.direction?.endState,start=d.startState,transition=clean(prev.direction?.transition);
   if(/match cut|continuous|continue|same shot|seamless/.test(transition)&&end&&start&&!repeated(end,start)&&overlap(end,start)<.2)add("CONTINUITY_REVIEW","Review the matched cut: the previous end state and new start state may not connect.",number);
  }
 }
 if(!secondsMatch)add("RUNTIME","Shot timing does not fill the selected episode duration.");
 if(pacing?.storyBeats>timedBeats)add("STORY_COVERAGE","Check whether the identified narrative beats are all represented or intentionally deferred.");
 if(shots.length>3&&new Set(shots.map(s=>s.camera)).size===1)add("FRAMING_VARIETY","Every shot uses the same framing. Make sure this is intentional rather than repetitive.");
 return {status:warnings.length?"REVIEW_REQUIRED":"READY_FOR_REVIEW",scope:"Storyboard structure only; real rendered visual quality still requires review.",checks:{runtimeSeconds:total,expectedSeconds:expected,secondsMatch,shots:shots.length,timedBeats,dialogueWords},warnings};
}
module.exports={auditDirectorPlan,directorQualityGuidance};
