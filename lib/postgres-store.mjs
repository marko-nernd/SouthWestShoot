import {creativeSchema} from './creative-schema.mjs';
import {operationsSchema,operationsColumns} from './operations-schema.mjs';
import { staffSchema } from './staff-access.mjs';
import { memberSchema, ratingFeedbackColumns } from './member-schema.mjs';
import { paymentSchema } from './payment-schema.mjs';
import { notificationSchema } from './notification-schema.mjs';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { defaultEvents, defaultSettings } from './store.mjs';
export async function openPostgresStore(connectionString,directoryOverride) {
 const {Pool}=await import('pg');
 const pool=new Pool({connectionString,max:5,connectionTimeoutMillis:10000});
 const context=new AsyncLocalStorage();
 const directory=path.resolve(process.env.DATA_DIR||directoryOverride||path.join(process.cwd(),'data'));
 mkdirSync(directory,{recursive:true,mode:0o700});chmodSync(directory,0o700);
 mkdirSync(path.join(directory,'uploads'),{recursive:true,mode:0o700});
 const query=(sql,args=[])=>{
  let n=0;const statement=sql.replace(/\?/g,()=>'$'+(++n));const request=context.getStore();
  if(!request)return pool.query(statement,args);
  const result=request.queue.then(()=>request.client.query(statement,args));request.queue=result.catch(()=>{});return result;
 };
 const one=async(sql,...args)=>{const row=(await query(sql,args)).rows[0];if(row&&Object.hasOwn(row,'n'))row.n=Number(row.n);return row;};
 const all=async(sql,...args)=>(await query(sql,args)).rows;
 const run=async(sql,...args)=>({changes:(await query(sql,args)).rowCount});
 const migration=await pool.connect();let migrationError;
 try {
  await migration.query('SELECT pg_advisory_lock(74523910)');
  await migration.query(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','model','photographer')),password TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined','suspended')),profile TEXT NOT NULL DEFAULT '{}',must_change INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS profile_urls(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL,base TEXT NOT NULL,slug TEXT NOT NULL,PRIMARY KEY(role,slug),UNIQUE(user_id,role,base));
CREATE TABLE IF NOT EXISTS user_logins(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,last_login_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS login_failures (
  address_hash TEXT PRIMARY KEY, failures INTEGER NOT NULL, expires BIGINT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS login_failures_expiry ON login_failures(expires);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS destination_travel_sets(id TEXT PRIMARY KEY,name TEXT NOT NULL,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),user_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','withdrawn')),note TEXT NOT NULL,created TEXT NOT NULL,updated TEXT NOT NULL,UNIQUE(event_id,user_id));
CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS site_partners(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS site_slides(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS site_controls(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),purpose TEXT NOT NULL,mime TEXT NOT NULL,filename TEXT NOT NULL,size BIGINT NOT NULL,created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS upload_deletions(filename TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS resets(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires BIGINT NOT NULL);
CREATE TABLE IF NOT EXISTS account_challenges(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,purpose TEXT NOT NULL,code_hash TEXT NOT NULL,address TEXT NOT NULL,expires BIGINT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,purpose));
CREATE TABLE IF NOT EXISTS email_templates(id TEXT PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS signup_verifications(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS email_verifications(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,token TEXT UNIQUE,expires BIGINT NOT NULL,verified_at TEXT);
CREATE TABLE IF NOT EXISTS audit(id BIGSERIAL PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,detail TEXT NOT NULL,created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires); ${paymentSchema}${notificationSchema}${staffSchema}${memberSchema}${operationsSchema}${creativeSchema}`);
  for(const [table,column,definition] of [...ratingFeedbackColumns,...operationsColumns]){
   await migration.query(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${definition}`);
  }
  await migration.query('INSERT INTO settings VALUES(1,$1) ON CONFLICT(id) DO NOTHING',[JSON.stringify(defaultSettings)]);
  for(const event of defaultEvents)await migration.query('INSERT INTO events VALUES($1,$2) ON CONFLICT(id) DO NOTHING',[event.id,JSON.stringify(event)]);
 }catch(e){migrationError=e;}finally{await migration.query('SELECT pg_advisory_unlock(74523910)').catch(()=>{});migration.release();}
 if(migrationError){await pool.end();throw migrationError;}
 return {
  directory,one,all,run,
  audit:async(actor,action,detail)=>run('INSERT INTO audit(actor,action,detail,created) VALUES(?,?,?,?)',actor,action,detail,new Date().toISOString()),
  withRequest:async fn=>{const client=await pool.connect();try{return await context.run({client,queue:Promise.resolve()},fn);}finally{client.release();}},
  db:{exec:sql=>query(sql==='BEGIN IMMEDIATE'?'BEGIN ISOLATION LEVEL SERIALIZABLE':sql),close:()=>pool.end()}
 };
}
