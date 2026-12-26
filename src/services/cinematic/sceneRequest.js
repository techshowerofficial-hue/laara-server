function problem(message){const e=Error(message);e.status=400;throw e;}
function sceneRequest(project,body={}){
 const all=project.cast.map(c=>c.characterId);
 const chosen=body.characterIds;
 if(!Array.isArray(chosen)||chosen.length<1||chosen.length>4||new Set(chosen).size!==chosen.length||chosen.some(id=>!all.includes(id)))problem("Choose one or more characters from this cinematic project's saved cast.");
 const scenePrompt=body.scenePrompt===undefined?"":body.scenePrompt;
 if(typeof scenePrompt!=="string"||scenePrompt.length>4000)problem("Scene prompt must be up to 4000 characters.");
 const cast=chosen.map(id=>project.cast.find(c=>c.characterId===id));
 const names=cast.map(c=>String(c.name).trim().toLowerCase());
 if(new Set(names).size!==names.length)problem("Selected characters must have distinct names; rename ambiguous character references.");
 return {project:{...project,cast,scenePrompt:scenePrompt.trim()},scenePrompt:scenePrompt.trim(),selectedCharacterIds:chosen,includeVisualReferences:body.includeVisualReferences===true};
}
async function visualDirectorInput({cast,userId,download,moderateImage}){
 const references=[];
 for(const c of cast){
   const approved=c.sheet?.approved&&c.sheet.fileId;
   const fileId=approved?c.sheet.fileId:c.referenceFileId;
   const mimeType=approved?"image/png":c.referenceMimeType;
   const bytes=await download({userId,fileId});
   if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>10*1024*1024||!["image/png","image/jpeg","image/webp"].includes(mimeType))problem("A selected visual reference is unavailable or too large.");
   await moderateImage(bytes,mimeType);
   references.push({name:c.name,characterId:c.characterId,mimeType,bytes});
 }
 return references;
}
module.exports={sceneRequest,visualDirectorInput};
