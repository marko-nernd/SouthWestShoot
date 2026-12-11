import { unlink } from 'node:fs/promises';
import path from 'node:path';

function profileImages(profile) {
 return new Set([profile.avatar,...(Array.isArray(profile.portfolio)?profile.portfolio:[])].filter(Boolean));
}

export function createUploadCleanup(store) {
 const {one,all,run}=store;
 const directory=path.join(store.directory,'uploads');
 let draining;

 async function queueUpload(id,purpose,owner) {
  const upload=await one('SELECT filename,owner FROM uploads WHERE id=? AND purpose=?',id,purpose);
  if(!upload||(owner&&upload.owner!==owner))return false;
  await run('DELETE FROM uploads WHERE id=? AND owner=? AND purpose=?',id,upload.owner,purpose);
  await run('INSERT INTO upload_deletions(filename) VALUES(?) ON CONFLICT(filename) DO NOTHING',upload.filename);
  return true;
 }
 async function queueRemoved(owner,previous,profile) {
  const retained=profileImages(profile);
  let queued=false;
  for(const id of profileImages(previous)){
   if(!retained.has(id)&&(await queueUpload(id,'profile',owner)))queued=true;
  }
  return queued;
 }

 function drain() {
  if(draining)return draining.then(drain);
  draining=store.withRequest(async()=>{
   for(const {filename} of await all('SELECT filename FROM upload_deletions')){
    if(!/^[a-z\d][a-z\d._-]{0,254}$/i.test(filename)){
     console.warn('Skipped an invalid upload filename in the cleanup queue.');
     continue;
    }
    if(!await one('SELECT 1 FROM uploads WHERE filename=? LIMIT 1',filename)){
     try {await unlink(path.join(directory,filename));}
     catch(error){
      if(error.code!=='ENOENT'){
       console.warn('Unable to remove a profile upload. Cleanup will retry.',error.code);
       continue;
      }
     }
    }
    await run('DELETE FROM upload_deletions WHERE filename=?',filename);
   }
  }).catch(error=>console.warn('Unable to run profile upload cleanup. Cleanup will retry.',error.code))
   .finally(()=>{draining=null;});
  return draining;
 }

 return {queueRemoved,queueUpload,drain};
}
