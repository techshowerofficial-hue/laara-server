const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const keys = ["harassment","harassment/threatening","hate","hate/threatening","illicit","illicit/violent","self-harm","self-harm/instructions","self-harm/intent","sexual","sexual/minors","violence","violence/graphic"];
const clean = () => ({results:[{flagged:false,categories:Object.fromEntries(keys.map(k=>[k,false]))}]});
const blocked = () => ({results:[{flagged:true,categories:{sexual:true}}]});
const fakeImage = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9WbX0AAAAASUVORK5CYII=","base64");
let checks = [], imageCalls = 0, textCalls = 0, verdicts = [];
const openaiModule = require.resolve("openai");
class FakeOpenAI {
  constructor() {
    this.moderations = {create: async req => {
      checks.push(req);
      const next = verdicts.shift();
      if (next instanceof Error) throw next;
      return next || clean();
    }};
    this.images = {generate: async () => { imageCalls++; return {data:[{b64_json:fakeImage.toString("base64")}]}; }};
    this.responses = {create: async () => { textCalls++; return {output_text:'{"caption":"hello","hashtags":["#test"]}'}; }};
  }
}
require.cache[openaiModule]={id:openaiModule,filename:openaiModule,loaded:true,exports:FakeOpenAI};
process.env.OPENAI_API_KEY="test-key-only";
const {moderateText, moderateImage}=require("../src/services/ai/moderationService");
const {generateImage}=require("../src/services/ai/imageGenerationService");
const {createTemporaryMediaDirectory,cleanupTemporaryMediaDirectory}=require("../src/services/temporaryMediaService");
const caption=require("../src/engine/nodes/captionHashtagNode");
const code = code => error => error.code === code;
(async()=>{
  await moderateText("safe prompt");
  assert.equal(checks.at(-1).model,"omni-moderation-latest");
  await moderateImage(fakeImage,"image/png");
  assert.equal(checks.at(-1).input[0].type,"image_url");
  assert.match(checks.at(-1).input[0].image_url.url,/^data:image\/png;base64,/);
  verdicts=[blocked()];
  await assert.rejects(moderateText("test"),code("CONTENT_BLOCKED"));
  verdicts=[{results:[{flagged:false,categories:{sexual:true}}]}];
  await assert.rejects(moderateText("test"),code("CONTENT_BLOCKED"));
  for (const result of [new Error("offline"),{}, {results:[]}, {results:[{flagged:false,categories:{}}]}]) {
    verdicts=[result];
    await assert.rejects(moderateText("test"),code("MODERATION_UNAVAILABLE"));
  }
  const old=process.cwd(), tmp=fs.mkdtempSync(path.join(os.tmpdir(),"laara-safety-test-"));
  process.chdir(tmp);
  const outputDirectory=createTemporaryMediaDirectory();
  try {
    verdicts=[blocked()];
    await assert.rejects(generateImage({prompt:"test",outputDirectory}),code("CONTENT_BLOCKED"));
    assert.equal(imageCalls,0);
    verdicts=[new Error("offline")];
    await assert.rejects(generateImage({prompt:"test",outputDirectory}),code("MODERATION_UNAVAILABLE"));
    assert.equal(imageCalls,0);
    verdicts=[clean(),blocked()];
    await assert.rejects(generateImage({prompt:"test",outputDirectory}),code("CONTENT_BLOCKED"));
    assert.equal(imageCalls,1);
    assert.equal(fs.existsSync("generated"),false);
    verdicts=[clean(),new Error("offline")];
    await assert.rejects(generateImage({prompt:"test",outputDirectory}),code("MODERATION_UNAVAILABLE"));
    assert.equal(fs.existsSync("generated"),false);
    verdicts=[clean(),clean()];
    const output=await generateImage({prompt:"safe scene",outputDirectory});
    assert.ok(fs.existsSync(output.generatedPath));
    verdicts=[blocked()];
    await assert.rejects(caption.execute({input:{imagePrompt:"safe scene"},node:{},context:{userId:"owner",employeeId:"employee"}}),code("CONTENT_BLOCKED"));
    verdicts=[new Error("offline")];
    await assert.rejects(caption.execute({input:{imagePrompt:"safe scene"},node:{},context:{userId:"owner",employeeId:"employee"}}),code("MODERATION_UNAVAILABLE"));
    verdicts=[clean()];
    const c=await caption.execute({input:{imagePrompt:"safe scene"},node:{},context:{userId:"owner",employeeId:"employee"}});
    assert.equal(c.caption,"hello");
    assert.equal(textCalls,3);
  } finally {
    await cleanupTemporaryMediaDirectory(outputDirectory);
    process.chdir(old);
    if (fs.existsSync(path.join(tmp,"generated"))) {
      for (const file of fs.readdirSync(path.join(tmp,"generated"))) fs.unlinkSync(path.join(tmp,"generated",file));
      fs.rmdirSync(path.join(tmp,"generated"));
    }
    fs.rmdirSync(tmp);
  }
  console.log("PASS: moderation request shapes, blocked, inconsistent, unavailable, and malformed verdicts; no paid image call for unsafe prompts; no file saved for blocked/unavailable image result; caption/hashtag gate succeeds or fails closed.");
})().catch(e=>{console.error(e);process.exitCode=1;});
