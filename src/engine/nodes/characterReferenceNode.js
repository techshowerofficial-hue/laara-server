const Employee = require("../../models/Employee");
const { employeeCharacterIds, loadOwnedCharacters } = require("../../utils/characterSelection");
const { downloadCharacterReference } = require("../../services/googleDriveService");
const execute = async ({ input, context }) => {
  if (!context?.userId || !context?.employeeId) throw new Error("Character Reference: authenticated employee context is required");
  const employee = context.employee || await Employee.findOne({ _id: context.employeeId, userId: context.userId }).lean();
  if (!employee) throw new Error("Character Reference: Employee not found");
  const ids = employeeCharacterIds(employee);
  const characters = await loadOwnedCharacters({ ids, userId: context.userId });
  const references = [];
  for (const character of characters) {
    const mimeType = character.referenceImage.mimeType || "image/jpeg";
    if (!["image/jpeg","image/png","image/webp"].includes(mimeType)) throw new Error("Unsupported character reference image format");
    const bytes = await downloadCharacterReference({ userId: context.userId, fileId: character.referenceImage.driveFileId });
    if (!Buffer.isBuffer(bytes) || bytes.length === 0 || bytes.length > 20*1024*1024) throw new Error("Invalid character reference image");
    references.push({ id: String(character._id), name: character.name, description: character.description || "", mimeType, bytes });
  }
  context.characterReferences = references;
  const metadata = references.map(({id,name,description}) => ({id,name,description}));
  const { characterReference, characterReferences, character, ...rest } = input || {};
  return { ...rest, characters: metadata, characterReference: { enabled: metadata.length > 0, count: metadata.length, names: metadata.map(item=>item.name) } };
};
module.exports = { execute };
