const Character = require("../models/Character");
const MAX_CHARACTERS = 4;
function normalizeCharacterIds(values) {
  if (!Array.isArray(values) || values.length > MAX_CHARACTERS) throw new Error("INVALID_CHARACTER_ID");
  const ids = values.map(value => String(value?._id || value || ""));
  if (ids.some(id => !/^[a-f0-9]{24}$/i.test(id)) || new Set(ids).size !== ids.length) throw new Error("INVALID_CHARACTER_ID");
  return ids;
}
function employeeCharacterIds(employee) {
  return normalizeCharacterIds(Array.isArray(employee?.characterIds) ? employee.characterIds : employee?.characterId ? [employee.characterId] : []);
}
async function loadOwnedCharacters({ ids, userId, session }) {
  ids = normalizeCharacterIds(ids);
  if (!ids.length) return [];
  const query = Character.find({ _id: { $in: ids }, userId, status: "active" });
  if (session) query.session(session);
  const rows = await query.lean();
  const map = new Map(rows.map(row => [String(row._id), row]));
  return ids.map(id => {
    const character = map.get(id);
    if (!character?.referenceImage?.driveFileId) throw new Error("CHARACTER_NOT_FOUND");
    return character;
  });
}
module.exports = { MAX_CHARACTERS, normalizeCharacterIds, employeeCharacterIds, loadOwnedCharacters };
