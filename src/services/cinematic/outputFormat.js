const formats={"9:16":{width:720,height:1280,imageSize:"1024x1536",providerRatio:"720:1280"},"16:9":{width:1280,height:720,imageSize:"1536x1024",providerRatio:"1280:720"},"1:1":{width:960,height:960,imageSize:"1024x1024",providerRatio:"960:960"}};
function getFormat(ratio="9:16"){if(!Object.prototype.hasOwnProperty.call(formats,ratio)){const e=Error("Choose 9:16, 16:9 or 1:1 video ratio.");e.status=400;throw e;}return {...formats[ratio],ratio};}
module.exports={getFormat};
