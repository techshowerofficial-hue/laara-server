const Character = require("../models/Character");
const mongoose = require("mongoose");
const Employee = require("../models/Employee");
const Story = require("../models/CinematicStory");
async function validScope(userId, type, id) {
  if (!type && !id) return true;
  if (!mongoose.isValidObjectId(id)) return false;
  if(type==="employee") return !!await Employee.exists({_id:id,userId,status:{$ne:"CANCELLED"}});
  if(type==="project") return !!await Story.exists({_id:id,userId});
  return false;
}
// Locked stories retain their original identity and reference images.
async function usage(userId,id) {
  const [stories,employees]=await Promise.all([
    Story.find({userId,"cast.characterId":String(id)}).select("cast episodes draft busy revision").lean(),
    Employee.find({userId,$or:[{characterIds:id},{characterId:id}]}).select("name characterIds characterId").lean()
  ]);
  return {stories,employees};
}
const sharedOrLocked=({stories,employees})=>stories.length+employees.length>1||stories.some(s=>s.busy||s.draft||s.episodes?.length);

const {
  uploadCharacterToLibrary,
  downloadCharacterReference,
} = require("../services/googleDriveService");
// ============================================================
// CREATE CHARACTER
// ============================================================

const createCharacter = async (req, res) => {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const {
      name,
      description = "",
    } = req.body;

    const scopeType=req.body.scopeType||null,scopeId=req.body.scopeId||null;
    if(!await validScope(userId,scopeType,scopeId))return res.status(400).json({success:false,message:"Character folder unavailable."});
    if (!name || !name.trim()) {
      return res.status(400).json({
        success: false,
        message: "Character name is required",
      });
    }

    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: "Reference image is required",
      });
    }

    // --------------------------------------------------------
    // 1. CREATE CHARACTER ID FIRST
    // --------------------------------------------------------

    const character =
      new Character({
        userId,scopeType,scopeId,

        name: name.trim(),

        description:
          description?.trim() || "",

        referenceImage: {
          name:
            req.file.originalname,

          driveFileId: null,

          driveFolderId: null,

          mimeType:
            req.file.mimetype,
        },
      });

    await character.save();

    // --------------------------------------------------------
    // 2. UPLOAD IMAGE TO GOOGLE DRIVE
    // --------------------------------------------------------

    try {
      const driveFile =
        await uploadCharacterToLibrary({
          userId,

          characterId:
            character._id,

          characterName:
            character.name,

          fileName:
            req.file.originalname,

          buffer:
            req.file.buffer,

          mimeType:
            req.file.mimetype,
        });

      // ------------------------------------------------------
      // 3. SAVE DRIVE DETAILS
      // ------------------------------------------------------

      character.referenceImage.driveFileId =
        driveFile.fileId;

      character.referenceImage.driveFolderId =
        driveFile.folderId;

      character.referenceImage.mimeType =
        driveFile.mimeType;

      await character.save();

    } catch (driveError) {
      // Character bana tha but Drive upload fail hua
      // Isliye incomplete character nahi rakhenge.

      await Character.findByIdAndDelete(
        character._id
      );

      console.error(
        "Character Drive upload error:",
        driveError
      );

      return res.status(500).json({
        success: false,
        message:
          "Unable to upload character reference to Google Drive",
      });
    }

    // --------------------------------------------------------
    // RESPONSE
    // --------------------------------------------------------

    return res.status(201).json({
      success: true,

      character: {
        id: character._id,
        scopeType:character.scopeType,scopeId:character.scopeId,

        name:
          character.name,

        description:
          character.description,

        referenceImage: {
          name:
            character.referenceImage.name,

          driveFileId:
            character.referenceImage.driveFileId,

          driveFolderId:
            character.referenceImage.driveFolderId,

          mimeType:
            character.referenceImage.mimeType,
        },

        status:
          character.status,

        createdAt:
          character.createdAt,
      },
    });

  } catch (error) {
    console.error(
      "Create character error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to create character",
    });
  }
};


// ============================================================
// GET CHARACTERS
// ============================================================

const getCharacters = async (
  req,
  res
) => {
  try {
    const userId =
      req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const characters =
      await Character.find({
        userId,
        status: "active",
      })
        .select(
          "_id scopeType scopeId sheet.name sheet.approved sheet.fileId sheet.referenceFileId sheetGenerating name description referenceImage.name referenceImage.driveFileId referenceImage.driveFolderId referenceImage.mimeType status createdAt updatedAt"
        )
        .sort({
          createdAt: -1,
        });

    return res.json({
      success: true,
      characters,
    });

  } catch (error) {
    console.error(
      "Get characters error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to fetch characters",
    });
  }
};


// ============================================================
// GET CHARACTER BY ID
// ============================================================

const getCharacterById = async (
  req,
  res
) => {
  try {
    const userId =
      req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const character =
      await Character.findOne({
        _id: req.params.id,
        userId,
        status: "active",
      }).select(
        "_id scopeType scopeId sheet.name sheet.approved sheet.fileId sheet.referenceFileId sheetGenerating name description referenceImage.name referenceImage.driveFileId referenceImage.driveFolderId referenceImage.mimeType status createdAt updatedAt"
      );

    if (!character) {
      return res.status(404).json({
        success: false,
        message:
          "Character not found",
      });
    }

    return res.json({
      success: true,
      character,
    });

  } catch (error) {
    console.error(
      "Get character error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to fetch character",
    });
  }
};


// ============================================================
// UPDATE CHARACTER
// ============================================================

const updateCharacter = async (
  req,
  res
) => {
  try {
    const userId =
      req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const character =
      await Character.findOne({
        _id: req.params.id,
        userId,
        status: "active",
      });

    if (!character) {
      return res.status(404).json({
        success: false,
        message:
          "Character not found",
      });
    }

    if (
      req.body.name !== undefined
    ) {
      if (!req.body.name.trim()) {
        return res.status(400).json({
          success: false,
          message:
            "Character name is required",
        });
      }

      character.name =
        req.body.name.trim();
    }

    if (
      req.body.description !==
      undefined
    ) {
      character.description =
        req.body.description.trim();
    }

    const related=await usage(userId,character._id);
    if(character.sheetGenerating||sharedOrLocked(related))return res.status(409).json({success:false,message:"This character is shared or has a saved storyboard. Its locked identity cannot be changed."});
    if(req.file){
      const file=await uploadCharacterToLibrary({userId,characterId:character._id,characterName:character.name,fileName:req.file.originalname,buffer:req.file.buffer,mimeType:req.file.mimetype});
      character.referenceImage={name:req.file.originalname,driveFileId:file.fileId,driveFolderId:file.folderId,mimeType:file.mimeType};
      character.sheet=null;
    }
    for(const story of related.stories){
      if(story.cast.some(c=>c.characterId!==String(character._id)&&c.name.toLowerCase()===character.name.toLowerCase()))return res.status(400).json({success:false,message:"Character name already exists in project."});
      const fields={"cast.$.name":character.name,"cast.$.description":character.description};
      if(req.file)Object.assign(fields,{"cast.$.referenceFileId":character.referenceImage.driveFileId,"cast.$.referenceMimeType":character.referenceImage.mimeType,"cast.$.sheet":null});
      const changed=await Story.updateOne({_id:story._id,userId,busy:false,draft:null,revision:story.revision,"cast.characterId":String(character._id)},{$set:fields,$inc:{revision:1}});
      if(!changed.modifiedCount)return res.status(409).json({success:false,message:"Project changed; reopen it."});
    }
    await character.save();

    return res.json({
      success: true,
      character,
    });

  } catch (error) {
    console.error(
      "Update character error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to update character",
    });
  }
};


// ============================================================
// DELETE CHARACTER
// ============================================================

const deleteCharacter = async (
  req,
  res
) => {
  try {
    const userId =
      req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const character =
      await Character.findOne({
        _id: req.params.id,
        userId,
        status: "active",
      });

    if (!character) {
      return res.status(404).json({
        success: false,
        message:
          "Character not found",
      });
    }

    const related=await usage(userId,character._id);
    if(character.sheetGenerating||sharedOrLocked(related))return res.status(409).json({success:false,message:"This character is shared or used in a saved storyboard. Keep its reference to protect existing work."});
    for(const story of related.stories){
      const changed=await Story.updateOne({_id:story._id,userId,busy:false,draft:null,revision:story.revision},{$pull:{cast:{characterId:String(character._id)}},$inc:{revision:1}});
      if(!changed.modifiedCount)return res.status(409).json({success:false,message:"Project changed; reopen it."});
    }
    for(const employee of related.employees){
      const remaining=(employee.characterIds?.length?employee.characterIds:[employee.characterId]).filter(x=>x&&String(x)!==String(character._id));
      await Employee.updateOne({_id:employee._id,userId},{$set:{characterIds:remaining,characterId:remaining[0]||null}});
    }
    character.status =
      "inactive";

    await character.save();

    return res.json({
      success: true,
      message:
        "Character deleted successfully",
    });

  } catch (error) {
    console.error(
      "Delete character error:",
      error
    );

    return res.status(500).json({
      success: false,
      message:
        "Unable to delete character",
    });
  }
};

const getCharacterReferenceImage = async (req, res) => {
  try {
    const userId = req.user?.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized",
      });
    }

    const character = await Character.findOne({
      _id: req.params.id,
      userId,
      status: "active",
    });

    if (!character) {
      return res.status(404).json({
        success: false,
        message: "Character not found",
      });
    }

    const fileId = character.referenceImage?.driveFileId;

    if (!fileId) {
      return res.status(404).json({
        success: false,
        message: "Character reference image not found",
      });
    }

    const imageBuffer = await downloadCharacterReference({
      userId,
      fileId,
    });

    const mimeType =
      character.referenceImage?.mimeType || "image/jpeg";

    const base64 = imageBuffer.toString("base64");

    const image = `data:${mimeType};base64,${base64}`;

    return res.json({
      success: true,
      image,
    });
  } catch (error) {
    console.error("Get character reference image error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to load character reference image",
    });
  }
};
// ============================================================
// EXPORTS
// ============================================================

module.exports = {
  createCharacter,
  getCharacters,
  getCharacterById,
  updateCharacter,
  deleteCharacter,

  getCharacterReferenceImage,
};