const User = require("../models/User");
const DAY = 86400000;
const TESTER_DAYS = 20;
const TESTER_IMAGE_LIMIT = 3;
function testerState(user, now = new Date()) {
  if (user?.accountType !== "TESTER") return null;
  const t = user.tester || {};
  const start = t.startDate ? new Date(t.startDate) : null;
  const end = t.endDate ? new Date(t.endDate) : null;
  const maxOutputs = Math.min(TESTER_IMAGE_LIMIT, Number(t.imageLimit || TESTER_IMAGE_LIMIT));
  const outputsUsed = Number(t.imagesUsed || 0);
  const isActive = user.status === "ACTIVE" && !!start && !!end && start <= now && end > now;
  return { isActive, startDate: start, endDate: end, remainingDays: isActive ? Math.ceil((end-now)/DAY) : 0,
    maxOutputs, outputsUsed, outputsRemaining: Math.max(0, maxOutputs-outputsUsed) };
}
async function reserveTesterImage(userId, now = new Date()) {
  // Single atomic update across every employee, device, and scheduler process.
  const updated = await User.findOneAndUpdate({
    _id: userId, accountType: "TESTER", status: "ACTIVE",
    "tester.startDate": { $lte: now }, "tester.endDate": { $gt: now },
    $expr: { $lt: ["$tester.imagesUsed", { $min: ["$tester.imageLimit", TESTER_IMAGE_LIMIT] }] },
  }, { $inc: { "tester.imagesUsed": 1 } }, { new: true }).select("accountType status tester");
  if (!updated) {
    const current = await User.findById(userId).select("accountType status tester");
    const state = testerState(current,now);
    const error = new Error(state?.isActive ? "TESTER_IMAGE_LIMIT_REACHED" : "TESTER_ACCESS_EXPIRED");
    error.code = error.message; error.billing = state;
    throw error;
  }
  return testerState(updated, now);
}
module.exports = { TESTER_DAYS, TESTER_IMAGE_LIMIT, testerState, reserveTesterImage };
