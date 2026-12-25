const assert=require("node:assert/strict"),path=require("node:path");
const root=path.resolve(__dirname,"../src");function stub(p,exports){const f=require.resolve(path.join(root,p));require.cache[f]={id:f,filename:f,loaded:true,exports}}
let rows=[],deliveries=[],deletes=[],execution={_id:"row",userId:"user",employeeId:"emp",executionId:"run",status:"running"},devices=[{_id:"device",userId:"user",token:"mock-fcm-token"}];
stub("models/Notification",{create:async x=>{if(rows.some(r=>r.userId===x.userId&&r.eventKey===x.eventKey)){const e=new Error("duplicate");e.code=11000;throw e}const row={_id:"n"+rows.length,...x};rows.push(row);return row}});
stub("models/PushDevice",{find:q=>{assert.equal(q.userId,"user");return{select:()=>({limit:async()=>devices})}},deleteOne:async q=>deletes.push(q)});
stub("models/User",{findOne:q=>({select:async()=>q._id==="user"?{_id:"user"}:null})});
stub("models/Execution",{findOneAndUpdate:async(q,u)=>{assert.equal(q.status,"running");if(q.userId!==execution.userId||q.executionId!==execution.executionId||execution.status!==q.status)return null;Object.assign(execution,u.$set);return {...execution}}});
const google=require.resolve("googleapis"); class MockGoogleAuth { getClient(){return {request:async payload=>{deliveries.push(payload);return {data:{name:"ok"}};}};} } require.cache[google]={loaded:true,exports:{google:{auth:{GoogleAuth:MockGoogleAuth}}}};
delete process.env.LAARA_FCM_PROJECT_ID;delete process.env.LAARA_FCM_SERVICE_ACCOUNT_JSON;
const svc=require("../src/services/notificationService"),exec=require("../src/services/executionService");
(async()=>{
 assert.equal(svc.isPushConfigured(),false);
 await exec.completeExecution({executionId:"run",userId:"user",finalOutput:{publicationStatus:"PUBLISHED",caption:"PRIVATE"}});
 assert.equal(rows.length,1);assert.equal(rows[0].title,"Published successfully");assert.equal(deliveries.length,0);assert.ok(!JSON.stringify(rows).includes("PRIVATE"));
 await exec.completeExecution({executionId:"run",userId:"user",finalOutput:{publicationStatus:"PUBLISHED"}});
 await exec.failExecution({executionId:"run",userId:"user",error:"late error"});assert.equal(rows.length,1);
 execution={...execution,executionId:"fail",status:"running"};
 await exec.failExecution({executionId:"fail",userId:"user",error:"private-token"});assert.equal(rows[1].kind,"RUN_FAILED");assert.ok(!JSON.stringify(rows[1]).includes("private-token"));
 await svc.notifyExecution({userId:"user",employeeId:"emp",executionId:"draft",status:"success",finalOutput:{publicationStatus:"READY_FOR_MANUAL_UPLOAD"}});
 assert.equal(rows[2].title,"Your draft is ready");await svc.notifyQuota("user",{outputsRemaining:0,startDate:new Date("2026-12-25")});await svc.notifyQuota("user",{outputsRemaining:0,startDate:new Date("2026-12-25")});assert.equal(rows.length,4);
 process.env.LAARA_FCM_PROJECT_ID="mock-project";process.env.LAARA_FCM_USE_ADC="true";
 await svc.sendPush(rows[0]);assert.equal(deliveries.length,1);const req=deliveries[0];assert.equal(req.data.message.token,"mock-fcm-token");assert.deepEqual(Object.keys(req.data.message.data).sort(),["eventId","kind","userId"]);assert.equal(req.data.message.notification,undefined);assert.ok(req.url.includes("mock-project"));
 console.log("PASS: terminal events, duplicate prevention, quota event, private data-free push payload, opt-in backend config.");
})().catch(e=>{console.error(e);process.exitCode=1});
