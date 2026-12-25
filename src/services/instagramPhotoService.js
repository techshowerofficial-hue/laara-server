const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const { execFile } = require("child_process");
const { promisify } = require("util");
const ffmpegPath = require("ffmpeg-static");
const run = promisify(execFile);

// Preserve the complete source image, letterbox only when outside the
// compatible feed-photo aspect range, and export JPEG without cropping.
async function normalizeInstagramPhoto(source) {
  if (!source || !fs.existsSync(source)) throw new Error("PHOTO_SOURCE_MISSING");
  const output = path.join(path.dirname(source), "instagram-" + randomUUID() + ".jpg");
  const filter = "scale=1080:1350:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=w='ceil(max(iw,ih*0.8)/2)*2':h='ceil(max(ih,iw/1.91)/2)*2':x=(ow-iw)/2:y=(oh-ih)/2:color=black,setsar=1";
  await run(ffmpegPath, ["-hide_banner","-loglevel","error","-i",source,"-vf",filter,"-frames:v","1","-q:v","2","-n",output], {windowsHide:true});
  if (!fs.existsSync(output) || fs.statSync(output).size < 100) throw new Error("PHOTO_JPEG_CONVERSION_FAILED");
  return output;
}
module.exports = { normalizeInstagramPhoto };
