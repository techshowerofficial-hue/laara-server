const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.resolve(__dirname,'../src');
const stub=(p,exports)=>{const f=require.resolve(path.join(root,p));require.cache[f]={id:f,filename:f,loaded:true,exports};};
const girl='111111111111111111111111',boy='222222222222222222222222',other='333333333333333333333333',userId='owner';
const fakePng=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO9WbX0AAAAASUVORK5CYII=','base64');
const rows=[{_id:boy,name:'Boy',description:'Blue hair',referenceImage:{driveFileId:'boy-file',mimeType:'image/png'}},{_id:girl,name:'Girl',description:'Red bow',referenceImage:{driveFileId:'girl-file',mimeType:'image/png'}}];
let queries=[],downloads=[],apiCalls=[],textCalls=[];
stub('models/Character',{find(q){queries.push(q);return{session(){return this},lean:async()=>rows.filter(r=>q._id.$in.includes(r._id))}}});
stub('models/Employee',{});
stub('services/googleDriveService',{downloadCharacterReference:async x=>{downloads.push(x);return fakePng}});
stub('services/ai/openaiService',{generateText:async x=>{textCalls.push(x);return {text:'Girl and Boy sharing cookies; distinct thought bubbles'}}});
const openaiPath=require.resolve('openai'),toFile=require('openai').toFile;
class FakeOpenAI{constructor(){this.moderations={create:async()=>({results:[{flagged:false,categories:Object.fromEntries(["harassment","harassment/threatening","hate","hate/threatening","illicit","illicit/violent","self-harm","self-harm/instructions","self-harm/intent","sexual","sexual/minors","violence","violence/graphic"].map(k=>[k,false]))}]})};this.images={edit:async x=>{apiCalls.push({type:'edit',x});return{data:[{b64_json:fakePng.toString('base64')}]}},generate:async x=>{apiCalls.push({type:'generate',x});return{data:[{b64_json:fakePng.toString('base64')}]}}}}}
FakeOpenAI.toFile=toFile;require.cache[openaiPath]={id:openaiPath,filename:openaiPath,loaded:true,exports:FakeOpenAI};
process.env.OPENAI_API_KEY='test-key-only';process.env.OPENAI_IMAGE_MODEL='gpt-image-2';
const selection=require('../src/utils/characterSelection'),reference=require('../src/engine/nodes/characterReferenceNode'),prompt=require('../src/engine/nodes/promptGeneratorNode'),image=require('../src/engine/nodes/imageGeneratorNode');
(async()=>{
 const employee={_id:'employee',name:'QA',description:'Business poster for Example Studio',instructions:{customInstructions:'Display https://example.test/Studio and offer 25% exactly.'},characterIds:[girl,boy],characterId:girl,type:'image_reel'};
 assert.deepEqual(selection.employeeCharacterIds(employee),[girl,boy]);
 assert.deepEqual(selection.employeeCharacterIds({characterId:girl}),[girl]);
 assert.deepEqual(selection.employeeCharacterIds({characterIds:[],characterId:girl}),[]);
 assert.throws(()=>selection.normalizeCharacterIds([girl,girl]),/INVALID_CHARACTER_ID/);
 assert.throws(()=>selection.normalizeCharacterIds([girl,'not-id']),/INVALID_CHARACTER_ID/);
 await assert.rejects(selection.loadOwnedCharacters({ids:[other],userId}),/CHARACTER_NOT_FOUND/);
 const context={userId,employeeId:'employee',employee};
 const p=await prompt.execute({input:{mediaType:'REEL',characterEnabled:false},node:{config:{}},context});
 assert.match(p.imagePrompt,/ORIGINAL USER REQUIREMENTS/);assert.ok(p.imagePrompt.includes('https://example.test/Studio'));assert.ok(p.imagePrompt.includes('25%'));assert.ok(p.imagePrompt.includes('Example Studio'));assert.match(textCalls[0].systemPrompt,/Copy each literal string EXACTLY/);
 assert.match(textCalls[0].systemPrompt,/Girl/);assert.match(textCalls[0].systemPrompt,/Boy/);assert.match(textCalls[0].userPrompt,/EVERY selected/);
 const r=await reference.execute({input:p,context});
 assert.deepEqual(r.characterReference.names,['Girl','Boy']);assert.equal(r.characterReference.count,2);
 assert.deepEqual(downloads.map(d=>d.fileId),['girl-file','boy-file']);assert.ok(downloads.every(d=>d.userId===userId));
 assert.ok(queries.every(q=>q.userId===userId&&q.status==='active'));
 assert.ok(!JSON.stringify(r).includes(fakePng.toString('base64')));assert.equal(context.characterReferences.length,2);
 const {createTemporaryMediaDirectory,cleanupTemporaryMediaDirectory}=require("../src/services/temporaryMediaService");
 const mediaDirectory=createTemporaryMediaDirectory(); context.mediaDirectory=mediaDirectory;
 const cwd=process.cwd(),temp=fs.mkdtempSync(path.join(os.tmpdir(),'laara-character-test-'));process.chdir(temp);
 try {
 const out=await image.execute({input:r,node:{config:{size:'1024x1536'}},context});
 assert.equal(apiCalls[0].type,'edit');assert.equal(apiCalls[0].x.image.length,2);
 assert.deepEqual(apiCalls[0].x.image.map(f=>f.name),['character-1.png','character-2.png']);
 assert.deepEqual(Buffer.from(await apiCalls[0].x.image[0].arrayBuffer()),fakePng);
 assert.match(apiCalls[0].x.prompt,/Reference 1:.*Girl/);assert.match(apiCalls[0].x.prompt,/Reference 2:.*Boy/);assert.ok(fs.existsSync(out.generatedPath));
 await assert.rejects(image.execute({input:r,context:{userId,employeeId:'employee'},node:{}}),/references missing/);
 const noRefContext={userId,mediaDirectory,employeeId:'employee',employee:{...employee,characterIds:[],characterId:null}};
 const n=await reference.execute({input:{imagePrompt:'neutral scene'},context:noRefContext});
 await image.execute({input:n,context:noRefContext,node:{}});
 assert.equal(apiCalls.at(-1).type,'generate');
 console.log('PASS: ownership, legacy/clear selection, ordered named references, private buffers, real SDK multipart files, text-only fallback, missing references fail closed.');
 }finally{await cleanupTemporaryMediaDirectory(mediaDirectory);process.chdir(cwd);fs.rmdirSync(temp)}
})().catch(e=>{console.error(e);process.exitCode=1});

