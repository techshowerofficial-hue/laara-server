const REEL_DURATION_SECONDS = 10;
function normalizeImageOutputFormat(value) {
  const v = String(value ?? "").trim().toLowerCase();
  if (["photo", "image"].includes(v)) return "photo";
  if (v === "reel") return "reel";
  throw new Error("INVALID_IMAGE_OUTPUT_FORMAT");
}
function resolveImageMediaType(employee) {
  const value = employee?.content?.outputFormat ?? employee?.mediaType ?? "photo";
  return normalizeImageOutputFormat(value) === "reel" ? "REEL" : "PHOTO";
}
module.exports = { normalizeImageOutputFormat, resolveImageMediaType, REEL_DURATION_SECONDS };
