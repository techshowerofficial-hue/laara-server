// Provider adapter only. Must not be used until an explicit cost-approved render workflow
// can persist task IDs, review generated video and privately store the accepted result.
const {motionProviderPrompt}=require("./directorIntelligence");
const {getFormat}=require("./outputFormat");
const BASE="https://api.dev.runwayml.com/v1";
const MODEL="wan3";
const VERSION="2024-11-06";
function requestBody({frameBytes,shot}){
 if(!Buffer.isBuffer(frameBytes)||frameBytes.length<1||frameBytes.length>5*1024*1024)throw Error("Approved keyframe required (maximum 5 MB)");
 if(!Number.isInteger(shot?.seconds)||shot.seconds<2||shot.seconds>10)throw Error("Shot must be 2–10 seconds");
 const prompt=motionProviderPrompt(shot);
 if(prompt.length>2000)throw Error("Shot prompt too long");
 return {model:MODEL,promptImage:"data:image/png;base64,"+frameBytes.toString("base64"),promptText:prompt,ratio:getFormat(shot.aspectRatio||"9:16").providerRatio,duration:shot.seconds};
}
function createRunwayAdapter({apiKey,fetchImpl=globalThis.fetch}={}){
 const key=apiKey||process.env.RUNWAYML_API_SECRET;
 if(!key)throw Error("RUNWAYML_API_SECRET is not configured");
 const headers={Authorization:"Bearer "+key,"X-Runway-Version":VERSION,"Content-Type":"application/json"};
 async function call(endpoint,opts){
   const res=await fetchImpl(BASE+endpoint,{...opts,headers,signal:AbortSignal.timeout(30000)});
   if(!res.ok){const err=Error("Video provider returned HTTP "+res.status);err.status=res.status;throw err;}
   return res.json();
 }
 return {
   // Submit exactly once; never silently retry an ambiguous paid request.
   async start(input){const task=await call("/image_to_video",{method:"POST",body:JSON.stringify(requestBody(input))});if(typeof task.id!=="string"||!task.id.match(/^[a-zA-Z0-9-]{1,100}$/))throw Error("Provider task ID unavailable");return {taskId:task.id};},
   async status(taskId){if(typeof taskId!=="string"||!taskId.match(/^[a-zA-Z0-9-]{1,100}$/))throw Error("Invalid provider task ID");const t=await call("/tasks/"+taskId,{method:"GET"});if(t.status==="SUCCEEDED"){const url=t.output?.[0];if(typeof url!=="string"||!url.startsWith("https://"))throw Error("Provider result unavailable");return {status:"SUCCEEDED",outputUrl:url};}if(["FAILED","CANCELED","PENDING","RUNNING","THROTTLED"].includes(t.status))return{status:t.status};throw Error("Unknown provider task status");}
 };
}
module.exports={requestBody,createRunwayAdapter};
