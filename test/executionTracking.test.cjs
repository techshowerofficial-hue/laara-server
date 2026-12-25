const assert=require("node:assert/strict");
const path=require("node:path");
const tracking=require("../../AppLaara/src/screens/main/executionTracking");
const root=path.resolve(__dirname,"../src");
const stub=(relative,exports)=>{const resolved=require.resolve(path.join(root,relative));require.cache[resolved]={id:resolved,filename:resolved,loaded:true,exports};};
const executions=new Map();
let employee={_id:"employee-1",name:"Test employee",status:"ACTIVE",userId:"test-user",type:"custom",workflow:{nodes:[{id:"a",type:"trigger"},{id:"b",type:"example"}],edges:[{source:"a",target:"b"}]}};
let billingFails=false, testerMode=false, quotaExhausted=false, reserved=0;
const db={findOne:async()=>employee,find:()=>({select(){return this},lean:async()=>[employee]}),findOneAndUpdate:async()=>employee};
stub("models/Employee",db);
stub("models/User",{});
stub("utils/testAccount",{isTestAccount:()=>true});
stub("services/testerAccessService",{reserveTesterImage:async()=>{if(quotaExhausted)throw Error("TESTER_IMAGE_LIMIT_REACHED");reserved++;}});
stub("services/employeeBillingService",{canEmployeeRun:async()=>({allowed:true,mode:testerMode?"TESTER":"TEST"}),recordTrialOutput:async()=>{if(billingFails)throw Error("mock usage unavailable");return{}},recordFailedOutput:async()=>({})});
stub("engine/nodeRegistry",{getNodeExecutor(type){if(type==="bad")throw Error("MOCK_UNSUPPORTED");return {execute:async({input})=>({...input,test:true})};}});
stub("engine/employees/imageEmployee",{runImageEmployee:async()=>({output:{test:true}})});
stub("services/executionService",{
 createExecution:async x=>executions.set(x.executionId,{...x,status:"running",nodeResults:[]}),
 startNodeExecution:async x=>{let e=executions.get(x.executionId);e.currentNodeId=x.nodeId;e.nodeResults.push({nodeId:x.nodeId,status:"running"});},
 completeNodeExecution:async x=>{executions.get(x.executionId).nodeResults.find(n=>n.nodeId===x.nodeId).status="success";},
 failNodeExecution:async x=>{executions.get(x.executionId).nodeResults.find(n=>n.nodeId===x.nodeId).status="failed";},
 completeExecution:async x=>{Object.assign(executions.get(x.executionId),{status:"success",currentNodeId:null,finalOutput:x.finalOutput});},
 failExecution:async x=>{Object.assign(executions.get(x.executionId),{status:"failed",currentNodeId:null,error:x.error});}
});
const engine=require("../src/engine/employeeEngine");
(async()=>{
 const initial=await engine.runEmployee("employee-1","test-user",{}, {background:true});
 assert.equal(initial.status,"running");
 assert.equal(executions.get(initial.executionId).status,"running");
 await new Promise(r=>setImmediate(r)); await new Promise(r=>setImmediate(r));
 const done=executions.get(initial.executionId);
 assert.equal(done.status,"success");assert.deepEqual(done.nodeResults.map(x=>x.status),["success","success"]);
 employee.workflow={nodes:[{id:"a",type:"trigger"},{id:"b",type:"bad"}],edges:[{source:"a",target:"b"}]};
 await assert.rejects(engine.runEmployee("employee-1","test-user"),/MOCK_UNSUPPORTED/);
 const failed=[...executions.values()].at(-1);assert.equal(failed.status,"failed");assert.equal(failed.nodeResults.at(-1).status,"failed");
 employee.workflow={nodes:[{id:"a",type:"trigger"},{id:"b",type:"example"}],edges:[{source:"a",target:"b"},{source:"b",target:"a"}]};
 await assert.rejects(engine.runEmployee("employee-1","test-user"),/CYCLE/);assert.equal([...executions.values()].at(-1).status,"failed");
 employee.type="image_reel";billingFails=true;
 assert.equal((await engine.runEmployee("employee-1","test-user")).status,"success");
 assert.equal([...executions.values()].at(-1).status,"success");
 testerMode=true;
 await engine.runEmployee("employee-1","test-user",{},{}); assert.equal(reserved,1);
 const executionCount=executions.size;quotaExhausted=true;
 await assert.rejects(engine.runEmployee("employee-1","test-user",{}, {background:true}),/TESTER_IMAGE_LIMIT_REACHED/);
 assert.equal(executions.size,executionCount);testerMode=false;
 const calls=[];
 engine.runEmployee=async(...args)=>{calls.push(args);return{executionId:"scheduled",status:"running"}};
 const scheduler=require("../src/services/employeeScheduler");
 const now=new Date();
 const weekday=["sun","mon","tue","wed","thu","fri","sat"][now.getUTCDay()];
 const time=now.toISOString().slice(11,16);
 employee.schedule={triggerMode:"AUTOMATIC",weekly:{timezone:"UTC",time,workingDays:[weekday]},exceptions:[]};
 assert.equal(scheduler.shouldEmployeeRunNow(employee,now),true);
 assert.equal(scheduler.shouldEmployeeRunNow({...employee,schedule:{...employee.schedule,triggerMode:"MANUAL"}},now),false);
 assert.equal(scheduler.shouldEmployeeRunNow({...employee,schedule:{...employee.schedule,exceptions:[{date:now,type:"HOLIDAY"}]}},now),false);
 await scheduler.checkScheduledEmployees();
 assert.equal(calls.length,1);assert.equal(calls[0][3].background,true);assert.equal(calls[0][2].source,"scheduler");
 const running={executionId:"one",status:"running",startedAt:"2026-12-24T00:00:00Z",currentNodeId:"a",nodeResults:[{nodeId:"a",status:"running"}]};
 const success={...running,status:"success",finishedAt:"2026-12-24T00:01:00Z",nodeResults:[{nodeId:"a",status:"success"}]};
 const scheduled={...running,executionId:"two",startedAt:"2026-12-24T00:02:00Z",initialInput:{source:"scheduler"}};
 assert.equal(tracking.mergeExecutions([success],[running])[0].status,"success");
 assert.equal(tracking.mergeExecutions([success],[scheduled])[0].executionId,"two");
 assert.equal(tracking.getPipelineStepStatus(running,"a"),"running");
 assert.equal(tracking.getPipelineStepStatus({...success,status:"failed"},"b"),"not_run");
 assert.equal(tracking.getPipelineEndLabel(null),"Waiting for next run");
 assert.equal(tracking.getExecutionSource(scheduled),"Scheduled run");
 console.log("LAARA isolated regression passed: background status, node failure, invalid graph, billing separation, scheduler dispatch, history and UI.");
})().catch(e=>{console.error(e);process.exitCode=1});
