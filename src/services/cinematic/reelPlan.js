const {getFormat}=require("./outputFormat");
// Provider-cost estimate only (verified 2026-12-26); no checkout, no user billing.
const pricing={model:"WAN 3.0",checkedAt:"2026-12-26",creditsPerSecond:{"480p":5,"720p":10,"1080p":20},usdPerCredit:0.01,approxINRPerUSD:93};
function bad(message){const e=Error(message);e.status=400;throw e;}
function text(v,max,label){if(typeof v!=="string"||!v.trim()||v.trim().length>max)bad(label+" is required (max "+max+" characters).");return v.trim();}
function integer(v,min,max,label){if(!Number.isInteger(v)||v<min||v>max)bad(label+" must be "+min+"-"+max+".");return v;}
function normalizeReelPlan(body){
 const quality=body.quality||"720p";
 if(!Object.prototype.hasOwnProperty.call(pricing.creditsPerSecond,quality))bad("Choose 480p, 720p or 1080p.");
 return {name:text(body.name,100,"Employee name"),videoType:text(body.videoType,120,"Video type"),instructions:text(body.instructions,4000,"What should LAARA create"),aspectRatio:getFormat(body.aspectRatio||"9:16").ratio,quality,duration:integer(body.duration,5,60,"Video seconds"),daysPerMonth:integer(body.daysPerMonth,1,30,"Days per month"),videosPerDay:1};
}
function calculateReelEstimate(plan){
 const videos=plan.daysPerMonth*plan.videosPerDay,totalSeconds=videos*plan.duration,credits=totalSeconds*pricing.creditsPerSecond[plan.quality];
 const rupees=n=>Math.round(n*pricing.usdPerCredit*pricing.approxINRPerUSD*100)/100;
 return {monthlyVideos:videos,totalSeconds,credits,estimatedINR:rupees(credits),perVideoEstimatedINR:rupees(plan.duration*pricing.creditsPerSecond[plan.quality]),pricing,kind:"PROVIDER_COST_ESTIMATE",paymentEnabled:false,videoGenerationEnabled:false,schedulerEnabled:false,disclaimer:"Video API cost estimate only; image/AI planning, retries, taxes and LAARA service fee are not included. No amount will be charged."};
}
module.exports={normalizeReelPlan,calculateReelEstimate};
