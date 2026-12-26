// Estimates only. Revalidate provider pricing and obtain explicit cost approval before any paid render.
const RATE={model:"WAN 3.0",resolution:"720p-class",creditsPerSecond:10,usdPerCredit:0.01,assumedINRPerUSD:93,pricingChecked:"2026-12-26"};
function estimateShots(episode,selected){
 if(!episode||!Array.isArray(episode.shots)||!Array.isArray(selected)||!selected.length||selected.length>episode.shots.length||new Set(selected).size!==selected.length||selected.some(x=>!Number.isInteger(x)||x<1)){const e=Error("Choose distinct approved storyboard shots.");e.status=400;throw e;}
 const shots=selected.map(n=>{const s=episode.shots.find(x=>x.shot===n);if(!s){const e=Error("Unknown shot.");e.status=400;throw e;}return {shot:n,seconds:s.seconds,credits:s.seconds*RATE.creditsPerSecond,ready:s.frame?.status==="APPROVED"};});
 const credits=shots.reduce((sum,s)=>sum+s.credits,0);
 return {shots,seconds:shots.reduce((sum,s)=>sum+s.seconds,0),credits,estimatedINR:Math.round(credits*RATE.usdPerCredit*RATE.assumedINRPerUSD*100)/100,ready:shots.every(s=>s.ready),pricing:RATE,videoProviderConnected:false,paidRenderEnabled:false,disclaimer:"Planning estimate only. Image calls, retries, tax and currency charges are additional; confirm current provider price before real generation."};
}
module.exports={estimateShots};
