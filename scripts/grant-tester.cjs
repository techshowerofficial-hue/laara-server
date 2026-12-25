// Local administration only. Testers register with their own email/password first.
require("dotenv").config();
const mongoose = require("mongoose");
const User = require("../src/models/User");
const Account = require("../src/models/Account");
const { TESTER_DAYS, TESTER_IMAGE_LIMIT } = require("../src/services/testerAccessService");
async function main(){
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw Error("Provide the registered tester email");
  await mongoose.connect(process.env.MONGODB_URI);
  const user = await User.findOne({email}).select("accountType status role");
  if (!user || user.status !== "ACTIVE" || user.role !== "USER" || user.accountType !== "NORMAL") throw Error("Only an active NORMAL registered user can be granted tester access (no quota resets)");
  if (!(await Account.exists({userId:user._id}))) throw Error("Account not found");
  const startDate = new Date(), endDate = new Date(+startDate + TESTER_DAYS*86400000);
  const result = await User.updateOne({_id:user._id,accountType:"NORMAL",status:"ACTIVE",role:"USER"},{$set:{accountType:"TESTER",tester:{startDate,endDate,imageLimit:TESTER_IMAGE_LIMIT,imagesUsed:0}}});
  if(result.modifiedCount !== 1) throw Error("Tester grant did not complete");
  console.log("Tester granted: 20 days, 3 image-generation attempts, ends",endDate.toISOString());
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>mongoose.disconnect());
