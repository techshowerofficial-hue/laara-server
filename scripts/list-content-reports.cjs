// Internal DB operator only. Never expose this script as a web route.
require("dotenv").config();
const mongoose = require("mongoose");
const Execution = require("../src/models/Execution");
(async()=>{
  if(!process.env.MONGODB_URI) throw Error("MONGODB_URI required");
  await mongoose.connect(process.env.MONGODB_URI);
  const reports=await Execution.find({"contentReport.reportedAt":{$exists:true},"contentReport.status":"OPEN"})
    .select("executionId userId employeeId contentReport startedAt").sort({"contentReport.reportedAt":-1}).limit(100).lean();
  // Report details are private: keep stdout on the authorized operator's device.
  console.log(JSON.stringify(reports,null,2));
})().catch(e=>{console.error(e.message);process.exitCode=1;}).finally(()=>mongoose.disconnect());

