import {mkdir,readdir,stat,writeFile,copyFile,rename,rm,chmod,open} from 'node:fs/promises';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import {id} from './auth.mjs';

const execute=promisify(execFile);
const archivePattern=/^backup-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-f0-9]+\.tar\.gz$/;
const day=86_400_000;
export function createBackups(store,readSettings,saveSettings){
 const directory=path.join(store.directory,'backups');
 let running=null,lastError=null;
 async function list(){
  await mkdir(directory,{recursive:true,mode:0o700});
  const names=(await readdir(directory)).filter(name=>archivePattern.test(name)).sort().reverse();
  return Promise.all(names.map(async name=>{
   const file=await stat(path.join(directory,name));
   return {name,size:file.size,created:new Date(file.mtimeMs).toISOString()};
  }));
 }
 async function create(){
  if(running)return running;
  running=(async()=>{
   const settings=await store.withRequest(()=>readSettings('backups',{enabled:true,retention:7}));
   await mkdir(directory,{recursive:true,mode:0o700});
   const name='backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+id().slice(0,8)+'.tar.gz';
   const temporary=path.join(directory,'.work-'+id()),archive=path.join(directory,'.partial-'+id());
   await mkdir(temporary,{mode:0o700});
   try{
    await store.withRequest(async()=>{
     await store.db.exec('BEGIN IMMEDIATE');
     try{
      const sqlite=typeof store.db.prepare==='function';
      const tables=await store.all(sqlite?"SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name":
       "SELECT table_name AS name FROM information_schema.tables WHERE table_schema=current_schema() AND table_type='BASE TABLE' ORDER BY table_name");
      const data={format:'southwestshoot-backup-v1',created:new Date().toISOString(),database:sqlite?'sqlite':'postgresql',tables:{}};
      for(const {name} of tables){
       if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name))throw new Error('Unexpected database table name.');
       data.tables[name]=await store.all('SELECT * FROM "'+name+'"');
      }
      await writeFile(path.join(temporary,'database.json'),JSON.stringify(data),{mode:0o600});
      await mkdir(path.join(temporary,'uploads'),{mode:0o700});
      for(const upload of data.tables.uploads??[]){
       if(path.basename(upload.filename)!==upload.filename)throw new Error('Invalid upload filename.');
       await copyFile(path.join(store.directory,'uploads',upload.filename),path.join(temporary,'uploads',upload.filename));
      }
      await store.db.exec('COMMIT');
     }catch(error){await store.db.exec('ROLLBACK');throw error;}
    });
    await execute('tar',['-czf',archive,'-C',temporary,'database.json','uploads'],{timeout:300_000});
    await chmod(archive,0o600);
    await rename(archive,path.join(directory,name));
    const files=await list();
    for(const file of files.slice(settings.retention))await rm(path.join(directory,file.name));
    lastError=null;
    return {ok:true,name};
   }catch(error){
    lastError='Backup failed. Check available disk space and the server logs.';
    console.warn('Backup failed.',error.code??error.message);
    throw Object.assign(new Error(lastError),{status:500});
   }finally{
    await rm(temporary,{recursive:true,force:true});
    await rm(archive,{force:true});
   }
  })().finally(()=>{running=null;});
  return running;
 }
 async function tick(){
  const settings=await store.withRequest(()=>readSettings('backups',{enabled:true,retention:7}));
  if(!settings.enabled)return;
  const files=await list();
  if(!files.length||Date.now()-Date.parse(files[0].created)>=day)await create();
 }
 return {list,create,tick,status:()=>({running:Boolean(running),lastError}),async download(name,res){
  if(!archivePattern.test(name))return false;
  const file=path.join(directory,name);
  let handle;try{handle=await open(file,'r');}catch{return false;}
  const info=await handle.stat();
  res.writeHead(200,{'Content-Type':'application/gzip','Content-Length':info.size,'Content-Disposition':'attachment; filename="'+name+'"','Cache-Control':'private, no-store'});
  const stream=handle.createReadStream();
  stream.on('error',()=>res.destroy());
  res.on('close',()=>stream.destroy());
  stream.pipe(res);
  return true;
 }};
}
