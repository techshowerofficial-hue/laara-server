// Existing employees without a choice retain prior auto-publish behavior.
const normalizePublishMode = value => {
  if (!["draft","auto"].includes(value)) throw new Error("INVALID_PUBLISH_MODE");
  return value;
};
const resolvePublishMode = employee => employee?.content?.publishMode === undefined ? "auto" : normalizePublishMode(employee.content.publishMode);
module.exports={normalizePublishMode,resolvePublishMode};
