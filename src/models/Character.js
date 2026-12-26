const mongoose = require("mongoose");

const characterSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },

    scopeType: { type: String, enum: ['project','employee'], default: null },
    scopeId: { type: mongoose.Schema.Types.ObjectId, default: null, index: true },

    name: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      default: "",
      trim: true,
    },

    referenceImage: {
      name: {
        type: String,
        required: true,
      },

      driveFileId: {
        type: String,
        default: null,
      },

      driveFolderId: {
        type: String,
        default: null,
      },

      mimeType: {
        type: String,
        default: "image/jpeg",
      },
    },

    sheet: { type: mongoose.Schema.Types.Mixed, default: null },
    sheetGenerating: { type: Boolean, default: false },
    status: {
      type: String,
      enum: ["active", "inactive"],
      default: "active",
    },
  },
  {
    timestamps: true,
  }
);

module.exports =
  mongoose.model("Character", characterSchema);