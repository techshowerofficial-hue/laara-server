const Notification=require("../models/Notification");
const PushDevice=require("../models/PushDevice");
const User=require("../models/User");
const {google}=require("googleapis");
const fs=require("fs");
const DAY=86400000;
const READY=()=>!!process.env.LAARA_FCM_PROJECT_ID && !!(process.env.LAARA_FCM_SERVICE_ACCOUNT_JSON||(process.env.LAARA_FCM_CLIENT_EMAIL&&process.env.LAARA_FCM_PRIVATE_KEY_FILE&&fs.existsSync(process.env.LAARA_FCM_PRIVATE_KEY_FILE))||process.env.GOOGLE_APPLICATION_CREDENTIALS||process.env.LAARA_FCM_USE_ADC==="true");
let auth;
function getClient(){
 if(!auth){const config={scopes:["https://www.googleapis.com/auth/firebase.messaging"]};if(process.env.LAARA_FCM_SERVICE_ACCOUNT_JSON)config.credentials=JSON.parse(process.env.LAARA_FCM_SERVICE_ACCOUNT_JSON);else if(process.env.LAARA_FCM_PRIVATE_KEY_FILE&&process.env.LAARA_FCM_CLIENT_EMAIL)config.credentials={client_email:process.env.LAARA_FCM_CLIENT_EMAIL,private_key:fs.readFileSync(process.env.LAARA_FCM_PRIVATE_KEY_FILE,"utf8"),private_key_id:process.env.LAARA_FCM_PRIVATE_KEY_ID};auth=new google.auth.GoogleAuth(config);}
 return auth.getClient();
}
async function sendPush(record){
 if(!READY()) return;
 const user=await User.findOne({_id:record.userId,status:"ACTIVE"}).select("_id");
 if(!user)return;
 const devices=await PushDevice.find({userId:record.userId,expiresAt:{$gt:new Date()}}).select("+token").limit(20);
 if(!devices.length)return;
 const client=await getClient();
 // Data-only payload: native device verifies signed-in account before displaying.
 await Promise.allSettled(devices.map(async device=>{
   try{
    const data={userId:String(record.userId),eventId:String(record._id),kind:record.kind};
    await client.request({url:"https://fcm.googleapis.com/v1/projects/"+encodeURIComponent(process.env.LAARA_FCM_PROJECT_ID)+"/messages:send",method:"POST",data:{message:{token:device.token,data,android:{priority:"HIGH",ttl:"86400s"}}},timeout:8000,retry:false});
   }catch(e){
    const details=e?.response?.data?.error?.details||[];
    if(details.some(d=>d.errorCode==="UNREGISTERED"))await PushDevice.deleteOne({_id:device._id,userId:record.userId,token:device.token});
    else console.warn("LAARA push delivery failed",e?.response?.status||"network");
   }
 }));
}
async function recordNotification({userId,eventKey,kind,title,body,employeeId=null,executionId=null}){
 try{
   const row=await Notification.create({userId,eventKey,kind,title,body,employeeId,executionId,expiresAt:new Date(Date.now()+30*DAY)});
   if(READY())setImmediate(()=>sendPush(row).catch(e=>console.warn("LAARA push unavailable",e?.response?.status||"configuration")));
   return row;
 }catch(e){if(e?.code===11000)return null;console.warn("LAARA inbox event unavailable",e?.name||"error");return null;}
}
async function notifyExecution(execution){
 if(!execution)return;
 const {userId,executionId,employeeId,status,finalOutput}=execution;
 if(!userId||!executionId)return;
 if(status==="success"){
  const published=finalOutput?.publicationStatus==="PUBLISHED";
  const draft=finalOutput?.publicationStatus==="READY_FOR_MANUAL_UPLOAD";
  return recordNotification({userId,employeeId,executionId,eventKey:"run:"+executionId,kind:"RUN_SUCCESS",title:published?"Published successfully":draft?"Your draft is ready":"Generation complete",body:published?"LAARA published your content on the connected account.":draft?"Open LAARA to review and upload your generated content.":"Open LAARA to view your completed output."});
 }
 if(status==="failed")return recordNotification({userId,employeeId,executionId,eventKey:"run:"+executionId,kind:"RUN_FAILED",title:"Employee run failed",body:"Open the Run screen to check the failed step and try again."});
}
async function notifyQuota(userId,state){
 if(state?.outputsRemaining!==0)return;
 return recordNotification({userId,eventKey:"beta-quota:"+new Date(state.startDate).toISOString(),kind:"QUOTA_EXHAUSTED",title:"Beta quota used",body:"All your beta generation attempts have been reserved. Existing outputs remain available."});
}
module.exports={isPushConfigured:READY,recordNotification,notifyExecution,notifyQuota,sendPush,getClient};
