import {readdir,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

export const bundledMediaDirectory=fileURLToPath(new URL('../public/media/assets/',import.meta.url));
const mimeTypes={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp'};
const imageName=/^[A-Za-z0-9][A-Za-z0-9_-]*\.(jpe?g|png|svg|webp)$/i;

export async function bundledMediaFile(name){
 if(!imageName.test(name))return null;
 const info=await stat(path.join(bundledMediaDirectory,name)).catch(error=>{
  if(error.code==='ENOENT')return null;
  throw error;
 });
 if(!info?.isFile())return null;
 return {
  id:name,name,bundled:true,path:'/media/assets/'+encodeURIComponent(name),
  mime:mimeTypes[path.extname(name).toLowerCase()],size:info.size
 };
}

export async function bundledMediaFiles(){
 const entries=await readdir(bundledMediaDirectory,{withFileTypes:true});
 const names=entries.filter(entry=>entry.isFile()&&imageName.test(entry.name)).map(entry=>entry.name).sort();
 return (await Promise.all(names.map(bundledMediaFile))).filter(Boolean);
}
