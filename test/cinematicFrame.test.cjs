const {test}=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs/promises"),os=require("node:os"),path=require("node:path");
const {generateApprovedFrame,reviewFrame}=require("../src/services/cinematic/frameService");
const id="aaaaaaaaaaaaaaaaaaaaaaaa",cast=[{characterId:id,identityVersion:1,name:"Fictional king",description:"golden outfit",referenceFileId:"original",sheet:{approved:true,fileId:"sheet"}}],shot={shot:1,seconds:5,camera:"orbit",motion:"slow-motion",characterIds:[id],visual:"King turns",lighting:"Warm light"};
test("requires approved sheets and rejects drift before private upload",async()=>{
 let uploads=0,generated=0,accepted=false,cleaned=false;const temp=async fn=>{const dir=await fs.mkdtemp(path.join(os.tmpdir(),"cinematic-test-"));try{return await fn(dir);}finally{await fs.rm(dir,{recursive:true,force:true});cleaned=true;}};
 const dependencies={download:async({fileId})=>{assert.equal(fileId,"sheet");return Buffer.from("mock-reference")},moderateImage:async()=>{},moderateText:async()=>{},temp,generate:async({references,outputDirectory})=>{assert.equal(references.length,1);generated++;const file=path.join(outputDirectory,"image.png");await fs.writeFile(file,"mock-image");return{generatedPath:file}},review:async()=>({accepted,reason:"review"}),upload:async()=>{uploads++;return{fileId:"private"}}};
 const args={shot,cast,userId:"owner",storyId:"story",episode:1,dependencies};
 await assert.rejects(generateApprovedFrame({...args,cast:[{...cast[0],sheet:null}]}),/Approve/);assert.equal(generated,0);
 await assert.rejects(generateApprovedFrame(args),/retry manually/);assert.equal(uploads,0);assert.equal(cleaned,true);
 accepted=true;const res=await generateApprovedFrame(args);assert.equal(uploads,1);assert.equal(res.status,"REVIEW_REQUIRED");
});
test("vision response unknown or malformed fails closed",async()=>{
 const ref={characterId:id,name:"King",bytes:Buffer.from("mock"),mimeType:"image/png"},bytes=Buffer.from("mock");
 const client={responses:{create:async body=>{assert.equal(body.store,false);assert.equal(body.input[0].content.filter(x=>x.type==="input_image").length,2);return{output_text:JSON.stringify({characters:[{characterId:id,identityMatch:.96,appearanceDrift:false}]})}}}};
 assert.equal((await reviewFrame({references:[ref],bytes,client})).accepted,true);
 client.responses.create=async()=>({output_text:"not json"});assert.equal((await reviewFrame({references:[ref],bytes,client})).accepted,false);
});
