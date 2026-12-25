const OpenAI = require("openai");

const categories = ["harassment", "harassment/threatening", "hate", "hate/threatening", "illicit", "illicit/violent", "self-harm", "self-harm/instructions", "self-harm/intent", "sexual", "sexual/minors", "violence", "violence/graphic"];
const visualCategories = ["self-harm", "self-harm/instructions", "self-harm/intent", "sexual", "violence", "violence/graphic"];
const model = "omni-moderation-latest";

function moderationError(code) {
  const error = new Error(code === "CONTENT_BLOCKED" ? "CONTENT_BLOCKED: Content did not pass LAARA's safety checks. Update your instructions or references." : "MODERATION_UNAVAILABLE: Safety checks could not be completed. Please try again.");
  error.code = code;
  return error;
}

// Use the same provider as image generation; require a successful verdict for every item.
async function moderateItem(input, requiredCategories, client) {
  let result;
  try {
    client = client || new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 20000, maxRetries: 0 });
    const response = await client.moderations.create({ model, input });
    if (!Array.isArray(response?.results) || response.results.length !== 1) throw Error("invalid response");
    result = response.results[0];
  } catch {
    throw moderationError("MODERATION_UNAVAILABLE");
  }
  if (result?.flagged === true || categories.some(category => result?.categories?.[category] === true)) throw moderationError("CONTENT_BLOCKED");
  if (result?.flagged !== false || requiredCategories.some(category => result?.categories?.[category] !== false)) throw moderationError("MODERATION_UNAVAILABLE");
}

async function moderateText(text, client) {
  if (typeof text !== "string" || !text.trim()) throw moderationError("MODERATION_UNAVAILABLE");
  await moderateItem(text, categories, client);
}

async function moderateImage(bytes, mimeType, client) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || !["image/png","image/jpeg","image/webp"].includes(mimeType)) throw moderationError("MODERATION_UNAVAILABLE");
  await moderateItem([{type:"image_url",image_url:{url:"data:"+mimeType+";base64,"+bytes.toString("base64")}}], visualCategories, client);
}

module.exports = { moderateText, moderateImage };
