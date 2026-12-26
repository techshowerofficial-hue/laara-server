// Original, code-generated instrumental cues for the built-in Cute mood.
// No samples, external downloads, recordings, copyrighted melody references or API calls.
const fs=require("node:fs");
const path=require("node:path");
const {assertTemporaryMediaDirectory}=require("./temporaryMediaService");
const SAMPLE_RATE=24000,SECONDS=10;
const ORIGINAL_CUES=Object.freeze([
 {id:"laara-original-cute-01",title:"Pocket Parade",root:60,pattern:[0,7,4,9,7,2,5,0,4,7,9,4,2,7,0,4],chords:[0,5,9,7],beat:.52},
 {id:"laara-original-cute-02",title:"Dewdrop Dance",root:62,pattern:[7,2,9,5,2,4,7,0,9,7,2,5,4,2,0,7],chords:[0,7,5,0],beat:.49},
 {id:"laara-original-cute-03",title:"Little Paper Kite",root:64,pattern:[4,9,7,0,5,2,9,7,0,4,2,7,9,5,4,0],chords:[0,9,5,7],beat:.55},
 {id:"laara-original-cute-04",title:"Sunny Pawprints",root:65,pattern:[0,4,2,7,9,5,7,4,0,7,5,2,4,9,7,0],chords:[0,5,7,0],beat:.47},
 {id:"laara-original-cute-05",title:"Tiny Lanterns",root:57,pattern:[7,4,9,2,5,7,0,4,9,7,5,2,0,4,7,0],chords:[0,9,5,7],beat:.57}
]);
const note=n=>440*Math.pow(2,(n-69)/12);
function createCueWav(cue){
 if(!ORIGINAL_CUES.includes(cue))throw Error("Unknown original audio cue");
 const n=SAMPLE_RATE*SECONDS,mix=new Float64Array(n);
 function pluck(midi,start,length,amp,kind){
  const f=note(midi),begin=Math.max(0,Math.round(start*SAMPLE_RATE)),end=Math.min(n,begin+Math.round(length*SAMPLE_RATE));
  for(let k=begin;k<end;k++){
   const t=(k-begin)/SAMPLE_RATE,x=2*Math.PI*f*t;
   const envelope=Math.min(1,t/.008)*Math.exp(-t/(kind==="bass"?.22:.13))*Math.min(1,(end-k)/(SAMPLE_RATE*.025));
   mix[k]+=amp*envelope*(Math.sin(x)+(kind==="bass"?.12:.27)*Math.sin(x*2)+.055*Math.sin(x*3));
  }
 }
 for(let i=0;i*cue.beat<SECONDS-.3;i++){
  const t=i*cue.beat,degree=cue.pattern[i%cue.pattern.length];
  pluck(cue.root+12+degree,t,cue.beat*.91,.26,"lead");
  if(i%2===0){
   const chord=cue.chords[Math.floor(i/4)%cue.chords.length];
   pluck(cue.root-12+chord,t,.65,.15,"bass");
   pluck(cue.root+chord+7,t+.09,.3,.07,"bass");
  }else pluck(cue.root+degree,t+.13,.25,.06,"lead");
 }
 const wav=Buffer.alloc(44+n*2);
 wav.write("RIFF",0);wav.writeUInt32LE(wav.length-8,4);wav.write("WAVEfmt ",8);wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(SAMPLE_RATE,24);wav.writeUInt32LE(SAMPLE_RATE*2,28);wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write("data",36);wav.writeUInt32LE(n*2,40);
 for(let i=0;i<n;i++){
   const t=i/SAMPLE_RATE,fade=Math.min(1,t/.06,(SECONDS-t)/.25);
   wav.writeInt16LE(Math.round(Math.max(-.9,Math.min(.9,mix[i]*fade))*32767),44+2*i);
 }
 return wav;
}
function provisionOriginalCue(outputDirectory,choose){
 outputDirectory=assertTemporaryMediaDirectory(outputDirectory);
 const cue=ORIGINAL_CUES[choose(ORIGINAL_CUES.length)];
 if(!cue)throw Error("Invalid original cue selection");
 const filePath=path.join(outputDirectory,cue.id+".wav");
 fs.writeFileSync(filePath,createCueWav(cue),{flag:"wx"});
 return {id:cue.id,title:cue.title,mood:"cute",filePath,source:"laara-original"};
}
module.exports={ORIGINAL_CUES,createCueWav,provisionOriginalCue};
