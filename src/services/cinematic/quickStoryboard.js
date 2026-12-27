const crypto=require("node:crypto");
const {nextPrompt,validatePlan}=require("./storyDirector");
const {getFormat}=require("./outputFormat");
const {auditDirectorPlan}=require("./directorQuality");
function fail(m){const e=Error(m);e.status=400;throw e;}
function quickInput(body={}){
 const {prompt,seconds,aspectRatio,visualStyle="Cinematic realism",language="Hindi",imageDataUri}=body;
 if(typeof prompt!=="string"||!prompt.trim()||prompt.length>4000)fail("Enter a prompt up to 4000 characters.");
 if(!Number.isInteger(seconds)||seconds<2||seconds>60)fail("Choose 2–60 seconds.");
 const format=getFormat(aspectRatio);if(!["Cinematic realism","Simple realistic video","2D animation","3D animation","Anime"].includes(visualStyle)||!["Hindi","English"].includes(language))fail("Choose a supported style and language.");
 if(typeof imageDataUri!=="string"||imageDataUri.length>8*1024*1024+100)fail("Choose one PNG, JPEG or WebP image up to 6 MB.");
 const m=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(imageDataUri);if(!m||m[2].length%4)fail("Invalid image format.");
 const bytes=Buffer.from(m[2],"base64"),mimeType=m[1];
 const png=bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpeg=bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255,webp=bytes.length>=12&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
 if(bytes.length>6*1024*1024||!(mimeType==="image/png"?png:mimeType==="image/jpeg"?jpeg:webp))fail("Invalid or oversized image.");
 const characterId=crypto.randomBytes(12).toString("hex"),name="Reference subject";
 const cast=[{characterId,name,description:"The actual subject or environment visible in the uploaded reference. Preserve appearance; do not invent a person if the reference contains no person.",identityVersion:1}];
 const project={title:"Quick image to video",premise:prompt,days:1,secondsPerDay:seconds,aspectRatio:format.ratio,visualStyle,language,cast,episodes:[]};
 return {project,reference:{characterId,name,mimeType,bytes}};
}
async function quickStoryboard(body,{generateText,moderateText,moderateImage}){
 const {project,reference}=quickInput(body),prompts=nextPrompt(project);
 await moderateText(prompts.userPrompt);await moderateImage(reference.bytes,reference.mimeType);
 const result=await generateText({...prompts,referenceImages:[reference],maxOutputTokens:Math.min(10000,Math.max(3200,project.secondsPerDay*170)),storeResponse:false});
 const storyboard=validatePlan(result.text,project,{requireDirection:true});
 Object.assign(storyboard,{durationSeconds:project.secondsPerDay,aspectRatio:project.aspectRatio,language:project.language,visualStyle:project.visualStyle,scenePrompt:project.premise,visualReferencesUsed:true,quality:auditDirectorPlan({...storyboard,durationSeconds:project.secondsPerDay},project)});
 await moderateText(JSON.stringify(storyboard));return storyboard;
}
module.exports={quickInput,quickStoryboard};
