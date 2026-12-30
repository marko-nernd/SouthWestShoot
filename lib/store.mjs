import {creativeSchema} from './creative-schema.mjs';
import {operationsSchema,operationsColumns} from './operations-schema.mjs';
import { staffSchema } from './staff-access.mjs';
import { memberSchema, ratingFeedbackColumns } from './member-schema.mjs';
import { originalSiteTitle } from './branding.mjs';
import { paymentSchema } from './payment-schema.mjs';
import { notificationSchema } from './notification-schema.mjs';
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
export const defaultEvents = [
 {id:'turkey',title:'Turkey Thong 2',category:'Studio',year:'2024',image:'/assets/flyer-turkey.jpg',status:'archived',startsAt:'',location:'',capacity:20,description:'An original Southwest Shoot studio event. Explore the flyer from the archive and get in touch about future shoots.'},
 {id:'spring',title:'Spring Studio Shoot',category:'Studio',year:'2024',image:'/assets/flyer-spring.jpg',status:'archived',startsAt:'',location:'',capacity:20,description:'A look back at Southwest Shoot’s spring studio production. Original event flyer from the Southwest Shoot media library.'},
 {id:'frosty',title:'Frosty Thong',category:'Seasonal',year:'2023',image:'/assets/flyer-frosty.jpg',status:'archived',startsAt:'',location:'',capacity:20,description:'A seasonal production from the Southwest Shoot archive. View the original flyer and connect with the team for new dates.'}
];
export const defaultBranding={
 title:originalSiteTitle,
 colors:{background:'#121619',surface:'#191f21',paper:'#f5f2eb',accent:'#f67b25'},
 fonts:{headings:'Barlow',body:'Barlow',navigation:'Barlow',labels:'Barlow'}
};
export const defaultCommunityImage={communityImage:'/assets/studio.jpg',communityImageAlt:'Photography studio with an infinity wall',communityImagePosition:'center'};
export const defaultSettings={headline:'Create something',accent:'out here.',intro:'Bring your camera. Bring your ideas. Find your people in the Southwest.',communityTitle:'Less scrolling.',communityAccent:'More creating.',communityCopy:'A place for models and photographers to meet, make work, and build something together.',contactEmail:'southwestshoot@gmail.com'};
export function openStore(directory = process.env.DATA_DIR || path.resolve(process.cwd(),'data')) {
 mkdirSync(directory,{recursive:true,mode:0o700});chmodSync(directory,0o700);
 mkdirSync(path.join(directory,'uploads'),{recursive:true,mode:0o700});
 const filename=path.join(directory,'southwest.sqlite');
 const db=new DatabaseSync(filename);chmodSync(filename,0o600);
 db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,role TEXT NOT NULL CHECK(role IN ('admin','model','photographer')),password TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','declined','suspended')),profile TEXT NOT NULL DEFAULT '{}',must_change INTEGER NOT NULL DEFAULT 0,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS profile_urls(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,role TEXT NOT NULL,base TEXT NOT NULL,slug TEXT NOT NULL,PRIMARY KEY(role,slug),UNIQUE(user_id,role,base));
 CREATE TABLE IF NOT EXISTS user_logins(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,last_login_at TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS login_failures (
  address_hash TEXT PRIMARY KEY, failures INTEGER NOT NULL, expires BIGINT NOT NULL
 );
 CREATE INDEX IF NOT EXISTS login_failures_expiry ON login_failures(expires);
 CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS events(id TEXT PRIMARY KEY,data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS destination_travel_sets(id TEXT PRIMARY KEY,name TEXT NOT NULL,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,event_id TEXT NOT NULL REFERENCES events(id),user_id TEXT NOT NULL REFERENCES users(id),status TEXT NOT NULL CHECK(status IN ('pending','approved','declined','withdrawn')),note TEXT NOT NULL,created TEXT NOT NULL,updated TEXT NOT NULL,UNIQUE(event_id,user_id));
 CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS site_partners(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS site_slides(id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS site_controls(name TEXT PRIMARY KEY,value INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS uploads(id TEXT PRIMARY KEY,owner TEXT NOT NULL REFERENCES users(id),purpose TEXT NOT NULL,mime TEXT NOT NULL,filename TEXT NOT NULL,size INTEGER NOT NULL,created TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS upload_deletions(filename TEXT PRIMARY KEY);
 CREATE TABLE IF NOT EXISTS resets(token TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS account_challenges(user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,purpose TEXT NOT NULL,code_hash TEXT NOT NULL,address TEXT NOT NULL,expires BIGINT NOT NULL,attempts INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,purpose));
 CREATE TABLE IF NOT EXISTS email_templates(id TEXT PRIMARY KEY,data TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS signup_verifications(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE);
 CREATE TABLE IF NOT EXISTS email_verifications(user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,token TEXT UNIQUE,expires BIGINT NOT NULL,verified_at TEXT);
 CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,detail TEXT NOT NULL,created TEXT NOT NULL);
 CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires); ${paymentSchema}${notificationSchema}${staffSchema}${memberSchema}${operationsSchema}${creativeSchema}`);
 db.exec('BEGIN IMMEDIATE');
 try{
  for(const [table,column,definition] of [...ratingFeedbackColumns,...operationsColumns]){
   if(!db.prepare(`PRAGMA table_info(${table})`).all().some(field=>field.name===column)){
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
   }
  }
  db.exec('COMMIT');
 }catch(error){db.exec('ROLLBACK');throw error;}
 db.prepare('INSERT OR IGNORE INTO settings VALUES(1,?)').run(JSON.stringify(defaultSettings));
 if(!db.prepare('SELECT 1 FROM events LIMIT 1').get()) for(const event of defaultEvents)db.prepare('INSERT INTO events VALUES(?,?)').run(event.id,JSON.stringify(event));
 const one=(sql,...args)=>db.prepare(sql).get(...args);
 const all=(sql,...args)=>db.prepare(sql).all(...args);
 const run=(sql,...args)=>db.prepare(sql).run(...args);
 const audit=(actor,action,detail)=>run('INSERT INTO audit(actor,action,detail,created) VALUES(?,?,?,?)',actor,action,detail,new Date().toISOString());
 let queue=Promise.resolve();
 const withRequest=fn=>{const result=queue.then(fn);queue=result.catch(()=>{});return result;};
 return {db,directory,one,all,run,audit,withRequest};
}

export async function connectStore(directory) {
 const databaseURL=process.env.DATABASE_URL?.trim();
 if(databaseURL){
  if(!/^postgres(?:ql)?:\/\//.test(databaseURL))throw new Error('DATABASE_URL must be a PostgreSQL connection URL.');
  const {openPostgresStore}=await import('./postgres-store.mjs');return openPostgresStore(databaseURL,directory);
 }
 return openStore(directory);
}
