const {
  resolveMappings,
} = require("../../utils/dataMapper");

const Connection =
  require("../../models/Connection");

const sleep = (ms) =>
  new Promise((resolve) => setTimeout(resolve, ms));

const execute = async ({
  input,
  node,
  context,
}) => {
  const config = node?.config || {};

  const userId = context?.userId;
  const employeeId = context?.employeeId;
  const executionId = context?.executionId;

  // ========================================
  // VALIDATE CONTEXT
  // ========================================

  if (!userId) {
    throw new Error(
      "Instagram node requires authenticated user context"
    );
  }

  if (!employeeId) {
    throw new Error(
      "Instagram node requires employee context"
    );
  }

  // ========================================
  // INSTAGRAM CONNECTION
  // ========================================

  const connectionId =
    config.connectionId ||
    config.instagramConnectionId;

  if (!connectionId) {
    throw new Error(
      "Instagram connection is required"
    );
  }

  const connection =
    await Connection.findOne({
      _id: connectionId,
      userId,
      platform: "INSTAGRAM",
    }).select("+accessToken +refreshToken");

  if (!connection) {
    throw new Error(
      "Instagram connection not found"
    );
  }

  if (connection.status !== "CONNECTED") {
    throw new Error(
      `Instagram connection is ${String(
        connection.status || "UNKNOWN"
      ).toLowerCase()}`
    );
  }

  const accessToken =
    connection.accessToken;

  if (!accessToken) {
    throw new Error(
      "Instagram access token not found"
    );
  }

  const igUserId =
    connection.accountId;

  if (!igUserId) {
    throw new Error(
      "Instagram account ID not found"
    );
  }

  // ========================================
  // MEDIA TYPE
  // ========================================

  const mediaType = String(
    input?.mediaType ||
    config.mediaType ||
    "PHOTO"
  )
    .trim()
    .toUpperCase();

  if (!["PHOTO", "REEL"].includes(mediaType)) {
    throw new Error(
      `Unsupported Instagram media type: ${mediaType}`
    );
  }

  // ========================================
  // MEDIA URL
  // ========================================

  let mediaUrl;

  if (mediaType === "REEL") {
    mediaUrl =
      input?.videoUrl ||
      input?.mediaUrl ||
      input?.googleDrive?.publicUrl ||
      resolveMappings(
        config.videoUrl ||
          config.mediaUrl ||
          "",
        input
      );
  } else {
    mediaUrl =
      input?.imageUrl ||
      input?.mediaUrl ||
      input?.googleDrive?.publicUrl ||
      resolveMappings(
        config.imageUrl ||
          config.mediaUrl ||
          "",
        input
      );
  }

  if (
    typeof mediaUrl !== "string" ||
    !mediaUrl.trim()
  ) {
    throw new Error(
      `Instagram ${mediaType} URL is missing`
    );
  }

  mediaUrl = mediaUrl.trim();

  if (!/^https:\/\//i.test(mediaUrl)) {
    throw new Error(
      "Instagram media URL must use HTTPS"
    );
  }

  // ========================================
  // CAPTION
  // ========================================

  const caption =
    input?.caption ||
    resolveMappings(
      config.caption || "",
      input
    ) ||
    "";

  // ========================================
  // HASHTAGS
  // ========================================

  const hashtags =
    Array.isArray(input?.hashtags)
      ? input.hashtags.join(" ")
      : input?.hashtags ||
        resolveMappings(
          config.hashtags || "",
          input
        ) ||
        "";

  const finalCaption = [
    caption,
    hashtags,
  ]
    .filter(Boolean)
    .join("\n\n");

  // ========================================
  // GRAPH API
  // ========================================

  const API_VERSION = "v23.0";

  const baseUrl =
    `https://graph.instagram.com/${API_VERSION}`;

  console.log("========================================");
  console.log("INSTAGRAM PUBLISH");
  console.log("Media Type:", mediaType);
  console.log("User:", String(userId));
  console.log("Employee:", String(employeeId));
  console.log("Execution:", executionId);
  console.log("Instagram:", connection.username || igUserId);
  console.log("========================================");

  // ========================================
  // CREATE MEDIA CONTAINER
  // ========================================

  const containerParams =
    new URLSearchParams();

  if (mediaType === "REEL") {
    containerParams.append(
      "media_type",
      "REELS"
    );

    containerParams.append(
      "video_url",
      mediaUrl
    );
  } else {
    containerParams.append(
      "image_url",
      mediaUrl
    );
  }

  if (config.aiGenerated === true) containerParams.append("is_ai_generated", "true");

  if (finalCaption) {
    containerParams.append(
      "caption",
      finalCaption
    );
  }

  containerParams.append(
    "access_token",
    accessToken
  );

  const containerResponse =
    await fetch(
      `${baseUrl}/${igUserId}/media`,
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
        body: containerParams.toString(),
      }
    );

  const containerData =
    await containerResponse.json();

  if (
    !containerResponse.ok ||
    !containerData?.id
  ) {
    console.error(
      "[Instagram] Container creation failed:",
      containerData?.error?.message ||
        "Unknown API error"
    );

    throw new Error(
      containerData?.error?.message ||
      "Instagram media container creation failed"
    );
  }

  const creationId =
    containerData.id;

  console.log(
    "[Instagram] Container created:",
    creationId
  );

  // ========================================
  // WAIT FOR MEDIA PROCESSING
  // ========================================

  let containerStatus = "";

  const maxAttempts = 30;

  for (
    let attempt = 1;
    attempt <= maxAttempts;
    attempt++
  ) {
    await sleep(2000);

    const statusUrl =
      new URL(
        `${baseUrl}/${creationId}`
      );

    statusUrl.searchParams.set(
      "fields",
      "status_code,status"
    );

    statusUrl.searchParams.set(
      "access_token",
      accessToken
    );

    const statusResponse =
      await fetch(statusUrl.toString());

    const statusData =
      await statusResponse.json();

    if (!statusResponse.ok) {
      throw new Error(
        statusData?.error?.message ||
        "Unable to check Instagram media processing status"
      );
    }

    containerStatus =
      statusData.status_code || "";

    console.log(
      `[Instagram] Processing ${attempt}/${maxAttempts}:`,
      containerStatus || "WAITING"
    );

    if (containerStatus === "FINISHED") {
      break;
    }

    if (
      containerStatus === "ERROR" ||
      containerStatus === "EXPIRED"
    ) {
      throw new Error(
        `Instagram media processing failed: ${
          statusData.status || containerStatus
        }`
      );
    }
  }

  if (containerStatus !== "FINISHED") {
    throw new Error(
      "Instagram media processing timed out. Container is not ready to publish."
    );
  }

  // ========================================
  // PUBLISH MEDIA
  // ========================================

  const publishParams =
    new URLSearchParams();

  publishParams.append(
    "creation_id",
    creationId
  );

  publishParams.append(
    "access_token",
    accessToken
  );

  const publishResponse =
    await fetch(
      `${baseUrl}/${igUserId}/media_publish`,
      {
        method: "POST",
        headers: {
          "Content-Type":
            "application/x-www-form-urlencoded",
        },
        body: publishParams.toString(),
      }
    );

  const publishData =
    await publishResponse.json();

  if (
    !publishResponse.ok ||
    !publishData?.id
  ) {
    console.error(
      "[Instagram] Publishing failed:",
      publishData?.error?.message ||
        "Unknown API error"
    );

    throw new Error(
      publishData?.error?.message ||
      "Instagram media publish failed"
    );
  }

  console.log(
    "[Instagram] Published successfully:",
    publishData.id
  );

  // ========================================
  // OUTPUT
  // ========================================

  return {
    success: true,

    platform: "instagram",

    mediaType,

    connectionId:
      connection._id.toString(),

    instagramUserId: igUserId,

    username:
      connection.username || "",

    mediaId: publishData.id,

    creationId,

    mediaUrl,

    imageUrl:
      mediaType === "PHOTO"
        ? mediaUrl
        : undefined,

    videoUrl:
      mediaType === "REEL"
        ? mediaUrl
        : undefined,

    caption,

    hashtags,

    finalCaption,
  };
};

module.exports = {
  execute,
};