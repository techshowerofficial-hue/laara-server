const express=require("express");
const auth=require("../middleware/authMiddleware");
const ReelPlan=require("../models/CinematicReelPlan");
const Connection=require("../models/Connection");
const {normalizeReelPlan,calculateReelEstimate}=require("../services/cinematic/reelPlan");
const {moderateText}=require("../services/ai/moderationService");
const router=express.Router();
router.use(auth);
router.use((req,res,next)=>{
 const allowed=(process.env.LAARA_CINEMATIC_PILOT_USER_IDS||"").split(",").map(x=>x.trim());
 if(process.env.LAARA_ENABLE_CINEMATIC_PILOT!=="true"||!allowed.includes(String(req.user.userId)))return res.status(403).json({success:false,message:"Cinematic Reel planning is currently available only in the local pilot."});
 next();
});
const handle=fn=>async(req,res)=>{try{await fn(req,res);}catch(e){const status=e.status||((e.code==="CONTENT_BLOCKED")?400:(e.code==="MODERATION_UNAVAILABLE")?503:500);res.status(status).json({success:false,message:status===500?"Unable to save the reel plan.":e.message});}};
router.post("/estimate",handle(async(req,res)=>{const plan=normalizeReelPlan(req.body);res.json({success:true,plan,estimate:calculateReelEstimate(plan)});}));
router.get("/",handle(async(req,res)=>{const plans=await ReelPlan.find({userId:req.user.userId}).sort({updatedAt:-1}).limit(50).lean();res.json({success:true,plans});}));
router.post("/",handle(async(req,res)=>{
 const plan=normalizeReelPlan(req.body),userId=req.user.userId;
 const connection=await Connection.findOne({userId,platform:"GOOGLE_DRIVE",status:"CONNECTED"}).select("_id").lean();
 if(!connection)return res.status(409).json({success:false,message:"Connect Google Drive before saving the cinematic reel plan."});
 await moderateText([plan.name,plan.videoType,plan.instructions].join("\n"));
 if(await ReelPlan.countDocuments({userId})>=30)return res.status(409).json({success:false,message:"Local pilot plan limit reached."});
 const saved=await ReelPlan.create({...plan,userId,driveConnectionId:connection._id,estimate:calculateReelEstimate(plan),status:"DRAFT"});
 res.status(201).json({success:true,plan:saved,message:"Plan saved. Payment and generation are not active."});
}));
module.exports=router;
