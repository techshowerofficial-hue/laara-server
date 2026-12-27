// Post-render watermark for LAARA's own, explicitly approved launch videos.
// Never call on generation of a storyboard/animatic, never auto-publish.
const fs=require("node:fs/promises");
const path=require("node:path");
const {execFile}=require("node:child_process");
const {promisify}=require("node:util");
const ffmpeg=require("ffmpeg-static");
const run=promisify(execFile);
const BRAND_TEXT="LAARA";
function watermarkFilter(platform=process.platform){
 const font=platform==="win32"?"fontfile='C\\:/Windows/Fonts/arial.ttf':":"";
 // Fixed brand text, safe top-left inset; avoids social playback/reaction overlays.
 return "drawtext="+font+"text='"+BRAND_TEXT+"':fontsize='max(16,min(w,h)*0.035)':fontcolor=white@0.85:borderw=2:bordercolor=black@0.55:x=w*0.06:y=h*0.08";
}
function watermarkArgs(source,destination){
 if(!path.isAbsolute(source)||!path.isAbsolute(destination)||path.resolve(source)===path.resolve(destination)||path.extname(destination).toLowerCase()!==".mp4")throw Error("Use separate absolute input and output MP4 paths.");
 return ["-hide_banner","-loglevel","error","-n","-i",source,"-map","0:v:0","-map","0:a:0?","-vf",watermarkFilter(),"-c:v","libx264","-preset","medium","-crf","17","-pix_fmt","yuv420p","-c:a","aac","-b:a","192k","-map_metadata","-1","-map_chapters","-1","-movflags","+faststart",destination];
}
async function renderBrandedVideo({source,destination,approved=false,ffmpegPath=ffmpeg}){
 if(approved!==true)throw Error("An approved completed video is required for launch branding.");
 const args=watermarkArgs(source,destination);
 const input=await fs.stat(source);
 if(!input.isFile()||!input.size)throw Error("A valid input video is required.");
 await run(ffmpegPath,args,{timeout:180000,maxBuffer:1024*1024});
 const output=await fs.stat(destination);
 if(!output.isFile()||!output.size)throw Error("Branded video was not produced.");
 return {path:destination,mimeType:"video/mp4",brand:BRAND_TEXT,bytes:output.size};
}
module.exports={BRAND_TEXT,watermarkFilter,watermarkArgs,renderBrandedVideo};
