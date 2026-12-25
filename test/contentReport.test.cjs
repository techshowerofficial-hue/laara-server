const assert=require("node:assert/strict"),path=require("node:path");
const records=new Map();
const query=value=>({select(){return this},lean:async()=>value});
const find=filter=>{const row=records.get(filter.executionId);return row&&row.userId===filter.userId&&row.status==="success"&&row.finalOutput?row:null};
const stub={findOne:filter=>query(find(filter)),findOneAndUpdate:(filter,update)=>{
  const row=find(filter);
  if(!row||row.contentReport?.reportedAt)return query(null);
  row.contentReport=update.$set.contentReport;return query(row);
}};
const loc=require.resolve("../src/models/Execution");require.cache[loc]={id:loc,filename:loc,loaded:true,exports:stub};
const {reportExecution}=require("../src/controllers/contentReportController");
async function report(user,id,reason="violence_or_hate",note="details"){
  let result;const res={code:200,status(code){this.code=code;return this},json(body){result={status:this.code,body};return result}};
  await reportExecution({user:user?{userId:user}:null,params:{executionId:id},body:{reason,note}},res);return result;
}
const add=(id,owner,status="success")=>records.set(id,{executionId:id,userId:owner,status,finalOutput:{imageUrl:"mock"}});
(async()=>{
 add("x","owner");add("failed","owner","failed");add("other","other");
 assert.equal((await report(null,"x")).status,401);
 assert.equal((await report("owner","other")).status,404);assert.equal((await report("owner","failed")).status,404);
 assert.equal((await report("owner","x","bad")).status,400);assert.equal((await report("owner","x","violence_or_hate","x".repeat(501))).status,400);
 const pair=await Promise.all([report("owner","x"),report("owner","x")]);
 assert.deepEqual(pair.map(x=>x.status).sort(),[200,201]);
 assert.equal(records.get("x").contentReport.status,"OPEN");
 const duplicate=await report("owner","x","harassment_or_privacy","different");
 assert.equal(duplicate.body.alreadyReported,true);assert.equal(records.get("x").contentReport.reason,"violence_or_hate");
 for(let i=0;i<31;i++){add("many"+i,"abuser");const r=await report("abuser","many"+i);assert.equal(r.status,i<30?201:429);}
 console.log("Content reporting: ownership, auth, validation, concurrency, idempotency, rate limit passed");
})().catch(e=>{console.error(e);process.exitCode=1});

