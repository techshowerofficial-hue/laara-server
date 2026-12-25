const Execution = require("../models/Execution");
const REASONS = ["sexual_or_child_safety","violence_or_hate","harassment_or_privacy","dangerous_or_illegal","misleading_or_other"];
const MAX_NOTE = 500;
const WINDOW_MS = 60 * 60 * 1000;
const MAX_REQUESTS = 30;
// Per-process abuse backstop; one immutable report per owned execution is also
// enforced atomically in MongoDB and survives restarts and concurrent workers.
const buckets = new Map();
function allowed(userId, now=Date.now()) {
  if (buckets.size >= 10000) {
    for (const [key, bucket] of buckets) if (bucket.until <= now) buckets.delete(key);
    if (buckets.size >= 10000 && !buckets.has(userId)) return false;
  }
  let bucket = buckets.get(userId);
  if (!bucket || bucket.until <= now) { bucket={count:0,until:now+WINDOW_MS}; buckets.set(userId,bucket); }
  if (bucket.count >= MAX_REQUESTS) return false;
  bucket.count++; return true;
}
async function reportExecution(req,res) {
  const userId = req.user?.userId;
  const executionId = req.params?.executionId;
  const reason = req.body?.reason;
  const note = req.body?.note ?? "";
  if (!userId) return res.status(401).json({success:false,message:"Unauthorized"});
  if (typeof executionId !== "string" || !executionId || executionId.length > 200 ||
      !REASONS.includes(reason) || typeof note !== "string" || note.length > MAX_NOTE) {
    return res.status(400).json({success:false,message:"Select a valid report reason and keep details to 500 characters."});
  }
  try {
    const owner = {executionId,userId,status:"success",finalOutput:{$exists:true,$ne:null}};
    const execution = await Execution.findOne(owner).select("executionId finalOutput contentReport").lean();
    if (!execution || !execution.finalOutput || typeof execution.finalOutput !== "object" ||
      Array.isArray(execution.finalOutput) || !Object.keys(execution.finalOutput).length)
      return res.status(404).json({success:false,message:"Generated output not found"});
    if (execution.contentReport?.reportedAt) return res.json({success:true,alreadyReported:true,reportedAt:execution.contentReport.reportedAt});
    if (!allowed(String(userId))) return res.status(429).json({success:false,message:"Too many report attempts. Try again later."});
    const contentReport = {reason,note:note.trim(),reportedAt:new Date(),status:"OPEN"};
    const updated = await Execution.findOneAndUpdate(
      {...owner,"contentReport.reportedAt":{$exists:false}},
      {$set:{contentReport}}, {returnDocument:"after",runValidators:true}
    ).select("contentReport").lean();
    if (!updated) {
      const existing = await Execution.findOne(owner).select("contentReport").lean();
      if (existing?.contentReport?.reportedAt) return res.json({success:true,alreadyReported:true,reportedAt:existing.contentReport.reportedAt});
      return res.status(404).json({success:false,message:"Generated output not found"});
    }
    return res.status(201).json({success:true,alreadyReported:false,reportedAt:updated.contentReport.reportedAt});
  } catch (error) {
    console.error("Content report failed:",error?.name);
    return res.status(500).json({success:false,message:"Unable to save report. Please try again."});
  }
}
module.exports = {reportExecution, REASONS};

