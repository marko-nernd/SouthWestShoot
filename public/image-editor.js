const profileImageTypes = ['image/jpeg','image/png','image/webp'];
const maxProfileSourceBytes = 30 * 1024 * 1024;

async function decodeProfileImage(file) {
 if(typeof createImageBitmap==='function'){
  try {return await createImageBitmap(file,{imageOrientation:'from-image'});} catch { /* Try the browser's image decoder. */ }
 }
 const url=URL.createObjectURL(file);
 try {
  const image=new Image();
  image.src=url;
  await image.decode();
  return image;
 }catch{throw new Error('Unable to open this photo. Try another JPEG, PNG, or WebP image.');}
 finally{URL.revokeObjectURL(url);}
}

function cropBounds(width,height,ratio,zoom,centerX,centerY) {
 const cropWidth=Math.min(width,height*ratio)/zoom;
 const cropHeight=cropWidth/ratio;
 return {x:(width-cropWidth)*centerX,y:(height-cropHeight)*centerY,width:cropWidth,height:cropHeight};
}

function paintImageCrop(canvas,image,crop,maxEdge,background) {
 const scale=Math.min(1,maxEdge/Math.max(crop.width,crop.height));
 canvas.width=Math.max(1,Math.round(crop.width*scale));
 canvas.height=Math.max(1,Math.round(crop.height*scale));
 const ctx=canvas.getContext('2d');
 ctx.imageSmoothingQuality='high';
 if(background){
  ctx.fillStyle=background;
  ctx.fillRect(0,0,canvas.width,canvas.height);
 }
 ctx.drawImage(image,crop.x,crop.y,crop.width,crop.height,0,0,canvas.width,canvas.height);
}

const encodeCanvas=(canvas,type,quality)=>new Promise((resolve,reject)=>{
 canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Unable to compress this image.')),type,quality);
});

async function compressProfileCrop(image,crop,avatar) {
 const canvas=document.createElement('canvas');
 let edge=avatar?512:1600;
 const maxBytes=(avatar?250:900)*1024;
 let type='image/webp';
 try {
  for(let attempt=0;attempt<5;attempt++){
   paintImageCrop(canvas,image,crop,edge,type==='image/jpeg'?'#fff':null);
   let blob=await encodeCanvas(canvas,type,.84);
   if(type==='image/webp'&&blob.type!==type){
    type='image/jpeg';
    paintImageCrop(canvas,image,crop,edge,'#fff');
    blob=await encodeCanvas(canvas,type,.84);
   }
   if(profileImageTypes.includes(blob.type)&&blob.size<=maxBytes)return blob;
   blob=await encodeCanvas(canvas,type,.68);
   if(profileImageTypes.includes(blob.type)&&blob.size<=maxBytes)return blob;
   edge=Math.round(edge*.75);
  }
  throw new Error('This photo could not be made small enough. Try a smaller crop or a different image.');
 }finally{canvas.width=canvas.height=1;}
}

async function cropProfileImage(file,purpose) {
 if(!profileImageTypes.includes(file.type))throw new Error('Choose a JPEG, PNG, or WebP image.');
 if(file.size>maxProfileSourceBytes)throw new Error('Choose an original image of 30 MB or less.');
 const image=await decodeProfileImage(file);
 const width=image.naturalWidth??image.width,height=image.naturalHeight??image.height;
 if(!width||!height||width*height>64_000_000){
  image.close?.();
  throw new Error('Choose an image smaller than 64 megapixels.');
 }
 const dialog=document.getElementById('profile-image-dialog');
 const form=dialog.querySelector('form');
 const preview=dialog.querySelector('canvas');
 const {shape,zoom,positionX,positionY}=form.elements;
 const shapeField=shape.closest('label');
 const zoomLabel=dialog.querySelector('[data-zoom-label]');
 const message=dialog.querySelector('.form-message');
 const submit=form.querySelector('button[type="submit"]');
 const avatar=purpose==='avatar';
 const controller=new AbortController();
 const options={signal:controller.signal};
 let drag,result;
 form.reset();
 shapeField.hidden=avatar;
 shape.value=avatar?'1':'original';
 submit.disabled=false;
 message.textContent='';
 const crop=()=>cropBounds(width,height,shape.value==='original'?width/height:Number(shape.value),Number(zoom.value)/100,Number(positionX.value)/100,Number(positionY.value)/100);
 const draw=()=>{
  const area=crop();
  zoomLabel.textContent=`${zoom.value}%`;
  positionX.disabled=width-area.width<.5;
  positionY.disabled=height-area.height<.5;
  paintImageCrop(preview,image,area,420);
 };
 const move=(slider,distance)=>{slider.value=String(Math.min(100,Math.max(0,Number(slider.value)+distance)));};
 form.addEventListener('input',draw,options);
 preview.addEventListener('pointerdown',event=>{
  if(!event.isPrimary||event.button!==0)return;
  drag={id:event.pointerId,x:event.clientX,y:event.clientY};
  preview.setPointerCapture(event.pointerId);
 },options);
 preview.addEventListener('pointermove',event=>{
  if(drag?.id!==event.pointerId)return;
  const area=crop(),rect=preview.getBoundingClientRect();
  if(!positionX.disabled&&rect.width)move(positionX,-(event.clientX-drag.x)*area.width/rect.width/(width-area.width)*100);
  if(!positionY.disabled&&rect.height)move(positionY,-(event.clientY-drag.y)*area.height/rect.height/(height-area.height)*100);
  drag.x=event.clientX;
  drag.y=event.clientY;
  draw();
 },options);
 preview.addEventListener('lostpointercapture',()=>{drag=null;},options);
 form.addEventListener('submit',async event=>{
  event.preventDefault();
  if(submit.disabled)return;
  submit.disabled=true;
  message.textContent='Compressing image…';
  try{
   const imageBlob=await compressProfileCrop(image,crop(),avatar);
   if(dialog.open&&!controller.signal.aborted){result=imageBlob;dialog.close();}
  }catch(error){
   if(dialog.open&&!controller.signal.aborted){message.textContent=error.message;submit.disabled=false;}
  }
 },options);
 return new Promise((resolve,reject)=>{
  const cleanup=()=>{
   controller.abort();
   image.close?.();
   preview.width=preview.height=1;
  };
  dialog.addEventListener('close',()=>{cleanup();resolve(result);},{once:true,signal:controller.signal});
  try {draw();dialog.showModal();}
  catch(error){cleanup();reject(error);}
 });
}
