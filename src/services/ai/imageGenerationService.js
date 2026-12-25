const OpenAI = require("openai");
const { toFile } = OpenAI;
const fs = require("fs");
const path = require("path");
const { assertTemporaryMediaDirectory } = require("../temporaryMediaService");
const { moderateText, moderateImage } = require("./moderationService");

const apiKey = process.env.OPENAI_API_KEY;

if (!apiKey) {
  console.warn("[Image AI] OPENAI_API_KEY is not configured.");
}

const openai = new OpenAI({
  apiKey,
});

const generateImage = async ({
  prompt,
  size = "1024x1024",
  quality = "auto",
  references = [],
  outputDirectory,
}) => {
  const generatedDir = assertTemporaryMediaDirectory(outputDirectory);
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  if (!prompt || typeof prompt !== "string") {
    throw new Error("Image generation prompt is required");
  }

  const model = process.env.OPENAI_IMAGE_MODEL || "gpt-image-2";
  await moderateText(prompt);
  let response;
  if (references.length) {
    const files = await Promise.all(references.map(async (ref, i) => {
      if (!Buffer.isBuffer(ref.bytes) || !["image/png","image/jpeg","image/webp"].includes(ref.mimeType)) throw new Error("INVALID_CHARACTER_REFERENCE");
      await moderateImage(ref.bytes, ref.mimeType);
      const extension = { "image/png":"png", "image/jpeg":"jpg", "image/webp":"webp" }[ref.mimeType];
      return toFile(ref.bytes, "character-"+(i+1)+"."+extension, { type: ref.mimeType });
    }));
    const identityMap = references.map((ref,i)=>"Reference "+(i+1)+": "+JSON.stringify({name:ref.name,description:ref.description})).join("\n");
    const referencePrompt = prompt + "\n\nCHARACTER CONSISTENCY: Generate the new scene using all these input references. Each named character must appear separately and recognizably in the final image. Preserve face, hair, characteristic colors, age and design; change poses, expressions and surroundings to match the scene. Do not blend their identities or copy the reference backgrounds.\n"+identityMap;
    await moderateText(referencePrompt);
    response = await openai.images.edit({ model, image: files, prompt: referencePrompt, size, quality });
  } else {
    response = await openai.images.generate({ model, prompt, size, quality });
  }

  const imageBase64 = response?.data?.[0]?.b64_json;

  if (!imageBase64) {
    throw new Error("Image AI did not return image data");
  }

  const generatedBytes = Buffer.from(imageBase64, "base64");
  await moderateImage(generatedBytes, "image/png");

  const filename = `image-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}.png`;

  const imagePath = path.join(
    generatedDir,
    filename
  );

  fs.writeFileSync(
    imagePath,
    generatedBytes
  );

  return {
    success: true,
    generatedPath: imagePath,
    generatedFile: filename,
    model:
      process.env.OPENAI_IMAGE_MODEL ||
      "gpt-image-2",
  };
};

module.exports = {
  generateImage,
};
