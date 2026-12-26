const mongoose=require("mongoose");
const schema=new mongoose.Schema({
 userId:{type:mongoose.Schema.Types.ObjectId,ref:"User",required:true,index:true},
 title:{type:String,required:true},premise:{type:String,default:"",required:function(){return this.setupComplete!==false;}},
 setupComplete:{type:Boolean,default:true},
 days:{type:Number,required:true},secondsPerDay:{type:Number,required:true},
 visualStyle:String,language:String,
 aspectRatio:{type:String,enum:["9:16","16:9","1:1"],default:"9:16"},
 cast:{type:[mongoose.Schema.Types.Mixed],default:[]},
 episodes:{type:[mongoose.Schema.Types.Mixed],default:[]},
 draft:{type:mongoose.Schema.Types.Mixed,default:null},
 demoAnimatic:{type:mongoose.Schema.Types.Mixed,default:null},
 revision:{type:Number,default:0},
 busy:{type:Boolean,default:false},
},{timestamps:true});
module.exports=mongoose.model("CinematicStory",schema);
