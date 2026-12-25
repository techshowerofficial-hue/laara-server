const mongoose=require("mongoose");
const schema=new mongoose.Schema({userId:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true,index:true},eventKey:{type:String,required:true},kind:{type:String,enum:["RUN_SUCCESS","RUN_FAILED","QUOTA_EXHAUSTED"],required:true},title:{type:String,required:true},body:{type:String,required:true},employeeId:{type:mongoose.Schema.Types.ObjectId,ref:"Employee",default:null},executionId:{type:String,default:null},readAt:{type:Date,default:null},expiresAt:{type:Date,required:true}},{timestamps:true});
schema.index({userId:1,eventKey:1},{unique:true});
schema.index({expiresAt:1},{expireAfterSeconds:0});
schema.index({userId:1,createdAt:-1});
module.exports=mongoose.model("Notification",schema);
