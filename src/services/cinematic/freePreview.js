const fs=require("node:fs/promises");
const path=require("node:path");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const ffmpeg=require("ffmpeg-static");
const run=promisify(execFile);
const FPS=24;
const {getFormat}=require("./outputFormat");
const {validatePlan}=require("./storyDirector");
function buildFreePreview(project){
 const episode=project.episodes.length+1;
 if(episode>project.days)throw Object.assign(Error("All episodes are already planned."),{status:400});
 const seconds=project.secondsPerDay;
 const count=Math.ceil(seconds/10);
 const base=Math.floor(seconds/count),remainder=seconds%count;
 const cast=project.cast.map(c=>c.characterId);
 const prev=project.episodes.at(-1);
 const templates=[
   {camera:"wide",motion:"normal",visual:"Establish the scene and location. Introduce the saved cast in a wide composition.",lighting:"Soft atmospheric lighting"},
   {camera:"low-angle",motion:"slow-motion",visual:"Frame the hero from a low angle. The action and exact staging need an AI storyboard or manual revision.",lighting:"Dramatic rim light"},
   {camera:"close-up",motion:"normal",visual:"Focus on the emotion and character expression, retaining the approved design.",lighting:"Soft directional key light"},
   {camera:"tracking",motion:"normal",visual:"Follow the characters and build toward the next story beat.",lighting:"Consistent scene lighting"},
   {camera:"orbit",motion:"slow-motion",visual:"Plan a dramatic orbit around the character; a true orbit requires the future video model.",lighting:"Cinematic contrast"},
   {camera:"medium",motion:"normal",visual:"Conclude the episode with a visual hook for the next story beat.",lighting:"Consistent scene lighting"},
 ];
 const plan=validatePlan({title:"Free timing preview "+episode,summary:"Template-only rehearsal for "+project.title+". This is not AI-generated plot dialogue or a finished episode.",ending:prev? ("Previous approved ending: "+prev.ending).slice(0,1000):"No story events committed by this preview.",shots:Array.from({length:count},(_,i)=>({...templates[i%templates.length],seconds:base+(i<remainder?1:0),characterIds:cast,dialogue:"",sound:"No audio in the free preview."}))},project);
 return {...plan,kind:"FREE_TIMING_PREVIEW",status:"DEMO_ONLY",label:"Template preview; no AI calls and no story memory changes"};
}
function validateFrames(shots){
 if(!Array.isArray(shots)||shots.length<1||shots.length>30)throw Error("One or more preview shots required");
 const seconds=shots.reduce((sum,s)=>{if(!Number.isInteger(s.seconds)||s.seconds<2||s.seconds>10)throw Error("Invalid preview shot duration");if(!Buffer.isBuffer(s.bytes)||!s.bytes.length||s.bytes.length>10*1024*1024)throw Error("Invalid preview image");return sum+s.seconds;},0);
 if(seconds<10||seconds>60)throw Error("Preview must be 10–60 seconds");
 return seconds;
}
function filterFor(shot,index,format){
 const {width,height}=format,sw=width*2,sh=height*2;
 const n=shot.seconds*FPS;
 const zoom=shot.motion==="still"?"1.0":shot.motion==="slow-motion"?"min(1.0+0.0006*on,1.15)":"min(1.0+0.0012*on,1.20)";
 const x=shot.camera==="tracking"?"(iw-iw/zoom)*on/"+Math.max(1,n-1):"iw/2-iw/zoom/2";
 const font=process.platform==="win32"?"fontfile='C\\:/Windows/Fonts/arial.ttf':":"";
 // Fixed ASCII text to avoid injecting user content into FFmpeg's filter expression.
 const title="STORYBOARD PREVIEW - NO AI VIDEO";
 return "scale="+sw+":"+sh+":force_original_aspect_ratio=decrease,pad="+sw+":"+sh+":(ow-iw)/2:(oh-ih)/2,setsar=1,zoompan=z='"+zoom+"':x='"+x+"':y='ih/2-ih/zoom/2':d="+n+":s="+width+"x"+height+":fps="+FPS+",drawbox=x=0:y=0:w=iw:h=84:color=black@0.65:t=fill,drawtext="+font+"text='"+title+"':fontsize=26:fontcolor=white:x=(w-tw)/2:y=14,drawtext="+font+"text='SHOT "+(index+1)+" / "+shot.seconds+"s':fontsize=22:fontcolor=white:x=(w-tw)/2:y=48,format=yuv420p";
}
async function renderAnimatic({shots,outputDirectory,aspectRatio="9:16",ffmpegPath=ffmpeg}){
 const format=getFormat(aspectRatio);
 const total=validateFrames(shots);
 const files=[];
 for(let index=0;index<shots.length;index++){
   const shot=shots[index],bytes=shot.bytes;
   const png=bytes.length>=8&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]));
   const jpeg=bytes.length>=3&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255;
   const webp=bytes.length>=12&&bytes.toString("ascii",0,4)==="RIFF"&&bytes.toString("ascii",8,12)==="WEBP";
   if(!png&&!jpeg&&!webp)throw Error("Unsupported preview image format");
   const source=path.join(outputDirectory,"input-"+index+(png?".png":jpeg?".jpg":".webp")),dest=path.join(outputDirectory,"preview-"+index+".mp4");
   await fs.writeFile(source,shot.bytes);
   await run(ffmpegPath,["-hide_banner","-loglevel","error","-y","-i",source,"-vf",filterFor(shot,index,format),"-frames:v",String(shot.seconds*FPS),"-an","-c:v","libx264","-preset","ultrafast","-crf","25","-pix_fmt","yuv420p","-movflags","+faststart",dest],{timeout:120000,maxBuffer:1024*1024});
   files.push(dest);
 }
 const out=path.join(outputDirectory,"storyboard-preview.mp4");
 // Files are generated in one private temp directory with fixed, relative filenames.
 const list=path.join(outputDirectory,"preview-files.txt");
 await fs.writeFile(list,files.map(f=>"file '"+path.basename(f)+"'").join("\n"));
 await run(ffmpegPath,["-hide_banner","-loglevel","error","-y","-f","concat","-safe","1","-i",path.basename(list),"-c","copy","-movflags","+faststart",out],{cwd:outputDirectory,timeout:120000,maxBuffer:1024*1024});
 const stat=await fs.stat(out);
 if(!stat.size)throw Error("Preview MP4 was not produced");
 return {path:out,seconds:total,aspectRatio:format.ratio,width:format.width,height:format.height,mimeType:"video/mp4",label:"STORYBOARD PREVIEW - NO AI VIDEO"};
}
module.exports={buildFreePreview,validateFrames,renderAnimatic};
