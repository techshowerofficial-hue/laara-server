const fs = require("fs");
const path = require("path");
const { randomInt } = require("crypto");
const { provisionOriginalCue } = require("./originalReelMusic");
// Deployment can point to a separately provisioned, private authorised music library.
const MUSIC_ROOT = process.env.LAARA_REEL_MUSIC_ROOT ? path.resolve(process.env.LAARA_REEL_MUSIC_ROOT) : path.resolve(__dirname, "../../assets/reel-music");
const AUDIO_EXTENSIONS = new Set([".mp3", ".wav", ".m4a", ".aac", ".ogg", ".flac"]);
function normalizeMusicMood(value = "none") {
  const mood = String(value ?? "none").trim().toLowerCase();
  if (mood !== "none" && mood !== "cute") throw new Error("INVALID_MUSIC_MOOD");
  return mood;
}
// Only reviewed, locally provided assets with explicit publication rights are eligible.
function eligibleTracks(mood, libraryRoot = MUSIC_ROOT) {
  mood = normalizeMusicMood(mood);
  if (mood === "none" || !fs.existsSync(libraryRoot)) return [];
  const root = fs.realpathSync(libraryRoot);
  const catalogPath = path.join(root, "catalog.json");
  if (!fs.existsSync(catalogPath)) return [];
  const catalog = JSON.parse(fs.readFileSync(catalogPath, "utf8"));
  const ids = new Set();
  return (Array.isArray(catalog.tracks) ? catalog.tracks : []).flatMap(track => {
    if (!track || track.mood !== mood || track.enabled !== true || track.rightsConfirmed !== true || !track.id || !track.title || !track.license || ids.has(track.id) || typeof track.file !== "string" || !AUDIO_EXTENSIONS.has(path.extname(track.file).toLowerCase())) return [];
    const candidate = path.resolve(root, track.file);
    if (!candidate.startsWith(root + path.sep) || !fs.existsSync(candidate)) return [];
    const real = fs.realpathSync(candidate);
    if (!real.startsWith(root + path.sep) || !fs.statSync(real).isFile()) return [];
    ids.add(track.id);
    return [{ id: track.id, title: track.title, mood, filePath: real }];
  });
}
function selectReelMusic(mood, { libraryRoot = MUSIC_ROOT, choose = randomInt, outputDirectory } = {}) {
  mood = normalizeMusicMood(mood);
  if (mood === "none") return null;
  const tracks = eligibleTracks(mood, libraryRoot);
  if (!tracks.length) {
    // Production does not carry private recordings. Generate a fresh original instrumental cue in the current execution workspace.
    if (!outputDirectory) throw new Error("CUTE_MUSIC_LIBRARY_EMPTY: Add authorized audio tracks or select No music");
    return provisionOriginalCue(outputDirectory, choose);
  }
  return tracks[choose(tracks.length)];
}
module.exports = { normalizeMusicMood, eligibleTracks, selectReelMusic };
