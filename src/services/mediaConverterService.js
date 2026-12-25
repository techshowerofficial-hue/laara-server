const ffmpeg = require("fluent-ffmpeg");
const ffmpegPath = require("ffmpeg-static");
const path = require("path");
const fs = require("fs");
const { randomUUID } = require("crypto");
const { REEL_DURATION_SECONDS } = require("../utils/imageOutputFormat");

ffmpeg.setFfmpegPath(ffmpegPath);

/**
 * Convert image into Instagram Reel compatible MP4
 */
const convertImageToReel = async ({
  imagePath,
  duration = REEL_DURATION_SECONDS,
  audioPath,
}) => {
  if (!imagePath) {
    throw new Error(
      "IMAGE_PATH_REQUIRED_FOR_REEL"
    );
  }

  if (!fs.existsSync(imagePath)) {
    throw new Error(
      `IMAGE_NOT_FOUND:${imagePath}`
    );
  }

  if (audioPath && !fs.existsSync(audioPath)) throw new Error("REEL_AUDIO_FILE_MISSING");
  const outputPath = path.join(
    path.dirname(imagePath),
    `reel-${randomUUID()}.mp4`
  );

  console.log("\n🎬 IMAGE → REEL");
  console.log("--------------------------------");
  console.log("Input:", imagePath);
  console.log("Output:", outputPath);
  console.log("Duration:", duration, "seconds");

  await new Promise((resolve, reject) => {
    const command = ffmpeg().input(imagePath).inputOptions(["-loop 1"]);
    if (audioPath) {
      // Loop the supplied authorized recording if shorter than the video.
      command.input(audioPath).inputOptions(["-stream_loop -1"]);
    } else {
      command.input("anullsrc=channel_layout=stereo:sample_rate=44100").inputFormat("lavfi");
    }
    command
  .videoFilters([
    "scale=1080:1920:force_original_aspect_ratio=decrease:force_divisible_by=2",
    "pad=1080:1920:(ow-iw)/2:(oh-ih)/2",
    "setsar=1",
    "format=yuv420p",
  ])

  .outputOptions([
    `-t ${duration}`,
    "-r 30",
    "-c:v libx264",
    "-preset veryfast",
    "-pix_fmt yuv420p",
    "-map 0:v:0",
    "-map 1:a:0",
    "-c:a aac",
    "-b:a 128k",
    ...(audioPath ? ["-af volume=0.8,afade=t=out:st=" + Math.max(0,duration-1) + ":d=1"] : []),
    "-shortest",
    "-movflags +faststart",
  ])

      .on("start", (command) => {
        console.log(
          "\n🎥 FFmpeg started"
        );
        console.log(command);
      })

      .on("progress", (progress) => {
        if (progress.percent) {
          console.log(
            `Reel conversion: ${Math.round(
              progress.percent
            )}%`
          );
        }
      })

      .on("end", () => {
        console.log(
          "\n✅ Image converted to MP4"
        );
        resolve();
      })

      .on("error", (error) => {
        console.error(
          "\n❌ FFmpeg error:",
          error
        );
        reject(error);
      })

      .save(outputPath);
  });

  if (!fs.existsSync(outputPath)) {
    throw new Error(
      "REEL_FILE_WAS_NOT_CREATED"
    );
  }

  return {
    filePath: outputPath,
    fileName: path.basename(outputPath),
    mimeType: "video/mp4",
    duration,
  };
};

module.exports = {
  convertImageToReel,
};