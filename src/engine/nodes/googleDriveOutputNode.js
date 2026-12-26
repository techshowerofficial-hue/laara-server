const { resolvePublishMode } = require("../../utils/publishMode");
const { normalizeMusicMood, selectReelMusic } = require("../../services/reelMusicService");
const { resolveImageMediaType, REEL_DURATION_SECONDS } = require("../../utils/imageOutputFormat");
const {
  uploadGeneratedImage,
  uploadGeneratedVideo,
} = require("../../services/googleDriveService");

const {
  convertImageToReel,
} = require("../../services/mediaConverterService");

const path = require("path");
const { normalizeInstagramPhoto } = require("../../services/instagramPhotoService");

const execute = async ({
  input,
  node,
  context,
}) => {
  if (!context?.userId) {
    throw new Error(
      "Google Drive Output: userId is missing"
    );
  }

  if (!context?.employeeId) {
    throw new Error(
      "Google Drive Output: employeeId is missing"
    );
  }

  const generatedPath =
    input?.generatedPath;

  if (!generatedPath) {
    throw new Error(
      "Google Drive Output: generated image path is missing"
    );
  }

  const employee =
    context?.employee || {};

  const employeeName =
    employee.name || "Employee";

  // PHOTO or REEL
  const mediaType = String(
    input?.mediaType ||
    node?.config?.mediaType ||
    resolveImageMediaType(employee)
  ).trim().toUpperCase();

  if (!["PHOTO", "REEL"].includes(mediaType)) {
    throw new Error(
      `Unsupported media type: ${mediaType}`
    );
  }

  const isReel =
    mediaType === "REEL";
  const publishMode = context.publishMode || resolvePublishMode(employee);
  const makePublic = publishMode === "auto";

  console.log("\n==================================");
  console.log("LAARA GOOGLE DRIVE OUTPUT");
  console.log("Media Type:", mediaType);
  console.log("Employee:", employeeName);
  console.log("Source:", generatedPath);
  console.log("==================================");

  let filePath =
    generatedPath;

  let fileName;
  let mimeType;
  let result;
  let selectedMusic = null;

  // ========================================
  // REEL: IMAGE -> MP4 -> DRIVE VIDEOS
  // ========================================

  if (isReel) {
    selectedMusic = !makePublic ? null : Object.prototype.hasOwnProperty.call(context, "reelMusic") ? context.reelMusic : selectReelMusic(normalizeMusicMood(employee.content?.musicMood), { outputDirectory: context.mediaDirectory });
    console.log(
      "[Laara] Converting image to MP4..."
    );

    const converted =
      await convertImageToReel({
        imagePath: generatedPath,
        duration: REEL_DURATION_SECONDS,
        audioPath: selectedMusic?.filePath,
      });

    filePath =
      converted.filePath;

    fileName =
      converted.fileName;

    mimeType =
      "video/mp4";

    console.log(
      "[Laara] MP4 created:",
      filePath
    );

    result =
      await uploadGeneratedVideo({
        userId: context.userId,

        employeeId:
          context.employeeId,

        employeeName,

        employeeType:
          employee.type || "IMAGE_REEL",

        employeeStorage:
          employee.storage || null,

        filePath,

        fileName,
        makePublic,
        mimeType,
      });
  }

  // ========================================
  // PHOTO: IMAGE -> DRIVE IMAGES
  // ========================================

  else {
    // Instagram accepts a compatible JPEG; retain the original generated file.
    filePath = await normalizeInstagramPhoto(generatedPath);
    const extension =
      path.extname(filePath).toLowerCase();

    mimeType =
      extension === ".jpg" ||
      extension === ".jpeg"
        ? "image/jpeg"
        : extension === ".webp"
        ? "image/webp"
        : "image/png";

    fileName =
      `image-${Date.now()}${extension || ".png"}`;

    result =
      await uploadGeneratedImage({
        userId: context.userId,

        employeeId:
          context.employeeId,

        employeeName,

        employeeType:
          employee.type || "IMAGE_REEL",

        employeeStorage:
          employee.storage || null,

        filePath,

        fileName,
        makePublic,
        mimeType,
      });
  }

  if (!result?.fileId || (makePublic && !result?.publicUrl)) {
    throw new Error(
      "Google Drive did not return a public media URL"
    );
  }

  let previewFileId;
  if (!makePublic && isReel) {
    const previewPath = await normalizeInstagramPhoto(generatedPath);
    const preview = await uploadGeneratedImage({userId:context.userId,employeeId:context.employeeId,employeeName,employeeType:employee.type || "IMAGE_REEL",employeeStorage:employee.storage || null,filePath:previewPath,fileName:`preview-${Date.now()}.jpg`,mimeType:"image/jpeg",makePublic:false});
    previewFileId = preview.fileId;
  }
  console.log("[Laara] Upload successful");
  console.log("Type:", mediaType);
  console.log("File:", result.fileName);
  console.log("MIME:", result.mimeType);
  console.log("Public URL:", result.publicUrl);

  // The Drive object, not a temporary server path, is the durable output.
  const { generatedPath: _temporaryPath, ...durableInput } = input;
  return {
    ...durableInput,

    mediaType,
    publishMode,
    previewFileId: previewFileId || null,
    ...(isReel ? { duration: REEL_DURATION_SECONDS, music: selectedMusic ? { mood: selectedMusic.mood, trackId: selectedMusic.id, title: selectedMusic.title } : { mood: "none" } } : {}),

    googleDrive: {
      success: true,

      fileId:
        result.fileId,

      fileName:
        result.fileName,

      mimeType:
        result.mimeType,

      folderId:
        result.folderId,

      createdTime:
        result.createdTime,

      webViewLink:
        result.webViewLink,

      publicUrl:
        result.publicUrl,
    },

    driveFileId:
      result.fileId,
    url: result.publicUrl || null,

    mediaUrl:
      result.publicUrl,

    // Keep compatibility with existing consumers.
    imageUrl:
      mediaType === "PHOTO"
        ? result.publicUrl
        : undefined,

    videoUrl:
      mediaType === "REEL"
        ? result.publicUrl
        : undefined,
  };
};

module.exports = {
  execute,
};