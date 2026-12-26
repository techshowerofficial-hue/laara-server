const {test}=require("node:test"),assert=require("node:assert/strict");
const U="aaaaaaaaaaaaaaaaaaaaaaaa",P="bbbbbbbbbbbbbbbbbbbbbbbb",E="cccccccccccccccccccccccc",C="dddddddddddddddddddddddd";
let saved,stories=[],employees=[],uploads=0;
const chain=x=>({select:()=>chain(x),lean:async()=>x,sort:async()=>x});
class Character{constructor(data){Object.assign(this,data,{_id:C,status:"active",createdAt:new Date()});}async save(){saved=this;}static async findOne(q){return q.userId===U&&saved?.status==="active"?saved:null;}static async findByIdAndDelete(){saved=null;}}
const mock=(path,exports)=>{const id=require.resolve(path);require.cache[id]={id,filename:id,loaded:true,exports};};
mock("../src/models/Character",Character);
mock("../src/models/Employee",{exists:async q=>q.userId===U&&q._id===E,find:()=>chain(employees),updateOne:async()=>({modifiedCount:1})});
mock("../src/models/CinematicStory",{exists:async q=>q.userId===U&&q._id===P,find:()=>chain(stories),updateOne:async()=>({modifiedCount:1})});
mock("../src/services/googleDriveService",{uploadCharacterToLibrary:async()=>{uploads++;return {fileId:"private-file",folderId:"private-folder",mimeType:"image/png"}},downloadCharacterReference:async()=>Buffer.from("private")});
const ctrl=require("../src/controllers/characterController");
async function request(fn,body={},file=null,userId=U){let output;const res={status(code){this.code=code;return this;},json(data){output={code:this.code||200,data};return this;}};await fn({user:{userId},params:{id:C},body,file},res);return output;}
const image={originalname:"reference.png",mimetype:"image/png",buffer:Buffer.from("image")};
test("new reference is scoped to owned project and cross-folder create is rejected",async()=>{
 let r=await request(ctrl.createCharacter,{name:"Hanuman",scopeType:"project",scopeId:E},image);assert.equal(r.code,400);assert.equal(uploads,0);
 r=await request(ctrl.createCharacter,{name:"Hanuman",scopeType:"project",scopeId:P},image);assert.equal(r.code,201);assert.equal(saved.scopeType,"project");assert.equal(saved.scopeId,P);
 assert.equal(r.data.character.scopeId,P);
});
test("editing and deletion keep locked or shared references intact",async()=>{
 stories=[{cast:[{characterId:C,name:"Hanuman"}],episodes:[{}],revision:0}];
 assert.equal((await request(ctrl.updateCharacter,{name:"New"})).code,409);
 assert.equal((await request(ctrl.deleteCharacter)).code,409);
 assert.equal(saved.status,"active");
 stories=[];assert.equal((await request(ctrl.updateCharacter,{name:"Hanuman ji"})).code,200);
 assert.equal(saved.name,"Hanuman ji");
 assert.equal((await request(ctrl.deleteCharacter)).code,200);assert.equal(saved.status,"inactive");
});
