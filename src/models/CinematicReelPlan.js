const mongoose=require("mongoose");
const schema=new mongoose.Schema({
 userId:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true,index:true},
 name:{type:String,required:true},videoType:{type:String,required:true},instructions:{type:String,required:true},
 aspectRatio:{type:String,enum:["9:16","16:9","1:1"],required:true},quality:{type:String,enum:["480p","720p","1080p"],required:true},
 duration:{type:Number,min:5,max:60,required:true},daysPerMonth:{type:Number,min:1,max:30,required:true},videosPerDay:{type:Number,default:1},
 driveConnectionId:{type:mongoose.Schema.Types.ObjectId,ref:"Connection",required:true},
 estimate:{type:mongoose.Schema.Types.Mixed,required:true},status:{type:String,enum:["DRAFT"],default:"DRAFT",immutable:true}
},{timestamps:true});
module.exports=mongoose.model("CinematicReelPlan",schema);
