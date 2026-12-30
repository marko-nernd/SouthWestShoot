import {createCommunity} from './community.mjs';
import {createStudio} from './studio.mjs';
import {createOperations} from './operations.mjs';
import { adminPermission,canStaff,editorWebsiteFields,permissionsFor,staffIdentity,staffPages,defaultStaffPages,staffAdminLimit } from './staff-access.mjs';
import {defaultBranding,defaultCommunityImage} from './store.mjs';
import {brandAssetPurposes,defaultBrandAssets} from './branding.mjs';
import {createHmac,randomInt,timingSafeEqual} from 'node:crypto';
import { admissionPrice,createPayments,isTestCheckoutEvent,isModelCheckoutTest,discountCodePattern } from './payments.mjs';
import { createUploadCleanup } from './upload-cleanup.mjs';
import {addCalendarMonths,dayMilliseconds,createInactivityProcessor} from './member-lifecycle.mjs';
import {bundledMediaFile,bundledMediaFiles} from './bundled-media.mjs';
import { canonicalLocation,findLocations } from './locations.mjs';
import { modelAttributes } from './model-attributes.mjs';
import { createMailer } from './mail.mjs';
import { editableTemplateFields,emailTemplates,invoiceQrGif,templateToken } from './email-templates.mjs';
import { readFile,unlink,writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { id,digest,hashPassword,verifyPassword,publicUser } from './auth.mjs';
const error=(status,message)=>Object.assign(new Error(message),{status});
const check=(condition,message,status=400)=>{if(!condition)throw error(status,message);};
const text=(v,max=200)=>typeof v==='string'?v.trim().slice(0,max):'';
const email=v=>{const e=text(v,254).toLowerCase();check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e),'Enter a valid email address.');return e;};
const web=v=>{if(!v)return '';try{const u=new URL(v);check(['https:','http:'].includes(u.protocol),'Use an http or https link.');return u.href.slice(0,1000);}catch{throw error(400,'Enter a valid website URL.');}};
const defaultPartners=[
 {name:'Electric Eye Studios',image:'/assets/partner-electric.jpg'},
 {name:'The Model Project',image:'/assets/partner-model.jpeg'},
 {name:'Hype',image:'/assets/partner-hype.png'},
 {name:'BB',image:'/assets/partner-bb.png'}
];
const supportCategories={
 account:'Account or sign-in',
 profile:'Profile or photos',
 booking:'Shoot or booking',
 payment:'Payment or refund',
 website:'Website issue',
 other:'Other'
};
const siteFonts=['Barlow','Arial','Georgia','System UI','Courier New','Verdana'];
function siteBranding(input,previous=defaultBranding) {
 const title=text(input?.title??previous.title,80).replace(/\s+/g,' ');
 check(title,'Enter a website title.');
 const colors={...defaultBranding.colors,...previous.colors};
 const fonts={...defaultBranding.fonts,...previous.fonts};
 for(const key of Object.keys(colors)){
  const value=input?.colors?.[key]??colors[key];
  check(typeof value==='string'&&/^#[a-f\d]{6}$/i.test(value),'Choose a six-digit hex color.');
  colors[key]=value.toLowerCase();
 }
 for(const key of Object.keys(fonts)){
  const value=input?.fonts?.[key]??fonts[key];
  check(siteFonts.includes(value),'Choose a font from the list.');
  fonts[key]=value;
 }
 return {title,colors,fonts};
}
const profileSlug=name=>Array.from(name.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
 .replace(/[^\p{L}\p{N}]+/gu,'-')).slice(0,80).join('').replace(/^-|-$/g,'')||'member';
const oppositeShootRole={model:'photographer',photographer:'model'};
const websiteImagePurposes=['community','event','partner','slide'];
const websiteImageMimes=['image/jpeg','image/png','image/webp'];
const websiteImageFilter=`a.purpose IN (${websiteImagePurposes.map(()=>'?').join(',')}) AND a.mime IN (${websiteImageMimes.map(()=>'?').join(',')})`;
const websiteImageParams=[...websiteImagePurposes,...websiteImageMimes];
const adminMemberFilter="u.role IN ('model','photographer') AND u.id NOT LIKE 'deleted-%' AND (u.id NOT LIKE 'model-qa-%' OR u.id=?)";
const notificationRecipientFilter=adminMemberFilter+" AND u.status IN ('approved','pending')";
const slideImages={'/assets/hero.jpg':'South Mountain','/assets/pool.jpg':'Poolside','/assets/studio.jpg':'Studio','/assets/portrait.jpg':'Portrait'};
const slideVideoLimit=20*1024*1024;
const websiteVideoFilter="a.purpose='slide-video' AND a.mime='video/mp4'";
const slideVideos={'/assets/hero.mp4':'South Mountain film','/assets/pool.mp4':'Poolside film'};
function completedShoot(event,now=Date.now()){
 if(!['published','archived'].includes(event?.status)||isTestCheckoutEvent(event.id)||isModelCheckoutTest(event.id))return false;
 if(event.endsAt)return Number.isFinite(Date.parse(event.endsAt))&&Date.parse(event.endsAt)<=now;
 if(event.startsAt){
  const date=event.startsAt.slice(0,10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date)&&Date.parse(date+'T00:00:00-07:00')+86_400_000<=now;
 }
 return event.status==='archived'&&/^\d{4}$/.test(event.year)&&Date.parse(event.year+'-12-31T00:00:00-07:00')+86_400_000<=now;
}
function ratingWindow(event,now=Date.now()){
 if(!['published','archived'].includes(event?.status)||isTestCheckoutEvent(event.id)||isModelCheckoutTest(event.id))return null;
 const zone=event.timeZone||'America/Phoenix';
 const dateOf=value=>{
  if(/^\d{4}-\d{2}-\d{2}$/.test(value))return value;
  const date=new Date(value);
  return Number.isFinite(date.getTime())?new Intl.DateTimeFormat('sv-SE',{timeZone:zone,dateStyle:'short'}).format(date):'';
 };
 const lastDate=event.schedule?.at(-1)?.date||dateOf(event.endsAt||event.startsAt)||
  (event.status==='archived'&&/^\d{4}$/.test(event.year)?event.year+'-12-31':'');
 if(!lastDate)return null;
 const lastDay=Date.parse(lastDate),today=Date.parse(dateOf(now));
 const opens=lastDay+dayMilliseconds,expires=addCalendarMonths(opens,3),due=expires-dayMilliseconds;
 if(!Number.isFinite(expires))return null;
 const expired=today>=expires;
 return {open:today>=opens&&!expired&&(!event.endsAt||Date.parse(event.endsAt)<=now),expired,
  ratingDueOn:new Date(due).toISOString().slice(0,10),ratingDaysRemaining:Math.max(0,(due-today)/dayMilliseconds)};
}
const ratingsOpen=(event,now=Date.now())=>Boolean(ratingWindow(event,now)?.open);
function canSubmitRatings(user){
 return user?.status==='approved'&&!user.must_change&&!user.requires_email_verification&&Object.hasOwn(oppositeShootRole,user.role);
}
function cancellationQuote(event,request,payment,now=Date.now()) {
 const daysUntil=(Date.parse(event.startsAt)-now)/86_400_000;
 if(event.status!=='published'||!(daysUntil>0)||request.status!=='approved'||payment?.status!=='paid'||payment.refunded_cents>=payment.amount_cents)return null;
 const percent=daysUntil<=30?50:daysUntil<=60?75:100;
 const total=Math.round(payment.amount_cents*percent/100);
 return {percent,total,remaining:Math.max(0,total-payment.refunded_cents)};
}
function paginate(url,total,pageSize) {
 const parsed=Number(url.searchParams.get('page'));
 const pages=Math.max(1,Math.ceil(Number(total)/pageSize));
 const page=Number.isSafeInteger(parsed)?Math.max(1,Math.min(parsed,pages)):1;
 return {page,pages,pageSize,offset:(page-1)*pageSize};
}

function memberName(input,current={},fallback='',requireLast=false) {
 const split=Object.hasOwn(input,'firstName')||Object.hasOwn(input,'lastName');
 if(split){
  const firstName=text(input.firstName,50),lastName=text(input.lastName,50);
  check(firstName,'Enter your first name.');
  if(requireLast)check(lastName,'Enter your last name.');
  return {name:[firstName,lastName].filter(Boolean).join(' '),firstName,lastName};
 }
 const name=text(input.name??fallback,101);
 check(name,'Enter your name.');
 if(name===fallback&&current.firstName)return {name,firstName:current.firstName,lastName:current.lastName??''};
 const [firstName,...rest]=name.split(/\s+/);
 return {name,firstName,lastName:rest.join(' ')};
}

function choice(value,min,max,label) {
 if(value===''||value===undefined||value===null)return '';
 const number=typeof value==='string'&&/^\d+$/.test(value)?Number(value):value;
 check(Number.isInteger(number)&&number>=min&&number<=max,`Choose a valid ${label}.`);
 return number;
}

const bustCupSizes=new Set('AAA AA A B C D DD DDD E EE F FF G GG H HH I J JJ K KK L M N O P'.split(' '));
function bustSize(input,current) {
 if(!['bustBand','bustCup'].some(key=>Object.hasOwn(input,key)||Object.hasOwn(current,key)))return {};
 const band=choice(input.bustBand??current.bustBand,24,70,'band size');
 const cup=text(input.bustCup??current.bustCup,4).toUpperCase();
 check(band===''||band%2===0,'Choose an even band size.');
 check(!cup||bustCupSizes.has(cup),'Choose a valid cup size.');
 check((band==='')===(!cup),'Choose both a band and a cup size.');
 return {bustBand:band,bustCup:cup};
}
function cameraFields(input,current) {
 if(!Object.hasOwn(input,'cameraBrand')&&!Object.hasOwn(input,'cameraModel')){
  return {camera:text(input.camera??current.camera,120),cameraBrand:text(current.cameraBrand,50),cameraModel:text(current.cameraModel,69)};
 }
 const cameraBrand=text(input.cameraBrand??current.cameraBrand,50);
 const cameraModel=cameraBrand?text(input.cameraModel??current.cameraModel,69):'';
 const camera=cameraBrand?[cameraBrand,cameraModel].filter(Boolean).join(' '):current.cameraBrand?'':text(current.camera,120);
 return {camera,cameraBrand,cameraModel};
}

function isStandaloneSvg(buffer) {
 if(buffer.length>512*1024)return false;
 const svg=buffer.toString('utf8').trim();
 if(!/^(?:<\?xml[^?]*\?>[\s]*)?(?:<!--[\s\S]*?-->\s*)*<svg(?:\s|>)/i.test(svg))return false;
 if(/<!doctype|<!entity|<(?:[\w.-]+:)?(?:script|foreignObject|image|feImage|include)\b|@import/i.test(svg))return false;
 const localRef=value=>/^#[\w.:+-]+$/.test(value.trim().replace(/^(["'])(.*)\1$/s,'$2'));
 return [...svg.matchAll(/\bhref\s*=\s*(["'])(.*?)\1/gis)].every(([, ,url])=>localRef(url))&&
  [...svg.matchAll(/\burl\(\s*([^)]*)\)/gi)].every(([,url])=>localRef(url));
}

function modelSizes(input,current) {
 const result={height:text(input.height??current.height,80),measurements:text(input.measurements??current.measurements,120)};
 if(['heightFeet','heightInches'].some(key=>Object.hasOwn(input,key)||Object.hasOwn(current,key))){
  const feet=choice(input.heightFeet??current.heightFeet,3,8,'height in feet');
  const inches=choice(input.heightInches??current.heightInches,0,11,'height in inches');
  if(feet!==''||inches!==''||Object.hasOwn(current,'heightFeet')){
   check((feet==='')===(inches===''),'Choose both feet and inches for height.');
   Object.assign(result,{heightFeet:feet,heightInches:inches,height:feet===''?'':`${feet} ft ${inches} in`});
  }
 }
 const fields=[['bustInches','Bust'],['waistInches','Waist'],['hipsInches','Hips']];
 const sizes=Object.fromEntries(fields.map(([key,label])=>[key,choice(input[key]??current[key],15,100,`${label.toLowerCase()} measurement`)]));
 if(fields.some(([key])=>sizes[key]!==''||Object.hasOwn(current,key))){
  Object.assign(result,sizes,{measurements:fields.filter(([key])=>sizes[key]!=='').map(([key,label])=>`${label} ${sizes[key]} in`).join(' · ')});
 }
 return result;
}

const socials = [
 ['instagram','instagramHandle','Instagram','https://www.instagram.com/',/^[a-z0-9._]{1,30}$/i,['instagram.com','www.instagram.com']],
 ['x','xHandle','X','https://x.com/',/^[a-z0-9_]{1,15}$/i,['x.com','www.x.com','twitter.com','www.twitter.com']],
 ['youtube','youtubeHandle','YouTube','https://www.youtube.com/@',/^[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}._·-]*[\p{L}\p{M}\p{N}])?$/u,['youtube.com','www.youtube.com']]
];
function knownHandle(value, hosts) {
 if(typeof value!=='string')return '';
 try {
  const url=new URL(value);
  if(!['https:','http:'].includes(url.protocol)||!hosts.includes(url.hostname))return '';
  const match=url.pathname.match(/^\/([^/]+)\/?$/);
  return match?decodeURIComponent(match[1]).replace(/^@/,''):'';
 }catch{return '';}
}
function socialFields(input,current) {
 const result={};
 for(const [link,key,label,base,pattern,hosts] of socials){
  const provided=Object.hasOwn(input,key);
  const legacy=Object.hasOwn(input,link)?knownHandle(input[link],hosts):current[key]??knownHandle(current[link],hosts);
  const raw=provided?input[key]:legacy;
  const handle=typeof raw==='string'?raw.trim().replace(/^@/,''):'';
  const valid=handle.length<=30&&pattern.test(handle);
  if(provided)check(typeof raw==='string'&&(!handle||valid),`Enter just your ${label} username.`);
  result[key]=valid?handle:'';
  result[link]=valid?base+encodeURIComponent(handle):'';
 }
 return result;
}

const portfolioLimit=role=>role==='model'?10:3;
const portfolioLimitMessage=role=>`You can add up to ${portfolioLimit(role)} photos to Selected work. Remove a photo before adding another.`;
const portfolioRefs=value=>Array.isArray(value)?[...new Set(value.filter(ref=>typeof ref==='string'))]:[];
function modelAttributeFields(input,current) {
 const values={};
 for(const {key,label,options} of modelAttributes){
  if(!Object.hasOwn(input,key)&&!Object.hasOwn(current,key))continue;
  const value=Object.hasOwn(input,key)?input[key]:current[key];
  check(value===''||options.includes(value),`Choose a valid ${label.toLowerCase()}.`);
  values[key]=value;
 }
 return values;
}
function profileFields(input,current={},role) {
 const data={...current,...input};
 const previousPortfolio=portfolioRefs(current.portfolio),portfolio=portfolioRefs(data.portfolio);
 check(portfolio.length<=portfolioLimit(role)||portfolio.every(ref=>previousPortfolio.includes(ref)),portfolioLimitMessage(role),409);
 const selected=input.specialtyList??(Object.hasOwn(input,'specialties')?text(input.specialties,300).split(','):current.specialtyList??text(current.specialties,300).split(','));
 check(Array.isArray(selected)&&selected.length<=30,'Choose up to 30 specialties.');
 const specialtyList=[...new Set(selected.map(item=>text(item,50)).filter(Boolean))];
 const supplied=text(data.location,120),location=supplied?canonicalLocation(supplied):'';
 check(location!==undefined||supplied===current.location,'Select a U.S. city and state from the location suggestions.');
 return {bio:text(data.bio,2500),location:location??supplied,specialties:specialtyList.join(', '),specialtyList,
  ...modelSizes(input,current),...bustSize(input,current),
  ...(role==='model'&&(Object.hasOwn(input,'weightLbs')||Object.hasOwn(current,'weightLbs'))?
   {weightLbs:data.weightLbs==='250+'?'250+':choice(data.weightLbs,95,250,'weight in pounds')}:{}),
  ...(role==='model'?modelAttributeFields(input,current):{}),
  ...cameraFields(input,current),website:web(data.website),portfolioUrl:web(data.portfolioUrl),
  ...socialFields(input,current),available:!!data.available,published:!!data.published,avatar:text(data.avatar,100),
  portfolio};
}
function normalizeSiteOrigin(value) {
 const url = new URL(value.trim());
 if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
  throw new Error('Configure site origins as HTTP or HTTPS URLs.');
 }
 return url.origin;
}

function shootTimeFormatter(timeZone){
 check(typeof timeZone==='string'&&/^[A-Za-z][A-Za-z0-9_+/-]{0,99}$/.test(timeZone),'Choose a valid event time zone.');
 try{
  return new Intl.DateTimeFormat('sv-SE',{timeZone,dateStyle:'short',timeStyle:'short',hourCycle:'h23'});
 }catch{
  throw error(400,'Choose a valid event time zone.');
 }
}

function localShootTime(day,time,formatter){
 const local=day+' '+time;
 const wallTime=Date.parse(day+'T'+time+':00Z');
 // Check both offsets around the date so the schedule handles daylight saving changes.
 const candidates=[-1,1].map(direction=>{
  const sample=wallTime+direction*86_400_000;
  const sampleLocal=formatter.format(sample).replace(' ','T')+':00Z';
  return wallTime-(Date.parse(sampleLocal)-sample);
 }).filter(candidate=>formatter.format(candidate)===local);
 check(candidates.length,'The local time '+local+' does not exist in this time zone.');
 return new Date(Math.min(...candidates)).toISOString();
}

function readSchedule(value) {
 check(Array.isArray(value)&&value.length<=30,'Enter up to 30 shoot dates.');
 const days=value.map(day=>{
  const {date,startTime,endTime}=day??{};
  check(typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date),'Choose a date for every shoot day.');
  const midnight=new Date(`${date}T00:00:00Z`);
  check(Number.isFinite(midnight.getTime())&&midnight.toISOString().slice(0,10)===date,'Enter a valid shoot date.');
  const validTime=time=>typeof time==='string'&&/^([01]\d|2[0-3]):[0-5]\d$/.test(time);
  check(validTime(startTime)&&validTime(endTime),'Enter a start and end time for every shoot day.');
  check(startTime<endTime,'Each end time must be after the start time on the same date.');
  return {date,startTime,endTime};
 }).sort((a,b)=>a.date.localeCompare(b.date));
 check(new Set(days.map(day=>day.date)).size===days.length,'Enter each shoot date only once.');
 return days;
}

export function createApi(store, {
 origin = process.env.APP_ORIGIN?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim(),
 additionalOrigins = process.env.APP_ALLOWED_ORIGINS,
 production = process.env.NODE_ENV === 'production',
 paymentOptions = {},
 mailOptions = {}
} = {}) {
 const siteOrigin = origin ? normalizeSiteOrigin(origin) : undefined;
 const allowedOrigins = new Set((additionalOrigins ?? '').split(',').filter(value => value.trim()).map(normalizeSiteOrigin));
 if (siteOrigin) allowedOrigins.add(siteOrigin);
 const {one,all,run,audit,db}=store;
 const uploadCleanup=createUploadCleanup(store);
 const payments=createPayments(store,{
  origin:siteOrigin,
  stripeKey:process.env.STRIPE_SECRET_KEY,
  publishableKey:process.env.STRIPE_PUBLISHABLE_KEY,
  webhookSecret:process.env.STRIPE_WEBHOOK_SECRET,
  readSiteTitle:async()=>(await settings()).branding.title,
  ...paymentOptions
 });
 const readTemplate=async id=>{
  const row=await one('SELECT data FROM email_templates WHERE id=?',id);
  return row?JSON.parse(row.data):undefined;
 };
 const mailer=createMailer({origin:siteOrigin,readTemplate,readBranding:emailBranding,...mailOptions});
 const processInactiveMembers=createInactivityProcessor(store,mailer,deleteMemberAccount,uploadCleanup.drain);
 const attempts=new Map();
 const limit=(key,max=12)=>{const now=Date.now();if(attempts.size>5000)for(const [k,v]of attempts)if(v.until<now)attempts.delete(k);let a=attempts.get(key);if(!a||a.until<now)a={count:0,until:now+15*60*1000};check(++a.count<=max,'Too many attempts. Please try again in 15 minutes.',429);attempts.set(key,a);};
 const clean=async()=>{await run('DELETE FROM sessions WHERE expires < ?',Date.now());await run('DELETE FROM resets WHERE expires < ?',Date.now());await run('DELETE FROM account_challenges WHERE expires < ?',Date.now());await run('DELETE FROM account_email_changes WHERE expires < ?',Date.now());};
 const staffSetupLifetime=24*60*60_000;
 async function replaceReset(userId,lifetime=60*60_000) {
  const token=id();
  await run('DELETE FROM resets WHERE user_id=?',userId);
  await run('INSERT INTO resets VALUES(?,?,?)',digest(token),userId,Date.now()+lifetime);
  return token;
 }
 async function issueReset(userId) {
  await db.exec('BEGIN IMMEDIATE');
  try {
   const token=await replaceReset(userId);
   await db.exec('COMMIT');
   return token;
  }catch(error){await db.exec('ROLLBACK');throw error;}
 }
 async function issueVerification(userId) {
  const token=id();
  const updated=await run(`INSERT INTO email_verifications(user_id,token,expires) VALUES(?,?,?)
   ON CONFLICT(user_id) DO UPDATE SET token=excluded.token,expires=excluded.expires
   WHERE email_verifications.verified_at IS NULL`,userId,digest(token),Date.now()+86400000);
  return updated.changes?token:null;
 }
 const settings=async()=>{
  const data=JSON.parse((await one('SELECT data FROM settings WHERE id=1')).data);
  return {...defaultBrandAssets,...defaultCommunityImage,...data,branding:siteBranding(data.branding)};
 };
 async function emailBranding() {
  const site=await settings();
  const title=site.branding.title;
  if(!site.emailLogo.startsWith('/media/'))return {title};
  const upload=await one("SELECT filename FROM uploads WHERE id=? AND purpose='email-logo'",site.emailLogo.slice(7));
  const logo=upload?await readFile(path.join(store.directory,'uploads',upload.filename)).catch(()=>undefined):undefined;
  return {title,logo};
 }
 async function releaseBranding() {
  const site=await settings();
  let logo;
  if(site.siteLogo.startsWith('/media/')){
   const upload=await one("SELECT filename FROM uploads WHERE id=? AND purpose='logo'",site.siteLogo.slice(7));
   if(upload)logo=await readFile(path.join(store.directory,'uploads',upload.filename)).catch(()=>undefined);
  }
  const prepare=source=>sharp(source,{limitInputPixels:25_000_000}).autoOrient().resize(720,240,{
   fit:'inside',withoutEnlargement:true
  }).timeout({seconds:5}).png().toBuffer().catch(()=>undefined);
  const image=await (logo?prepare(logo):undefined)||
   await prepare(await readFile(new URL('../public/media/assets/logo.png',import.meta.url)));
  return {title:site.branding.title,colors:site.branding.colors,logo:image};
 }
 const siteControl=async name=>(await one('SELECT value FROM site_controls WHERE name=?',name))?.value;
 const saveSiteControl=(name,value)=>run('INSERT INTO site_controls VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value',name,value);
 const maintenanceEnabled=async()=>Boolean(await siteControl('maintenance'));
 async function partners() {
  const row=await one('SELECT data FROM site_partners WHERE id=1');
  return row?JSON.parse(row.data):defaultPartners;
 }
 async function slides() {
  const row=await one('SELECT data FROM site_slides WHERE id=1');
  if(row)return JSON.parse(row.data);
  const {headline,accent}=await settings();
  return [
   {headline,accent,eyebrow:'ARIZONA ROOTS. CREATIVE ENERGY.',image:'/assets/hero.jpg',video:'/assets/hero.mp4',caption:'SOUTH MOUNTAIN / ARIZONA'},
   {headline:'Good people.',accent:'Great frames.',eyebrow:'MODELS. PHOTOGRAPHERS. COLLABORATORS.',image:'/assets/pool.jpg',video:'/assets/pool.mp4',caption:'FROM SHOOTS & EXPERIENCES'}
  ];
 }
 const mediaColumns='a.id,a.purpose,a.mime,a.size,a.created,u.id AS owner_id,u.name AS owner,u.role AS owner_role';
 async function validWebsiteImage(ref,legacy){
  if(ref.startsWith('/media/assets/')){
   const file=await bundledMediaFile(ref.slice('/media/assets/'.length));
   return file&&websiteImageMimes.includes(file.mime);
  }
  if(ref.startsWith('/media/'))return one(`SELECT 1 FROM uploads a WHERE a.id=? AND ${websiteImageFilter}`,ref.slice(7),...websiteImageParams);
  return legacy;
 }
 async function validSlideVideo(ref){
  if(ref.startsWith('/media/assets/')){
   const file=await bundledMediaFile(ref.slice('/media/assets/'.length));
   return file?.mime==='video/mp4';
  }
  if(ref.startsWith('/media/'))return one(`SELECT 1 FROM uploads a WHERE a.id=? AND ${websiteVideoFilter}`,ref.slice(7));
  return !ref||Object.hasOwn(slideVideos,ref);
 }
 async function mediaUsage(id,bundled=false,excludedEventId){
  const paths=bundled?['/assets/'+id,'/media/assets/'+id]:['/media/'+id];
  const sameFile=value=>paths.includes(value);
  const [site,homepage,logos,events,users]=await Promise.all([
   settings(),slides(),partners(),
   all('SELECT id,data FROM events WHERE '+paths.map(()=>'data LIKE ?').join(' OR ')+' ORDER BY id',
    ...paths.map(url=>'%'+url+'%')),
   bundled?[]:all('SELECT id,name,role,profile FROM users WHERE profile LIKE ? ORDER BY id','%'+id+'%')
  ]);
  const references=[],updates=[];
  const describe=(key,type,label,href)=>references.push({key,type,label,href});
  const defaults={...defaultBrandAssets,...defaultCommunityImage};
  const settingsUpdates={};
  for(const [field,label] of [['communityImage','Homepage community image'],['siteLogo','Website logo'],['siteFavicon','Site favicon'],['emailLogo','Email logo']]){
   if(!sameFile(site[field]))continue;
   describe(field,'Website',label,field==='communityImage'?'#admin/website':'#admin/settings');
   if(field==='communityImage')Object.assign(settingsUpdates,defaultCommunityImage);
   else settingsUpdates[field]=defaults[field];
  }
  if(Object.keys(settingsUpdates).length){
   updates.push(()=>run('UPDATE settings SET data=? WHERE id=1',JSON.stringify({...site,...settingsUpdates})));
  }
  const updatedSlides=homepage.map((slide,index)=>{
   const replacement={...slide};
   const label='Homepage slide '+(index+1)+(slide.headline?' · '+slide.headline:'');
   if(sameFile(slide.image)){
    describe('slide-image-'+index,'Slide image',label,'#admin/website');
    replacement.image='/assets/hero.jpg';
   }
   if(sameFile(slide.video)){
    describe('slide-video-'+index,'Slide video',label,'#admin/website');
    replacement.video='';
   }
   return replacement;
  });
  if(homepage.some(slide=>sameFile(slide.image)||sameFile(slide.video))){
   updates.push(()=>run('INSERT INTO site_slides VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(updatedSlides)));
  }
  for(const [index,partner] of logos.entries()){
   if(sameFile(partner.image))describe('partner-'+index,'Partner logo',partner.name,'#admin/website');
  }
  const updatedLogos=logos.filter(partner=>!sameFile(partner.image));
  if(updatedLogos.length!==logos.length){
   updates.push(()=>run('INSERT INTO site_partners VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(updatedLogos)));
  }
  for(const row of events){
   if(row.id===excludedEventId)continue;
   const event=JSON.parse(row.data);
   if(!sameFile(event.image))continue;
   const status=event.removedDraftAt?'removed draft':event.status;
   describe('shoot-'+row.id,'Shoot flyer',event.title+(status?' · '+status:''),'#admin/shoots');
   updates.push(()=>run('UPDATE events SET data=? WHERE id=?',JSON.stringify({...event,image:'/assets/hero.jpg'}),row.id));
  }
  for(const user of users){
   const profile=JSON.parse(user.profile);
   const inPortfolio=Array.isArray(profile.portfolio)&&profile.portfolio.includes(id);
   if(profile.avatar!==id&&!inPortfolio)continue;
   const href=user.role==='admin'?'#admin/security':'#admin/members/'+encodeURIComponent(user.id);
   if(profile.avatar===id){
    describe('avatar-'+user.id,'Profile photo',user.name,href);
    profile.avatar='';
   }
   if(inPortfolio){
    describe('portfolio-'+user.id,'Selected Work',user.name,href);
    profile.portfolio=profile.portfolio.filter(photo=>photo!==id);
   }
   updates.push(()=>run('UPDATE users SET profile=? WHERE id=?',JSON.stringify(profile),user.id));
  }
  const uses=references.map(({type,label,href})=>({type,label,href}));
  return {uses,usageToken:references.length?digest(JSON.stringify([id,references])):'',async detach(){
   for(const update of updates)await update();
  }};
 }
 const removedDraftById=async eventId=>{
  const row=await one('SELECT data FROM events WHERE id=?',eventId);
  const event=row&&JSON.parse(row.data);
  check(event?.status==='draft'&&event.removedDraftAt&&!isTestCheckoutEvent(eventId)&&!isModelCheckoutTest(eventId),'Removed draft not found.',404);
  return {event,data:row.data};
 };
 const draftFlyerUpload=async event=>{
  const uploadId=event.image?.match(/^\/media\/([A-Za-z0-9_-]{1,100})$/)?.[1];
  return uploadId&&await one("SELECT id,purpose FROM uploads WHERE id=? AND purpose='event'",uploadId);
 };
 const getEvents=async({includeRemoved=false}={})=>(await all('SELECT data FROM events')).map(row=>JSON.parse(row.data))
  .filter(event=>!isTestCheckoutEvent(event.id)&&(includeRemoved||!event.removedDraftAt));
 const eventById=async id=>{
  const row=await one('SELECT data FROM events WHERE id=?',id);
  const event=row&&JSON.parse(row.data);
  check(event&&!event.removedDraftAt,'Shoot not found.',404);
  return event;
 };
 async function countedSpots(eventId,includeHolds=false,excludeOfferUser='') {
  const rows=await all(`SELECT u.role,COUNT(*) AS count FROM requests r JOIN users u ON u.id=r.user_id
   LEFT JOIN event_booking_intents b ON b.request_id=r.id LEFT JOIN event_payments p ON p.request_id=b.request_id
   WHERE r.event_id=? AND (r.status='approved' OR (?=1 AND r.status='pending' AND p.status='pending')) GROUP BY u.role`,eventId,Number(includeHolds));
  const counts={model:0,photographer:0,...Object.fromEntries(rows.map(row=>[row.role,Number(row.count)]))};
  if(includeHolds){
   const offers=await all(`SELECT w.role,COUNT(*) AS count FROM event_waitlists w JOIN users u ON u.id=w.user_id
    WHERE w.event_id=? AND w.status='offered' AND w.offer_until>? AND w.user_id<>? AND u.status='approved' AND u.role=w.role GROUP BY w.role`,eventId,Date.now(),excludeOfferUser);
   for(const row of offers)counts[row.role]+=Number(row.count);
  }
  return counts;
 }
 async function villaOffer(event,villa,role){
  const option=villa?.[role];
  if(!option)return null;
  const {n}=await one(`SELECT COUNT(*) AS n FROM event_villa_bookings v
   JOIN requests r ON r.id=v.request_id LEFT JOIN event_payments p ON p.request_id=r.id
   LEFT JOIN event_invoices i ON i.request_id=r.id
   WHERE r.event_id=? AND v.role=? AND (
    (r.status='approved' AND (p.request_id IS NULL OR (p.status='paid' AND p.refunded_cents<p.amount_cents)
     OR (p.status='expired' AND i.amount_cents=0 AND v.amount_cents=0)))
    OR (r.status='pending' AND p.status='pending'))`,event.id,role);
  return {priceCents:option.priceCents,remaining:Math.max(0,option.spots-n)};
 }
 const hasRoleSpots=event=>Number.isInteger(event.modelSpots)&&Number.isInteger(event.photographerSpots);
 function spotsLeft(event,approved) {
  const total=Math.max(0,event.capacity-approved.model-approved.photographer);
  if(!hasRoleSpots(event))return {total,model:total,photographer:total};
  return {total,model:Math.max(0,event.modelSpots-approved.model),photographer:Math.max(0,event.photographerSpots-approved.photographer)};
 }
 const noSpots=role=>`No more ${role} spots left.`;
 const sessionToken=req=>req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith('sw_session='))?.slice(11);
 const emailGate='EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id) AS requires_email_verification';
 const sessionLifetime=604800;
 const sessionForToken=async token=>token?
  await one(`SELECT u.*,${emailGate} FROM users u JOIN sessions s ON u.id=s.user_id WHERE s.token=? AND s.expires>?`,
   digest(token),Date.now())||null:null;
 const sessionUser=req=>{
  const token=sessionToken(req);
  return sessionForToken(/^[a-f0-9]{36}$/.test(token)?token:null);
 };
 const adminToken=req=>/^Bearer (swa_[a-f0-9]{36})$/i.exec(req.headers.authorization||'')?.[1];
 const mobileToken=req=>/^Bearer (swm_[a-f0-9]{36})$/i.exec(req.headers.authorization||'')?.[1];
 const cookie=(token,age=sessionLifetime)=>`sw_session=${token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${production?'; Secure':''}`;
 const maxFailures=5,lockDuration=15*60_000;
 function checkLock(row,onLockout){
  if(row?.failures!==maxFailures)return;
  const seconds=Math.ceil((Number(row.expires)-Date.now())/1000);
  if(seconds>0)throw Object.assign(error(429,'Too many incorrect passwords. Sign-in is locked for 15 minutes after the fifth attempt.'),{retryAfter:seconds,onLockout});
 }
 async function checkSignIn(address){
  checkLock(await one('SELECT failures,expires FROM login_failures WHERE address_hash=?',digest(address)));
 }
 async function failedSignIn(address,user){
  const now=Date.now();
  // Count simultaneous failures in one statement. Extra attempts cannot extend an active lock.
  await run('DELETE FROM login_failures WHERE expires<=?',now);
  const row=await one(`INSERT INTO login_failures(address_hash,failures,expires) VALUES(?,1,?)
   ON CONFLICT(address_hash) DO UPDATE SET
    failures=CASE WHEN login_failures.expires<=? THEN 1 ELSE login_failures.failures+1 END,
    expires=excluded.expires
   WHERE login_failures.failures<? OR login_failures.expires<=?
   RETURNING failures,expires`,digest(address),now+lockDuration,now,maxFailures,now);
  if(!row)await checkSignIn(address);
  // Only the attempt that created the lock receives a fifth failure from RETURNING.
  const notify=row?.failures===maxFailures&&user&&['approved','pending'].includes(user.status)&&!isModelCheckoutTest(user.id)
   ?()=>mailer.signInLocked(user,lockDuration/60_000):undefined;
  checkLock(row,notify);
  const left=maxFailures-(row?.failures??0);
  throw error(401,`Email or password is incorrect. ${left} ${left===1?'attempt':'attempts'} remaining.`);
 }
 async function createSession(u,{signedIn=false,mobile=false,adminMobile=false}={}){
  await clean();
  const token=(adminMobile?'swa_':mobile?'swm_':'')+id(),now=Date.now(),expires=now+(adminMobile?28_800:sessionLifetime)*1000;
  const insertSession=()=>run('INSERT INTO sessions VALUES(?,?,?)',digest(token),u.id,expires);
  if(signedIn){
   await db.exec('BEGIN IMMEDIATE');
   try{
    const current=await one('SELECT email,password,status,must_change,role FROM users WHERE id=?',u.id);
    check(current?.password===u.password&&current.email===u.email&&current.status===u.status&&current.must_change===u.must_change&&current.role===u.role,
     'The account changed. Sign in again.',409);
    // A concurrent fifth failure can arrive while the password is being verified.
    await checkSignIn(u.email);
    await run('DELETE FROM login_failures WHERE address_hash=?',digest(u.email));
    await insertSession();
    await run(`INSERT INTO user_logins(user_id,last_login_at) VALUES(?,?)
     ON CONFLICT(user_id) DO UPDATE SET last_login_at=excluded.last_login_at
     WHERE user_logins.last_login_at<excluded.last_login_at`,u.id,new Date(now).toISOString());
    await run('DELETE FROM account_inactivity_notices WHERE user_id=?',u.id);
    await db.exec('COMMIT');
   }catch(error){await db.exec('ROLLBACK');throw error;}
  }else await insertSession();
  return {token,expires};
 }
 const newSession=async(u,res,signedIn=false)=>{
  const {token}=await createSession(u,{signedIn});
  res.setHeader('Set-Cookie',cookie(token));
 };
 async function authenticate(req){
  const b=await body(req),address=email(b?.email);
  limit('login-ip:'+req.socket.remoteAddress,50);
  await checkSignIn(address);
  const user=await one(`SELECT u.*,${emailGate} FROM users u WHERE u.email=?`,address);
  const dummy='scrypt$4a55a8b9818bbc4fdc16154bc34eb773$'+'00'.repeat(64);
  const valid=await verifyPassword(b?.password,user?.password||dummy);
  if(!user||!valid)await failedSignIn(address,user);
  check(!['suspended','declined'].includes(user.status),'This account is not active. Contact the team.',403);
  return user;
 }

 const challengeHash=(credential,purpose,code)=>createHmac('sha256',credential).update(purpose+':'+code).digest('hex');
 async function consumeChallenge(credential,userId,purpose,code) {
  const row=await one('SELECT * FROM account_challenges WHERE user_id=? AND purpose=? AND expires>? AND attempts<5',userId,purpose,Date.now());
  if(!row)return null;
  if(!timingSafeEqual(Buffer.from(row.code_hash,'hex'),Buffer.from(challengeHash(credential,purpose,code),'hex'))){
   await run('UPDATE account_challenges SET attempts=attempts+1 WHERE user_id=? AND purpose=? AND code_hash=?',userId,purpose,row.code_hash);
   return null;
  }
  const removed=await run('DELETE FROM account_challenges WHERE user_id=? AND purpose=? AND code_hash=?',userId,purpose,row.code_hash);
  return removed.changes?row:null;
 }
 async function validateMemberRole(member,role) {
  check(['model','photographer'].includes(role),'Choose model or photographer.');
  if(role!==member.role){
   check(!await one('SELECT 1 FROM requests WHERE user_id=? LIMIT 1',member.id),
    'This member has shoot requests. Their account type is tied to those records.',409);
  }
 }
 async function deleteMemberAccount(member,{preserveAudit=false}={}) {
  const uid=member.id;
  const pending=await one(`SELECT 1 FROM event_payments p JOIN requests r ON r.id=p.request_id
   WHERE r.user_id=? AND p.status='pending' LIMIT 1`,uid);
  check(!pending,'A checkout is still pending. Contact the site team to close it before deleting this account.',409);
  for(const table of ['creative_preferences','creative_verifications','creative_unsubscribes','creative_deliveries']){
   await run('DELETE FROM '+table+' WHERE member_id=?',uid);
  }
  await run('DELETE FROM creative_favorites WHERE owner_id=? OR target_id=?',uid,uid);
  await run('DELETE FROM creative_referrals WHERE invitee=? OR referrer=?',uid,uid);
  await run('DELETE FROM creative_pairs WHERE sender=? OR recipient=?',uid,uid);
  await run('DELETE FROM creative_slots WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run('DELETE FROM creative_absences WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run('DELETE FROM event_release_signatures WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run('DELETE FROM event_default_release_signatures WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run('DELETE FROM event_release_documents WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run('DELETE FROM shoot_ratings WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run(`DELETE FROM shoot_peer_ratings WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)
   OR target_request_id IN (SELECT id FROM requests WHERE user_id=?)`,uid,uid);
  await run('DELETE FROM event_villa_bookings WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  // Keep payment references available for reconciliation after removing the member account.
  const hasPayments=await one('SELECT 1 FROM event_payments p JOIN requests r ON r.id=p.request_id WHERE r.user_id=? LIMIT 1',uid);
  if(hasPayments){
   const record='deleted-'+id(),now=new Date().toISOString();
   await run("INSERT INTO users(id,email,name,role,password,status,created) VALUES(?,?,'Deleted member',?,'','suspended',?)",
    record,record+'@records.invalid',member.role,now);
   await run(`UPDATE requests SET user_id=?,status='withdrawn',note='',updated=?
    WHERE user_id=? AND id IN (SELECT request_id FROM event_payments)`,record,now,uid);
  }
  await run('DELETE FROM event_booking_intents WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run('DELETE FROM event_invoices WHERE request_id IN (SELECT id FROM requests WHERE user_id=?)',uid);
  await run('DELETE FROM requests WHERE user_id=?',uid);
  for(const upload of await all('SELECT id,purpose FROM uploads WHERE owner=?',uid)){
   await uploadCleanup.queueUpload(upload.id,upload.purpose,uid);
  }
  if(!preserveAudit)await run('DELETE FROM audit WHERE actor=? OR detail=?',uid,uid);
  await run('DELETE FROM users WHERE id=?',uid);
 }
 async function updateAccountEmail(userId,address,keepSession){
  await run('UPDATE users SET email=? WHERE id=?',address,userId);
  await run('DELETE FROM email_verifications WHERE user_id=?',userId);
  if(keepSession)await run('DELETE FROM sessions WHERE user_id=? AND token<>?',userId,digest(keepSession));
  else await run('DELETE FROM sessions WHERE user_id=?',userId);
  await run('DELETE FROM resets WHERE user_id=?',userId);
  await run('DELETE FROM account_email_changes WHERE user_id=?',userId);
  await run('DELETE FROM account_challenges WHERE user_id=?',userId);
  await audit(userId,'account.email-changed','');
 }
 const rawBody=async(req,max=128*1024)=>{
  let size=0;
  const chunks=[];
  for await(const chunk of req){size+=chunk.length;check(size<=max,'Request too large.',413);chunks.push(chunk);}
  return Buffer.concat(chunks);
 };
 const body=async(req,max)=>{
  const raw=await rawBody(req,max);
  try{return JSON.parse(raw.toString()||'{}');}catch{throw error(400,'Invalid JSON request.');}
 };
 const mutation = (req,contentType='application/json') => {
  check(req.headers['x-sw-request'] === '1', 'Invalid request.', 403);
  const requestOrigin = req.headers.origin;
  if (requestOrigin) {
   const localOrigin = !production && requestOrigin === `http://${req.headers.host}`;
   check(allowedOrigins.has(requestOrigin) || localOrigin,
    'Request origin not allowed. Open the site at its configured URL or update APP_ORIGIN in the hosting settings.', 403);
  }
  const fetchSite = req.headers['sec-fetch-site'];
  check(!fetchSite || ['same-origin', 'none'].includes(fetchSite), 'Cross-site request blocked.', 403);
  check(req.headers['content-type']?.split(';')[0]===contentType, contentType==='video/mp4'?'Choose an MP4 video.':'JSON is required.',415);
 };
 const requireUser=(u,allowUnverified=false)=>{
  check(u,'Sign in to continue.',401);
  check(u.status!=='suspended'&&u.status!=='declined','This account is not active.',403);
  check(allowUnverified||!u.requires_email_verification,'Verify your email address before opening your dashboard.',403);
  return u;
 };
 const requireAdmin=u=>{requireUser(u);check(u.role==='admin'&&u.status==='approved'&&u.staff_level,'Admin access required.',403);check(!u.must_change,'Change your temporary password before managing the site.',403);};
 const canViewProfiles=user=>!!user&&(user.role!=='admin'||!!user.staff_level)&&!user.requires_email_verification&&!['declined','suspended'].includes(user.status);
 const requireStaff=(u,permission)=>{
  requireAdmin(u);
  check(canStaff(u,permission),'Your staff role does not have access to this action.',403);
 };
 const staffPagesInput=(level,pages)=>{
  if(pages===undefined||level==='admin')return null;
  check(Array.isArray(pages)&&pages.length<=Object.keys(staffPages).length&&pages.every(key=>typeof key==='string'&&Object.hasOwn(staffPages,key)),
   'Choose valid admin pages.');
  return JSON.stringify(Object.keys(staffPages).filter(key=>pages.includes(key)));
 };
 const canReadStaffMedia=(user,purpose)=>canStaff(user,'media')&&(purpose!=='profile'||canStaff(user,'members'))
  ||purpose==='profile'&&canStaff(user,'members')
  ||purpose==='event'&&canStaff(user,'shoots')
  ||(websiteImagePurposes.includes(purpose)||purpose==='slide-video')&&canStaff(user,'website');
 const profilePreviews=new Map();
 const blurredPreview=upload=>{
  if(profilePreviews.has(upload.id))return profilePreviews.get(upload.id);
  if(profilePreviews.size>=128)profilePreviews.delete(profilePreviews.keys().next().value);
  const preview=sharp(path.join(store.directory,'uploads',upload.filename),{limitInputPixels:16_000_000})
   .autoOrient().resize(12,15,{fit:'cover'}).webp().toBuffer().catch(()=>null);
  profilePreviews.set(upload.id,preview);
  return preview;
 };
 async function profileUrl(member,role=member.role) {
  const base=profileSlug(member.name);
  const read=()=>one('SELECT slug FROM profile_urls WHERE user_id=? AND role=? AND base=?',member.id,role,base);
  let row=await read();
  if(!row){
   for(const slug of [base,base+'--'+digest(member.id).slice(0,16)]){
    row=await one(`INSERT INTO profile_urls(user_id,role,base,slug) VALUES(?,?,?,?)
     ON CONFLICT DO NOTHING RETURNING slug`,member.id,role,base,slug)||await read();
    if(row)break;
   }
  }
  check(row,'Unable to create a profile link.',500);
  return '/'+role+'/'+encodeURIComponent(row.slug);
 }
 const rosterProfiles=(members,role)=>Promise.all(members.map(async member=>({...member,profileUrl:await profileUrl(member,role)})));
 const publicProfile=async(member,viewer,includeUrl=true)=>{
  const url=includeUrl?await profileUrl(member):undefined;
  const {experience,weightLbs,...profile}=JSON.parse(member.profile);
  if(member.role==='model'&&weightLbs!==undefined)profile.weightLbs=weightLbs;
  if(member.role!=='model')for(const {key} of modelAttributes)delete profile[key];
  const socials=socialFields({},profile);
  if(!canViewProfiles(viewer)){
   return {id:member.id,role:member.role,profileUrl:url,blurred:true,...(profile.avatar?{preview:'/api/member-preview/'+member.id}:{}),profile:{instagram:socials.instagram,x:socials.x,youtube:socials.youtube}};
  }
  return {id:member.id,name:member.name,role:member.role,profileUrl:url,verified:await community.verified(member.id),
   favorite:viewer&&['model','photographer'].includes(viewer.role)&&viewer.status==='approved'&&viewer.id!==member.id&&includeUrl
    ?!!await one('SELECT 1 FROM creative_favorites WHERE owner_id=? AND target_id=?',viewer.id,member.id):undefined,profile:{...profile,...socials}};
 };
 const canShowInvoiceQr=(request,payment)=>Boolean(siteOrigin&&request?.status==='approved'&&
  !isTestCheckoutEvent(request.event_id)&&payment?.status==='paid'&&payment.refunded_cents<payment.amount_cents);
 function eventForViewer(event,user,destinationTravel) {
  if(event.destinationTravelSetId){
   const {destinationTravelSetId,...details}=event;
   event={...details,destinationTravel};
  }
  if(canStaff(user,'shoots'))return event;
  if(event.destinationTravel?.villa){
   const {villa,...travel}=event.destinationTravel;
   event={...event,destinationTravel:travel};
  }
  const {priceCents,modelPriceCents,photographerPriceCents,modelSpots,photographerSpots,capacity,...details}=event;
  if(user?.role==='model'||user?.role==='photographer'){
   return {...details,admissionCents:admissionPrice(event,user.role)};
  }
  if(!user||user.role==='admin')return {...details,photographerPriceCents:admissionPrice(event,'photographer'),modelPriceCents:admissionPrice(event,'model')};
  return details;
 }
 async function createModelTestShoot(modelId) {
  const eventId='model-qa-'+id();
  const startsAt=new Date(Date.now()+7*86400_000).toISOString();
  const event={id:eventId,sandboxModelId:modelId,title:'Model checkout sandbox test',description:'Private Stripe sandbox test. No money is collected.',
   category:'Studio',location:'Private test shoot',status:'published',startsAt,year:startsAt.slice(0,4),
   capacity:1,modelSpots:1,photographerSpots:0,modelPriceCents:5000,photographerPriceCents:0,image:'/assets/hero.jpg'};
  await run('INSERT INTO events VALUES(?,?)',eventId,JSON.stringify(event));
 }
 function canBrowseShoot(event,user) {
  if(event.status==='draft'||isTestCheckoutEvent(event.id))return false;
  if(isModelCheckoutTest(user?.id))return payments.testMode&&event.sandboxModelId===user.id;
  return !isModelCheckoutTest(event.id);
 }
 const mobileShootVisible=event=>['published','archived'].includes(event.status)&&canBrowseShoot(event,null);
 function mobileShootSummary(event) {
  return {
   id:event.id,title:event.title,category:event.category,location:event.location||null,status:event.status,
   year:event.year||null,startsAt:event.startsAt||null,endsAt:event.endsAt||null,timeZone:event.timeZone||'America/Phoenix',imagePath:event.image,
   webPath:'/shoots/'+encodeURIComponent(event.id)
  };
 }
 async function mobileApi(req,res,url){
  const path=url.pathname;
  const match=path.match(/^\/api\/v1\/shoots\/([A-Za-z0-9_-]{1,100})$/);
  check(path==='/api/v1/site'||path==='/api/v1/shoots'||match,'API endpoint not found.',404);
  if(req.method!=='GET'){
   res.setHeader('Allow','GET');
   return send(res,{error:'Method not allowed.'},405);
  }
  if(path==='/api/v1/site'){
   const {branding,siteLogo}=await settings();
   return send(res,{site:{title:branding.title,logoPath:siteLogo,colors:branding.colors}});
  }
  if(match){
   const event=await eventById(match[1]);
   check(mobileShootVisible(event),'Shoot not found.',404);
   const row=event.destinationTravelSetId&&await one('SELECT data FROM destination_travel_sets WHERE id=?',event.destinationTravelSetId);
   const travel=row?JSON.parse(row.data):event.destinationTravel;
   return send(res,{shoot:{
    ...mobileShootSummary(event),description:event.description||'',schedule:event.schedule??[],
    admission:{currency:'USD',modelCents:admissionPrice(event,'model'),photographerCents:admissionPrice(event,'photographer')},
    destinationTravel:event.category==='Destination'?(travel??null):null,
    beforeBooking:event.category==='Destination'?(event.beforeBooking??null):null
   }});
  }
  const status=url.searchParams.get('status');
  check(status===null||['published','archived'].includes(status),'Status must be published or archived.');
  const eventDate=event=>Date.parse(event.startsAt||event.year)||0;
  const events=(await getEvents()).filter(event=>mobileShootVisible(event)&&(!status||event.status===status))
   .sort((a,b)=>eventDate(b)-eventDate(a)||a.id.localeCompare(b.id));
  const {page,pages,pageSize,offset}=paginate(url,events.length,25);
  return send(res,{shoots:events.slice(offset,offset+pageSize).map(mobileShootSummary),
   pagination:{page,pageSize,total:events.length,nextPage:page<pages?page+1:null}});
 }
 async function ratingAttendees(event){
  const rows=await all(`SELECT r.id AS request_id,u.id,u.name,u.role,u.profile,
   i.amount_cents AS invoice_cents,v.amount_cents AS villa_cents,p.status AS payment_status,
   p.amount_cents AS payment_cents,p.refunded_cents
   FROM requests r JOIN users u ON u.id=r.user_id
   LEFT JOIN event_invoices i ON i.request_id=r.id
   LEFT JOIN event_villa_bookings v ON v.request_id=r.id
   LEFT JOIN event_payments p ON p.request_id=r.id
   WHERE r.event_id=? AND r.status='approved' AND u.status='approved'
    AND u.role IN ('model','photographer') AND u.id NOT LIKE 'deleted-%' AND u.id NOT LIKE 'model-qa-%'
    AND NOT EXISTS (SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)
    AND NOT EXISTS (SELECT 1 FROM event_member_cancellations c WHERE c.request_id=r.id)
   ORDER BY u.role,u.name,u.id`,event.id);
  return rows.filter(row=>{
   const subtotal=(row.invoice_cents??admissionPrice(event,row.role))+(row.villa_cents??0);
   return row.payment_status==='paid'?row.refunded_cents<row.payment_cents:
    subtotal===0&&(!row.payment_status||row.payment_status==='expired');
  });
 }
 async function ratingContext(event,requestId,user,includeTargets=false){
  const window=ratingWindow(event);
  if(!canSubmitRatings(user)||!window||(!window.open&&!completedShoot(event)))return {};
  const people=await ratingAttendees(event);
  if(!people.some(person=>person.request_id===requestId&&person.id===user.id))return {};
  const {ratingDueOn,ratingDaysRemaining}=window;
  if(!window.open&&!window.expired)return {ratingOpensNextDay:true,ratingDueOn};
  const [eventReview,peerReviews]=await Promise.all([
   one('SELECT 1 FROM shoot_ratings WHERE request_id=?',requestId),
   all('SELECT target_request_id FROM shoot_peer_ratings WHERE request_id=?',requestId)
  ]);
  const submitted=new Set(peerReviews.map(review=>review.target_request_id));
  const targets=people.filter(person=>person.id!==user.id).map(person=>{
   const profile=JSON.parse(person.profile);
   return {id:person.id,name:person.name,role:person.role,avatar:profile.published?profile.avatar??null:null,
    submitted:submitted.has(person.request_id)};
  });
  return {ratingSubmitted:Boolean(eventReview),peerRatingsPending:targets.filter(target=>!target.submitted).length,
   ratingDueOn,ratingDaysRemaining,ratingExpired:window.expired,
   ...(includeTargets?{peerRatingTargets:targets}:{})};
 }
 async function memberRatingAlerts(user){
  if(!canSubmitRatings(user))return {pending:0,dueSoon:0};
  const bookings=await all(`SELECT r.id,e.data AS event_data FROM requests r JOIN events e ON e.id=r.event_id
   WHERE r.user_id=? AND r.status='approved'`,user.id);
  let pending=0,dueSoon=0;
  for(const booking of bookings){
   const event=JSON.parse(booking.event_data);
   if(!ratingsOpen(event))continue;
   const context=await ratingContext(event,booking.id,user);
   if(context.ratingSubmitted===false||context.peerRatingsPending>0){
    pending++;
    if(context.ratingDaysRemaining<=14)dueSoon++;
   }
  }
  return {pending,dueSoon};
 }
 const publicEvents=async user=>{
  const bookings=user&&user.role!=='admin'?await all(`SELECT r.id AS request_id,r.event_id,c.request_id AS cancelled FROM requests r
   LEFT JOIN event_payments p ON p.request_id=r.id
   LEFT JOIN event_member_cancellations c ON c.request_id=r.id
   LEFT JOIN event_invoices i ON i.request_id=r.id LEFT JOIN event_villa_bookings v ON v.request_id=r.id
   WHERE r.user_id=? AND (c.request_id IS NOT NULL OR (r.status='approved'
    AND (p.request_id IS NULL OR (p.status='paid' AND p.refunded_cents<p.amount_cents)
     OR (p.status='expired' AND i.amount_cents=0 AND COALESCE(v.amount_cents,0)=0))))`,user.id):[];
  const bookingsByEvent=new Map(bookings.map(row=>[row.event_id,row]));
  const events=(await getEvents()).filter(event=>canBrowseShoot(event,user));
  const travelSetsById=new Map(events.some(event=>event.destinationTravelSetId)?
   (await travelSets()).map(set=>[set.id,set.travel]):[]);
  return Promise.all(events.map(async event=>{
   const travel=travelSetsById.get(event.destinationTravelSetId);
   const details=eventForViewer(event,user,travel);
   if(user?.status==='approved'&&Object.hasOwn(oppositeShootRole,user.role)&&event.category==='Destination'&&
      event.status==='published'&&Date.parse(event.startsAt)>Date.now()){
    const offer=await villaOffer(event,travel?.villa,user.role);
    if(offer)details.villaOffer=offer;
   }
   const booking=bookingsByEvent.get(event.id);
   if(booking){
    details[booking.cancelled?'bookingCancelled':'alreadyAttending']=true;
    if(!booking.cancelled&&ratingsOpen(event)){
     const context=await ratingContext(event,booking.request_id,user);
     if(context.ratingSubmitted===false||context.peerRatingsPending>0)details.ratingRequestId=booking.request_id;
    }
   }
   const models=await rosterProfiles(await payments.attendingMembers(event.id,'model'),'model');
   details.attendingModels=canViewProfiles(user)?models:models.map(model=>({
    id:model.id,profileUrl:model.profileUrl,preview:model.avatar?'/api/member-preview/'+encodeURIComponent(model.id):null
   }));
   if(event.status!=='published'||Date.parse(event.startsAt)<=Date.now())return details;
   const waitlist=user&&['model','photographer'].includes(user.role)?await operations.waitlistFor(event.id,user.id):null;
   const spots=spotsLeft(event,await countedSpots(event.id,true,waitlist?.status==='offered'?user.id:''));
   const waiting=await all("SELECT DISTINCT w.role FROM event_waitlists w JOIN users u ON u.id=w.user_id WHERE w.event_id=? AND w.status='waiting' AND u.status='approved' AND u.role=w.role AND NOT EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)",event.id);
   const queued=role=>waitlist?.status!=='offered'&&waiting.some(row=>row.role===role);
   return {...details,...(waitlist?{waitlist}:{}),availability:{
    remaining:spots.total<6?spots.total:null,modelFull:spots.model===0||queued('model'),photographerFull:spots.photographer===0||queued('photographer')
   }};
  }));
 };
 const validateUploadRef=async(ref,u,purpose)=>{if(!ref)return;const record=await one('SELECT * FROM uploads WHERE id=?',ref);check(record&&record.owner===u.id&&record.purpose===purpose,'Choose an image uploaded to this account.');};
 function normalizeDestinationTravel(travel) {
  const destinationTravel={
   meetingPoint:text(travel?.meetingPoint,240),
   mapUrl:web(text(travel?.mapUrl,1000)),
   airport:text(travel?.airport,160),
   transportation:text(travel?.transportation,1200),
   arrival:text(travel?.arrival,1200)
  };
  const idRequirement=text(travel.idRequirement,40);
  check(['','none','photo-id','passport','passport-or-id'].includes(idRequirement),'Choose an ID requirement.');
  for(const [key,value] of Object.entries({
   flightInfo:text(travel.flightInfo,1200),flightUrl:web(text(travel.flightUrl,1000)),
   hotelName:text(travel.hotelName,160),hotelInfo:text(travel.hotelInfo,1200),hotelUrl:web(text(travel.hotelUrl,1000)),
   rideUrl:web(text(travel.rideUrl,1000)),idRequirement,idNotes:text(travel.idNotes,1200)
  })){
   if(value)destinationTravel[key]=value;
  }
  if(travel.villa!=null){
   const villa={};
   for(const role of ['model','photographer']){
    const {priceCents,spots}=travel.villa[role]??{};
    check(Number.isInteger(priceCents)&&(priceCents===0||priceCents>=50)&&priceCents<=99_999_999,
     'Enter a villa price of at least $0.50 or zero for each role.');
    check(Number.isInteger(spots)&&spots>=0&&spots<=10_000,'Enter a whole number of villa spots for each role, from 0 to 10,000.');
    villa[role]={priceCents,spots};
   }
   destinationTravel.villa=villa;
  }
  return destinationTravel;
 }
 const travelSets=async()=>(await all('SELECT id,name,data FROM destination_travel_sets ORDER BY LOWER(name),id'))
  .map(({id,name,data})=>({id,name,travel:JSON.parse(data)}));
 const eventData=async(b,eventId,previous={})=>{
  const e={id:eventId,title:text(b.title,160),description:text(b.description,5000),category:text(b.category,60)||'Studio',location:text(b.location,200),status:b.status,startsAt:text(b.startsAt??previous.startsAt,50),capacity:Number(b.capacity??previous.capacity),image:text(b.image,200),year:text(b.year,4)};
  if(e.category==='Destination'){
   const booking={...previous.beforeBooking,...b.beforeBooking};
   const beforeBooking=Object.fromEntries(Object.entries({
    included:text(booking.included,2000),
    arrivalWindow:text(booking.arrivalWindow,300),
    departureWindow:text(booking.departureWindow,300),
    modelPacking:text(booking.modelPacking,2000),
    photographerPacking:text(booking.photographerPacking,2000)
   }).filter(([,value])=>value));
   if(Object.keys(beforeBooking).length)e.beforeBooking=beforeBooking;
   const selected=b.destinationTravelSetId??previous.destinationTravelSetId;
   if(selected){
    check(typeof selected==='string'&&await one('SELECT id FROM destination_travel_sets WHERE id=?',selected),
     'Choose an available destination travel set.');
    e.destinationTravelSetId=selected;
   }else if(b.destinationTravelSetId!==''){
    const travel=normalizeDestinationTravel({...previous.destinationTravel,...b.destinationTravel});
    if(Object.values(travel).some(Boolean))e.destinationTravel=travel;
   }
  }
  const timeZone=b.timeZone??previous.timeZone??'';
  const formatter=timeZone===''?null:shootTimeFormatter(timeZone);
  if(timeZone)e.timeZone=timeZone;
  if(b.schedule!==undefined||previous.schedule){
   e.schedule=readSchedule(b.schedule??previous.schedule);
   const bounds=e.schedule.map(day=>{
    const start=formatter?localShootTime(day.date,day.startTime,formatter):`${day.date}T${day.startTime}:00-07:00`;
    const end=formatter?localShootTime(day.date,day.endTime,formatter):`${day.date}T${day.endTime}:00-07:00`;
    return {start,end};
   });
   e.startsAt=bounds[0]?.start??'';
   e.endsAt=bounds.at(-1)?.end??'';
  }
  const validPrice=value=>Number.isInteger(value)&&(value===0||value>=50)&&value<=99999999;
  const defaultPrice=b.priceCents===undefined?undefined:Number(b.priceCents);
  for(const [field,role,label] of [
   ['photographerPriceCents','photographer','Photographer'],
   ['modelPriceCents','model','Model']
  ]){
   const value=Number(b[field]??defaultPrice??admissionPrice(previous,role));
   check(validPrice(value),`${label} admission must be at least $0.50, or zero for free admission.`);
   e[field]=value;
  }
  e.priceCents=defaultPrice??previous.priceCents??e.modelPriceCents;
  const approved=await countedSpots(e.id,true);
  if(b.modelSpots!==undefined||b.photographerSpots!==undefined||hasRoleSpots(previous)){
   for(const [field,role,label] of [['modelSpots','model','Model'],['photographerSpots','photographer','Photographer']]){
    const spots=b[field]??previous[field];
    check(Number.isInteger(spots)&&spots>=0&&spots<=10000,`${label} spots must be a whole number from 0 to 10,000.`);
    check(spots>=approved[role],`${label} spots cannot be lower than the number confirmed or held for checkout.`);
    e[field]=spots;
   }
   e.capacity=e.modelSpots+e.photographerSpots;
  }
  check(e.title,'Enter a shoot title.');check(['draft','published','archived'].includes(e.status),'Choose a valid shoot status.');check(Number.isInteger(e.capacity)&&e.capacity>0&&e.capacity<=10000,'Capacity must be 1–10,000.');
  check(validPrice(e.priceCents),'Set a USD price of at least $0.50, or zero for free admission.');
  if(e.startsAt)check(!Number.isNaN(Date.parse(e.startsAt)),'Enter a valid start date.');
  if(e.status==='published')check(e.startsAt&&Date.parse(e.startsAt)>Date.now()&&e.location,'Published shoots need a future date and location.');
  check(e.capacity>=approved.model+approved.photographer,'Capacity cannot be lower than the number confirmed or held for checkout.');
  if(e.image.startsWith('/media/assets/')){
   const image=await bundledMediaFile(e.image.slice('/media/assets/'.length));
   check(image&&websiteImageMimes.includes(image.mime),'Choose a bundled flyer image.');
  }else if(e.image.startsWith('/media/')){
   const upload=await one('SELECT purpose,mime FROM uploads WHERE id=?',e.image.slice(7));
   check(upload?.purpose==='event'&&websiteImageMimes.includes(upload.mime),'Choose an event flyer.');
  }
  else check(['/assets/flyer-turkey.jpg','/assets/flyer-spring.jpg','/assets/flyer-frosty.jpg','/assets/hero.jpg','/assets/pool.jpg','/assets/studio.jpg'].includes(e.image),'Choose a flyer image.');
  e.year=e.schedule?.[0]?.date.slice(0,4)??(e.startsAt?e.startsAt.slice(0,4):(/^\d{4}$/.test(e.year)?e.year:String(new Date().getFullYear())));return e;
 };
 // Older tabs still expect a checkout URL. Reload the app on its own checkout page.
 const checkoutResponse=(requestId,checkout)=>({
  ...checkout,url:checkout.url??'/?resume=checkout#checkout/'+encodeURIComponent(requestId)
 });
 const lockoutEligible=`u.status IN ('approved','pending') AND u.id NOT LIKE 'deleted-%'
  AND (u.role IN ('model','photographer') OR (u.role='admin' AND a.enabled=1 AND ?=1))`;
 async function currentLockouts(viewer){
  requireStaff(viewer,'admin-operations');
  const now=Date.now();
  const locks=await all('SELECT address_hash,failures,expires FROM login_failures WHERE failures>=? AND expires>? ORDER BY expires',maxFailures,now);
  const accounts=[];
  if(locks.length){
   // Resolve only known accounts. Never expose unmatched sign-in attempts or address hashes.
   const users=await all(`SELECT u.id,u.name,u.email,u.role FROM users u
    LEFT JOIN staff_access a ON a.user_id=u.id WHERE ${lockoutEligible}`,Number(canStaff(viewer,'staff')));
   const directory=new Map(users.map(person=>[digest(person.email),person]));
   for(const lock of locks){
    const account=directory.get(lock.address_hash);
    if(account)accounts.push({...account,expires:Number(lock.expires),failures:lock.failures});
   }
  }
  return {accounts,now};
 }
 const unreadNotifications=async user=>{
  if(user.role==='admin')return Number((await one(
   "SELECT COUNT(*) AS total FROM notification_replies WHERE author_role='member' AND read_at IS NULL"
  )).total);
  return Number((await one(`SELECT (
    (SELECT COUNT(*) FROM member_notifications WHERE recipient_id=? AND read_at IS NULL) +
    (SELECT COUNT(*) FROM notification_replies r JOIN member_notifications n ON n.id=r.notification_id
     WHERE n.recipient_id=? AND r.author_role='admin' AND r.read_at IS NULL)
   ) AS total`,user.id,user.id)).total);
 };
 const threadSummaries=`SELECT n.id,n.subject,n.message,n.created,n.read_at,n.recipient_id,u.name AS recipient,
  COALESCE((SELECT MAX(r.created) FROM notification_replies r WHERE r.notification_id=n.id),n.created) AS latest,
  (SELECT COUNT(*) FROM notification_replies r WHERE r.notification_id=n.id AND r.author_role=? AND r.read_at IS NULL) AS unread_replies
  FROM member_notifications n JOIN users u ON u.id=n.recipient_id`;
 const send=(res,data,status=200)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(data));};
 const operations=createOperations(store,{payments,mailer,siteOrigin,releaseBranding,eventById,getEvents,countedSpots,spotsLeft,check,requireUser,requireStaff,body,send,text});
 const creativeOptions={...operations,store,payments,mailer,siteOrigin,releaseBranding,eventById,getEvents,check,requireUser,requireStaff,body,send,text,completedShoot,profileUrl,limit,shootTimeFormatter,localShootTime,eventData};
 const community=createCommunity(store,creativeOptions);
 const studio=createStudio(store,creativeOptions,community);
 // Explicitly share only member handlers with native clients. Admin and
 // browser account-security routes keep their separate cookie boundary.
 function mobileMemberRoute(path,method){
  const fixed={
   'POST /api/v1/auth/sign-in':'/api/login',
   'POST /api/v1/auth/sign-out':'/api/logout',
   'POST /api/v1/auth/sign-up':'/api/signup',
   'POST /api/v1/auth/forgot-password':'/api/forgot-password',
   'POST /api/v1/auth/reset-password':'/api/reset-password',
   'POST /api/v1/auth/verify-email':'/api/verify-email',
   'POST /api/v1/me/email-verification':'/api/email-verification',
   'POST /api/v1/me/password':'/api/password',
   'GET /api/v1/locations':'/api/locations',
   'GET /api/v1/me':'/api/me',
   'PATCH /api/v1/me/profile':'/api/profile',
   'POST /api/v1/me/photos':'/api/uploads',
   'GET /api/v1/bookings':'/api/my-requests',
   'GET /api/v1/payments':'/api/my-requests',
   'POST /api/v1/bookings':'/api/requests',
   'POST /api/v1/checkout':'/api/billing/checkout'
  };
  const key=method+' '+path;
  if(Object.hasOwn(fixed,key))return fixed[key];
  const account=path.match(/^\/api\/v1\/me(\/account\/(?:email|delete)\/(?:code|confirm))$/);
  if(account&&method==='POST')return '/api'+account[1];
  const photo=path.match(/^\/api\/v1\/me\/photos\/([a-f0-9]{36})$/);
  if(photo&&['GET','HEAD'].includes(method))return '/media/'+photo[1];
  const booking=path.match(/^\/api\/v1\/bookings\/([A-Za-z0-9_-]{1,100})(?:\/(qr|cancel))?$/);
  if(!booking)return null;
  const [,id,action]=booking;
  if(!action&&method==='GET')return '/api/my-requests/'+id;
  if(action==='qr'&&['GET','HEAD'].includes(method))return '/api/my-requests/'+id+'/qr';
  if(action==='cancel'&&method==='POST')return '/api/requests/'+id+'/cancel-attendance';
  return null;
 }
 // Only the explicitly listed operations accept a native administrator session.
 const adminRead=/^(?:staff|overview|members(?:\/[A-Za-z0-9_-]{1,100}\/preview)?|payments|removed-drafts|activity|media(?:\/(?:assets\/)?[A-Za-z0-9_.-]{1,121})?|events\/[A-Za-z0-9_-]{1,100}\/(?:preview|attendees)|notifications|destination-travel|slides|partners|maintenance|branding|checkout-fees|discounts(?:\/[A-Z0-9_-]{3,32}\/qr)?|email-templates)$/;
 const adminWrite={
  POST:/^(?:staff(?:\/[A-Za-z0-9_-]{1,100}\/setup)?|events(?:\/[A-Za-z0-9_-]{1,100}\/draft-disposition)?|payments\/(?:connection|[A-Za-z0-9_-]{1,100}\/(?:cancel|refund))|reset\/[A-Za-z0-9_-]{1,100}|destination-travel|notifications|slides\/video)$/,
  PATCH:/^(?:staff\/[A-Za-z0-9_-]{1,100}|(?:events|requests|users)\/[A-Za-z0-9_-]{1,100}|members\/[A-Za-z0-9_-]{1,100}(?:\/role)?|destination-travel\/[a-f0-9]{36}|email-templates\/[A-Za-z0-9_-]{1,100}|slides|partners|maintenance|settings|checkout-fees|discounts|payments\/embedded)$/,
  DELETE:/^(?:members|media|email-templates)\/[A-Za-z0-9_-]{1,100}$/
 };
 function mobileAdminRoute(path,method){
  if(path==='session')return ({GET:'/api/me',POST:'/api/login',DELETE:'/api/logout'})[method];
  if(path==='password'&&method==='POST')return '/api/password';
  if(path==='uploads'&&method==='POST')return '/api/uploads';
  const file=path.match(/^files\/([a-f0-9]{36})$/);
  if(file&&['GET','HEAD'].includes(method))return '/media/'+file[1];
  const thread=path.match(/^notifications\/([a-z0-9-]{1,100})$/i);
  if(thread&&['GET','POST','PATCH'].includes(method))return '/api/notifications/'+thread[1];
  if((method==='GET'?adminRead:adminWrite[method])?.test(path))return '/api/admin/'+path;
  return null;
 }
 async function handle(req,res,url){
  const incomingPath=url.pathname,method=req.method;
  if(!incomingPath.startsWith('/api/')&&!incomingPath.startsWith('/media/'))return false;
  try{
   const mobile=incomingPath.startsWith('/api/v1/');
   const adminMobile=incomingPath.startsWith('/api/v1/admin/');
   const adminPath=adminMobile?mobileAdminRoute(incomingPath.slice('/api/v1/admin/'.length),method):null;
   if(adminMobile)check(adminPath,'Admin API endpoint not found.',404);
   const memberPath=mobile&&!adminMobile?mobileMemberRoute(incomingPath,method):null;
   const directoryPath=mobile&&method==='GET'&&incomingPath.match(/^\/api\/v1\/members(?:\/[A-Za-z0-9_-]{1,100})?$/)
    ?incomingPath.replace('/api/v1/','/api/'):null;
   if(mobile&&!adminPath&&!memberPath&&!directoryPath)return await mobileApi(req,res,url);
   const p=adminPath??memberPath??directoryPath??incomingPath;
   const bearer=adminMobile?adminToken(req):directoryPath?(adminToken(req)??mobileToken(req)):mobile?mobileToken(req):null;
   if(p==='/api/billing/webhook'&&method==='POST'){
    const decision=await payments.webhook(await rawBody(req,1024*1024),req.headers['stripe-signature']);
    send(res,{ok:true});
    if(decision)return ()=>mailer.attendanceDecision(decision);
    return;
   }
   if(p==='/api/locations'&&method==='GET')return send(res,{locations:findLocations(text(url.searchParams.get('q'),120))});
   const viewer=await staffIdentity(store,mobile?await sessionForToken(bearer):await sessionUser(req));
   const directoryAccess=canStaff(viewer,'members')||(!viewer?.must_change&&['model','photographer'].includes(viewer?.role));
   const u=directoryPath&&!directoryAccess?null:viewer;
   if(adminMobile&&p!=='/api/login'&&p!=='/api/logout')requireAdmin(u);
   const publicAuth=['/api/login','/api/logout','/api/signup','/api/forgot-password','/api/reset-password','/api/verify-email'];
   if(mobile&&!adminMobile&&!directoryPath&&!publicAuth.includes(p)){
    requireUser(u,p==='/api/me'||p==='/api/email-verification');
    check(u.role==='model'||u.role==='photographer','Member access required.',403);
    check(['/api/me','/api/email-verification','/api/password'].includes(p)||!u.must_change,'Change your temporary password first.',403);
   }
   if(!['GET','HEAD'].includes(method)){
    mutation(req,p==='/api/admin/slides/video'&&method==='POST'?'video/mp4':'application/json');
    const admin=canStaff(u,'overview');
    const staffSetup=p==='/api/password'&&u?.role==='admin'&&u.status==='approved'&&u.staff_level;
    if(!admin&&!staffSetup&&!['/api/login','/api/logout','/api/support','/api/reset-password','/api/account/email-change/confirm'].includes(p)){
     check(!await maintenanceEnabled(),'Maintenance is in progress. Member changes are temporarily paused.',503);
    }
   }
   if(p.startsWith('/api/creative/'))return community.memberRoute(p,method,u,req,res);
   if(p.startsWith('/api/admin/studio/'))return studio.routes(p,method,u,req,res,url);
   if(p.startsWith('/api/operations/'))return operations.memberRoutes(p,method,u,req,res);
   if(p==='/api/admin/operations'||p.startsWith('/api/admin/operations/'))return operations.adminRoutes(p,method,u,req,res,url);
   if(p==='/api/public'&&method==='GET'){
    const {serviceCents,processingBps}=await payments.feeSettings();
    return send(res,{events:await publicEvents(u),modelAttributes,priceRole:u?.role??null,settings:await settings(),slides:await slides(),partners:await partners(),partnerColumns:await siteControl('partnerColumns')??null,maintenance:await maintenanceEnabled(),paymentsEnabled:payments.configured,paymentsTestMode:payments.testMode,serviceFeeCents:serviceCents,processingFeeRate:processingBps/10_000});
   }
   if(p==='/api/support'&&['GET','POST'].includes(method)){
    requireUser(u);
    if(method==='GET')return send(res,{categories:supportCategories});
    limit('support:'+u.id,5);
    check(mailer.configured,'Support email is temporarily unavailable.',503);
    const input=await body(req),category=text(input.category,30);
    const subject=text(input.subject,121),message=text(input.message,4001),reference=text(input.reference,161);
    check(Object.hasOwn(supportCategories,category),'Choose a problem category.');
    check(subject&&subject.length<=120,'Enter a subject of up to 120 characters.');
    check(message&&message.length<=4000,'Describe the issue in up to 4,000 characters.');
    check(reference.length<=160,'Enter a reference of up to 160 characters.');
    const {contactEmail}=await settings();
    return async()=>{
     const sent=await mailer.supportRequest(contactEmail,u,{category:supportCategories[category],subject,message,reference});
     if(!sent)return send(res,{error:'Your request could not be sent. Try again shortly.'},503);
     return send(res,{ok:true});
    };
   }
   if(p==='/api/me'&&method==='GET')return send(res,{user:publicUser(u)});
   if(p==='/api/notifications/unread'&&method==='GET'){
    if(u?.role==='admin')requireStaff(u,'notifications');else requireUser(u);
    const summary={unread:await unreadNotifications(u)};
    if(u.role!=='admin')summary.ratingAlerts=await memberRatingAlerts(u);
    else if(canStaff(u,'admin-operations')){
     // Keep names, addresses and account IDs off the badge endpoint.
     const {accounts,now}=await currentLockouts(u);
     summary.lockouts={count:accounts.length,nextExpiryMs:accounts.length?accounts[0].expires-now:0};
    }
    return send(res,summary);
   }
   if(p==='/api/notifications'&&method==='GET'){
    requireUser(u);
    const {total}=await one('SELECT COUNT(*) AS total FROM member_notifications WHERE recipient_id=?',u.id);
    const {page,pages,pageSize,offset}=paginate(url,total,25);
    const messages=await all(`${threadSummaries} WHERE n.recipient_id=? ORDER BY latest DESC,n.id DESC LIMIT ? OFFSET ?`,'admin',u.id,pageSize,offset);
    return send(res,{messages,page,pages,unread:await unreadNotifications(u)});
   }
   const notificationThread=p.match(/^\/api\/notifications\/([a-z0-9-]{1,100})$/i);
   if(notificationThread&&['GET','POST','PATCH'].includes(method)){
    const admin=u?.role==='admin';
    if(admin)requireStaff(u,'notifications');else requireUser(u);
    const thread=await one(`SELECT n.*,u.name AS recipient,u.role,u.status FROM member_notifications n
     JOIN users u ON u.id=n.recipient_id WHERE n.id=?`,notificationThread[1]);
    check(thread&&(admin||thread.recipient_id===u.id),'Notification not found.',404);
    if(method==='GET'){
     const replies=await all('SELECT id,author_role,message,created FROM notification_replies WHERE notification_id=? ORDER BY created,id',thread.id);
     return send(res,{thread,replies});
    }
    const input=await body(req);
    if(method==='POST'){
     const message=text(input.message,4001);
     check(message&&message.length<=4000,'Enter a reply of up to 4,000 characters.');
     check(['approved','pending'].includes(thread.status),'This member account is inactive.',409);
     limit('notification-reply:'+u.id,30);
     await run('INSERT INTO notification_replies(id,notification_id,author_role,message,created) VALUES(?,?,?,?,?)',
      id(),thread.id,admin?'admin':'member',message,new Date().toISOString());
     return send(res,{ok:true},201);
    }
    const now=new Date().toISOString();
    if(!admin)await run('UPDATE member_notifications SET read_at=COALESCE(read_at,?) WHERE id=? AND recipient_id=?',now,thread.id,u.id);
    if(input.through){
     const marker=await one('SELECT id,created FROM notification_replies WHERE id=? AND notification_id=?',text(input.through,100),thread.id);
     if(marker)await run(`UPDATE notification_replies SET read_at=? WHERE notification_id=? AND author_role=? AND read_at IS NULL
      AND (created<? OR (created=? AND id<=?))`,now,thread.id,admin?'member':'admin',marker.created,marker.created,marker.id);
    }
    return send(res,{unread:await unreadNotifications(u)});
   }
   if(p==='/api/signup'&&method==='POST'){
    limit('signup:'+req.socket.remoteAddress,10);
    const input=await body(req),address=email(input.email),{name,firstName,lastName}=memberName(input,{},'',true);
    check(['model','photographer'].includes(input.role),'Choose model or photographer.');
    check(!await one('SELECT 1 FROM users WHERE email=?',address),'This email is already registered.');
    const password=await hashPassword(input.password);
    check(mailer.configured,'Signup is temporarily unavailable because verification email is offline.',503);
    const uid=id();
    let user,verificationToken;
    await db.exec('BEGIN IMMEDIATE');
    try{
     check(!await one('SELECT 1 FROM users WHERE email=?',address),'This email is already registered.');
     await run('INSERT INTO users(id,email,name,role,password,profile,created) VALUES(?,?,?,?,?,?,?)',
      uid,address,name,input.role,password,JSON.stringify({firstName,lastName,published:true}),new Date().toISOString());
     await run('INSERT INTO signup_verifications(user_id) VALUES(?)',uid);
     await community.register(uid,input);
     verificationToken=await issueVerification(uid);
     user=await one(`SELECT u.*,${emailGate} FROM users u WHERE u.id=?`,uid);
     await audit(uid,'account.created',input.role);
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    let mobileSession;
    if(mobile){
     const {token,expires}=await createSession(user,{mobile:true});
     mobileSession={accessToken:token,expiresAt:new Date(expires).toISOString()};
    }else await newSession(user,res);
    return async()=>{
     const verificationEmailSent=await mailer.signup(user,verificationToken);
     send(res,{user:publicUser(user),verificationEmailSent,...mobileSession},201);
    };
   }
   if(p==='/api/login'&&method==='POST'){
    const user=await staffIdentity(store,await authenticate(req));
    if(user.role==='admin')check(user.staff_level,'This staff account has no active access.',403);
    if(adminMobile){
     requireAdmin(user);
     const {token,expires}=await createSession(user,{signedIn:true,adminMobile:true});
     return send(res,{accessToken:token,expiresAt:new Date(expires).toISOString(),user:{name:user.name,role:user.role,staffLevel:user.staff_level,staffPermissions:permissionsFor(user.staff_level,user.staff_pages)}});
    }
    if(mobile){
     check(user.role==='model'||user.role==='photographer','Member access required.',403);
     const {token,expires}=await createSession(user,{signedIn:true,mobile:true});
     return send(res,{accessToken:token,tokenType:'Bearer',expiresAt:new Date(expires).toISOString(),user:publicUser(user)});
    }
    await newSession(user,res,true);
    return send(res,{user:publicUser(user)});
   }
   if(p==='/api/logout'&&(method==='POST'||adminMobile&&method==='DELETE')){
    const token=mobile?bearer:sessionToken(req);
    if(token&&(mobile||/^[a-f0-9]{36}$/.test(token)))await run('DELETE FROM sessions WHERE token=?',digest(token));
    if(!mobile)res.setHeader('Set-Cookie',cookie('',0));
    return send(res,{ok:true});
   }
   if(p==='/api/password'&&method==='POST'){
    requireUser(u);limit('password:'+u.id,12);const b=await body(req);check(await verifyPassword(b.current,u.password),'Current password is incorrect.',400);const hash=await hashPassword(b.password);await run('UPDATE users SET password=?,must_change=0 WHERE id=?',hash,u.id);await run('DELETE FROM login_failures WHERE address_hash=?',digest(u.email));await run('DELETE FROM sessions WHERE user_id=?',u.id);await run('DELETE FROM resets WHERE user_id=?',u.id);await run('DELETE FROM account_email_changes WHERE user_id=?',u.id);if(!mobile)await newSession(u,res);await audit(u.id,'password.changed','');return send(res,{ok:true});
   }
   if(p==='/api/account/email-change'&&method==='POST'){
    requireUser(u);
    check(!u.must_change,'Change your temporary password first.',403);
    limit('email-change:'+u.id,4);
    check(mailer.configured,'Account verification email is temporarily unavailable.',503);
    const input=await body(req),address=email(input.email),token=id(),hash=digest(token);
    check(await verifyPassword(input.password,u.password),'Current password is incorrect.');
    check(address!==u.email,'Enter a different email address.');
    await db.exec('BEGIN IMMEDIATE');
    try{
     const account=await one('SELECT email,password FROM users WHERE id=?',u.id);
     check(account?.email===u.email&&account.password===u.password,'Your account changed. Sign in again and retry.',409);
     check(!await one('SELECT 1 FROM users WHERE email=?',address),'That email address is already in use.',409);
     await run(`INSERT INTO account_email_changes VALUES(?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET token=excluded.token,current_email=excluded.current_email,
      new_email=excluded.new_email,expires=excluded.expires`,u.id,hash,u.email,address,Date.now()+60*60_000);
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return async()=>{
     if(!await mailer.confirmEmailChange(u,address,token)){
      await run('DELETE FROM account_email_changes WHERE user_id=? AND token=?',u.id,hash);
      return send(res,{error:'The confirmation email could not be sent. Try again shortly.'},503);
     }
     return send(res,{ok:true});
    };
   }
   if(p==='/api/account/email-change/confirm'&&method==='POST'){
    limit('email-change-confirm:'+req.socket.remoteAddress,20);
    const input=await body(req),hash=digest(text(input.token,100));
    await db.exec('BEGIN IMMEDIATE');
    try{
     const change=await one(`SELECT c.*,u.status,u.role,u.must_change FROM account_email_changes c
      JOIN users u ON u.id=c.user_id WHERE c.token=? AND c.expires>? AND u.email=c.current_email`,hash,Date.now());
     check(change&&['pending','approved'].includes(change.status)&&!change.must_change,'This email change link is invalid, expired, or already used.');
     if(change.role==='admin'){
      check(await one('SELECT 1 FROM staff_access WHERE user_id=? AND enabled=1',change.user_id),'This account cannot change its email.',403);
     }else check(!await maintenanceEnabled(),'Maintenance is in progress. Member changes are temporarily paused.',503);
     check(!await one('SELECT 1 FROM users WHERE email=?',change.new_email),'That email address is already in use.',409);
     const consumed=await run('DELETE FROM account_email_changes WHERE user_id=? AND token=?',change.user_id,hash);
     check(consumed.changes,'This email change link has already been used.');
     await updateAccountEmail(change.user_id,change.new_email);
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return send(res,{ok:true});
   }
   const accountActionRoute=p.match(/^\/api\/account\/(delete|email)\/(code|confirm)$/);
   if(accountActionRoute&&method==='POST'){
    requireUser(u);
    check(!u.must_change,'Change your temporary password first.',403);
    const [,purpose,step]=accountActionRoute;
    const deleting=purpose==='delete';
    check(deleting||mobile,'Open Account Settings to request an email change.',400);
    const credential=mobile?bearer:sessionToken(req);
    if(deleting)check(u.role!=='admin','Member access required.',403);
    const input=await body(req);
    if(step==='code'){
     limit('account-code:'+purpose+':'+u.id,4);
     check(mailer.configured,'Account verification email is temporarily unavailable.',503);
     const address=deleting?u.email:email(input.email);
     if(!deleting){
      check(await verifyPassword(input.password,u.password),'Current password is incorrect.');
      check(address!==u.email,'Enter a different email address.');
      check(!await one('SELECT 1 FROM users WHERE email=?',address),'That email address is already in use.',409);
     }
     const code=String(randomInt(10_000_000,100_000_000)),hash=challengeHash(credential,purpose,code);
     await run(`INSERT INTO account_challenges(user_id,purpose,code_hash,address,expires) VALUES(?,?,?,?,?)
      ON CONFLICT(user_id,purpose) DO UPDATE SET code_hash=excluded.code_hash,address=excluded.address,expires=excluded.expires,attempts=0`,
      u.id,purpose,hash,address,Date.now()+15*60_000);
     return async()=>{
      if(!await mailer.accountCode(purpose,u.email,code)){
       await run('DELETE FROM account_challenges WHERE user_id=? AND purpose=? AND code_hash=?',u.id,purpose,hash);
       return send(res,{error:'The verification email could not be sent. Try again shortly.'},503);
      }
      return send(res,{ok:true,address:u.email});
     };
    }
    const code=text(input.code,20);
    check(/^\d{8}$/.test(code),'Enter the eight-digit verification code.');
    let member,challenge;
    await db.exec('BEGIN IMMEDIATE');
    try{
     member=mobile?await sessionForToken(bearer):await sessionUser(req);
     requireUser(member);
     check(!member.must_change&&(!deleting||member.role!=='admin'),'This account cannot perform that action.',403);
     challenge=await consumeChallenge(credential,member.id,purpose,code);
     if(challenge){
      if(deleting){
       check(challenge.address===member.email,'Request a new verification code for your current email address.');
       // An attempt without a saved session has not released a payment form.
       await run(`UPDATE event_payments SET status='expired',updated=? WHERE status='pending' AND session_id IS NULL
        AND request_id IN (SELECT id FROM requests WHERE user_id=?)`,new Date().toISOString(),member.id);
       await deleteMemberAccount(member);
       await audit('system','member.deleted','');
      }else{
       check(member.email!==challenge.address,'This is already your email address.',409);
       check(!await one('SELECT 1 FROM users WHERE email=?',challenge.address),'That email address is already in use.',409);
       await updateAccountEmail(member.id,challenge.address,credential);
      }
     }
     await db.exec('COMMIT');
    }catch(reason){await db.exec('ROLLBACK');throw reason;}
    check(challenge,'This code is incorrect, expired, or used. Request a new code if needed.');
    if(!deleting)return send(res,{ok:true,user:publicUser({...member,email:challenge.address})});
    if(!mobile)res.setHeader('Set-Cookie',cookie('',0));
    return async()=>{
     await uploadCleanup.drain();
     const confirmationSent=await mailer.accountDeleted(member.email);
     return send(res,{ok:true,confirmationSent});
    };
   }
   if(p==='/api/forgot-password'&&method==='POST'){
    const address=email((await body(req)).email);
    limit('forgot-ip:'+req.socket.remoteAddress,20);
    limit('forgot-address:'+digest(address),3);
    const user=await one(`SELECT u.id,u.name,u.email FROM users u WHERE u.email=? AND u.status IN ('pending','approved')
     AND NOT (u.role='admin' AND u.must_change=1 AND EXISTS(
      SELECT 1 FROM staff_access a WHERE a.user_id=u.id AND a.level<>'super-admin'
     ))`,address);
    const token=user&&mailer.configured?await issueReset(user.id):null;
    send(res,{ok:true});
    if(token)return ()=>mailer.passwordReset(user,token);
    return;
   }
   if(p==='/api/email-verification'&&method==='GET'){
    requireUser(u,true);
    const row=await one('SELECT verified_at FROM email_verifications WHERE user_id=?',u.id);
    return send(res,{verified:!!row?.verified_at,configured:mailer.configured});
   }
   if(p==='/api/email-verification'&&method==='POST'){
    requireUser(u,true);limit('verification:'+u.id,3);
    check(mailer.configured,'Email verification is temporarily unavailable.',503);
    const token=await issueVerification(u.id);
    if(!token)return send(res,{verified:true});
    return async()=>{
     if(await mailer.verifyEmail(u,token))return send(res,{verified:false});
     return send(res,{error:'The verification email could not be sent. Try again shortly.'},503);
    };
   }
   if(p==='/api/verify-email'&&method==='POST'){
    limit('verify-ip:'+req.socket.remoteAddress,20);
    const token=digest(text((await body(req)).token,100));
    let signupVerified;
    await db.exec('BEGIN IMMEDIATE');
    try{
     const result=await one('UPDATE email_verifications SET token=NULL,verified_at=? WHERE token=? AND expires>? AND verified_at IS NULL RETURNING user_id',
      new Date().toISOString(),token,Date.now());
     check(result,'This verification link is invalid, expired, or already used.');
     signupVerified=Boolean((await run('DELETE FROM signup_verifications WHERE user_id=?',result.user_id)).changes);
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return send(res,{ok:true,signupVerified});
   }
   if(p==='/api/reset-password'&&method==='POST'){
    limit('reset:'+req.socket.remoteAddress,15);
    const input=await body(req),token=digest(text(input.token,100));
    const activeReset=()=>one(`SELECT r.user_id,u.email,u.role FROM resets r JOIN users u ON u.id=r.user_id
     WHERE r.token=? AND r.expires>? AND u.status IN ('pending','approved')
      AND (u.role<>'admin' OR NOT EXISTS(SELECT 1 FROM staff_access a WHERE a.user_id=u.id AND a.enabled=0))`,token,Date.now());
    const reset=await activeReset();
    check(reset,'This reset link is invalid or expired.');
    if(reset.role!=='admin')check(!await maintenanceEnabled(),'Maintenance is in progress. Member changes are temporarily paused.',503);
    const hash=await hashPassword(input.password);
    await db.exec('BEGIN IMMEDIATE');
    try{
     const current=await activeReset();
     check(current,'This reset link is invalid, expired, or already used.');
     if(current.role!=='admin')check(!await maintenanceEnabled(),'Maintenance is in progress. Member changes are temporarily paused.',503);
     await run('UPDATE users SET password=?,must_change=0 WHERE id=?',hash,current.user_id);
     await run('DELETE FROM login_failures WHERE address_hash=?',digest(current.email));
     await run('DELETE FROM resets WHERE user_id=?',current.user_id);
     await run('DELETE FROM sessions WHERE user_id=?',current.user_id);
     await run('DELETE FROM account_email_changes WHERE user_id=?',current.user_id);
     await audit(current.user_id,'password.reset','');
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return send(res,{ok:true});
   }
   if(p==='/api/profile/portfolio-order'&&method==='PATCH'){
    requireUser(u);
    const {portfolio}=await body(req);
    check(Array.isArray(portfolio)&&portfolio.every(ref=>typeof ref==='string')&&new Set(portfolio).size===portfolio.length,
     'Provide each portfolio photo once.');
    let result;
    await db.exec('BEGIN IMMEDIATE');
    try{
     const user=requireUser(await one('SELECT * FROM users WHERE id=?',u.id));
     const profile=JSON.parse(user.profile),previous=portfolioRefs(profile.portfolio);
     check(portfolio.length===previous.length&&portfolio.every(ref=>previous.includes(ref)),
      'Your portfolio has changed. Refresh it and try again.',409);
     const updated=JSON.stringify({...profile,portfolio});
     await run('UPDATE users SET profile=? WHERE id=?',updated,user.id);
     await audit(user.id,'profile.updated','Selected work order');
     result={user:publicUser({...user,profile:updated})};
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return send(res,result);
   }
   if(p==='/api/profile'&&method==='PATCH'){
    requireUser(u);
    const b=await body(req);
    let result,queued;
    await db.exec('BEGIN IMMEDIATE');
    try {
     const user=requireUser(await one('SELECT * FROM users WHERE id=?',u.id));
     const current=JSON.parse(user.profile);
     const {name,firstName,lastName}=memberName(b,current,user.name);
     const profile={...profileFields(b,current,user.role),firstName,lastName};
     await validateUploadRef(profile.avatar,user,'profile');
     for(const ref of profile.portfolio)await validateUploadRef(ref,user,'profile');
     const data=JSON.stringify(profile);
     await run('UPDATE users SET name=?,profile=? WHERE id=?',name,data,user.id);
     queued=await uploadCleanup.queueRemoved(user.id,current,profile);
     await audit(user.id,'profile.updated','');
     await db.exec('COMMIT');
     result={user:publicUser({...user,name,profile:data})};
    }catch(error){await db.exec('ROLLBACK');throw error;}
    if(queued)return async()=>{
     await uploadCleanup.drain();
     send(res,result);
    };
    return send(res,result);
   }
   if(p.startsWith('/api/member-preview/')&&['GET','HEAD'].includes(method)){
    const member=await one("SELECT id,profile FROM users u WHERE id=? AND role!='admin' AND status='approved' AND NOT EXISTS (SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)",p.slice('/api/member-preview/'.length));
    const profile=member&&JSON.parse(member.profile);
    check(profile?.published&&profile.avatar,'Image not found.',404);
    const upload=await one("SELECT id,filename FROM uploads WHERE id=? AND owner=? AND purpose='profile'",profile.avatar,member.id);
    check(upload,'Image not found.',404);
    const preview=await blurredPreview(upload);
    check(preview,'Image not found.',404);
    res.writeHead(200,{'Content-Type':'image/webp','Content-Length':preview.length,'Cache-Control':'private, no-store'});
    res.end(method==='HEAD'?null:preview);
    return;
   }
   const publishedMember=member=>member&&member.role!=='admin'&&member.status==='approved'&&!member.requires_email_verification&&!isModelCheckoutTest(member.id)&&JSON.parse(member.profile).published;
   if(p==='/api/members'&&method==='GET'){
    const members=(await all(`SELECT u.*,${emailGate} FROM users u WHERE role!='admin' AND status='approved' ORDER BY created,id`)).filter(publishedMember);
    return send(res,{members:await Promise.all(members.map(member=>publicProfile(member,u)))});
   }
   const namedProfile=p.match(/^\/api\/profiles\/(model|photographer)\/([^/]+)$/);
   if(namedProfile&&method==='GET'){
    const [,role,segment]=namedProfile;
    let slug;
    try{slug=decodeURIComponent(segment);}catch{throw error(404,'Profile not found.');}
    check(/^[\p{L}\p{N}-]{1,100}$/u.test(slug),'Profile not found.',404);
    let member=await one(`SELECT u.*,${emailGate} FROM profile_urls p JOIN users u ON u.id=p.user_id WHERE p.role=? AND p.slug=?`,role,slug);
    if(!member&&!slug.includes('--')){
     const candidates=await all(`SELECT u.*,${emailGate} FROM users u WHERE role=? AND status='approved' ORDER BY created,id`,role);
     member=candidates.find(candidate=>publishedMember(candidate)&&profileSlug(candidate.name)===slug);
     if(member&&await profileUrl(member)!=='/'+role+'/'+encodeURIComponent(slug))member=null;
    }
    check(publishedMember(member),'Profile not found.',404);
    return send(res,{member:await publicProfile(member,u)});
   }
   if(p.startsWith('/api/members/')&&method==='GET'){
    const member=await one(`SELECT u.*,${emailGate} FROM users u WHERE id=?`,p.slice(13));
    check(publishedMember(member),'Profile not found.',404);
    return send(res,{member:await publicProfile(member,u)});
   }
   const memberRosterRoute=p.match(/^\/api\/events\/([A-Za-z0-9_-]{1,100})\/attendees$/);
   if(memberRosterRoute&&method==='GET'){
    requireUser(u);
    check(oppositeShootRole[u.role],'Member access required.',403);
    const event=await eventById(memberRosterRoute[1]);
    check(canBrowseShoot(event,u),'Shoot not found.',404);
    const rosters=await Promise.all(['model','photographer'].map(async role=>[
     role,await rosterProfiles(await payments.attendingMembers(event.id,role,admissionPrice(event,role),{includeTests:payments.testMode}),role)
    ]));
    return send(res,{attendees:Object.fromEntries(rosters)});
   }
   const qrRoute=p.match(/^\/api\/my-requests\/([^/]+)\/qr$/);
   if(qrRoute&&['GET','HEAD'].includes(method)){
    requireUser(u);
    const request=await one("SELECT * FROM requests WHERE id=? AND user_id=? AND event_id NOT LIKE 'stripe-test-%'",qrRoute[1],u.id);
    const payment=request&&await payments.forRequest(request.id);
    check(canShowInvoiceQr(request,payment),'Invoice QR code not found.',404);
    const image=invoiceQrGif(new URL('/#invoice/'+encodeURIComponent(request.id),siteOrigin).href);
    res.writeHead(200,{'Content-Type':'image/gif','Content-Length':image.length,'Cache-Control':'private, no-store'});
    res.end(method==='HEAD'?null:image);
    return;
   }
   const ratingRoute=p.match(/^\/api\/requests\/([A-Za-z0-9_-]{1,100})\/rating$/);
   if(ratingRoute&&method==='POST'){
    requireUser(u);
    check(!u.must_change,'Change your temporary password first.',403);
    const input=await body(req),stars=input?.stars,halfStars=typeof stars==='number'?stars*2:NaN;
    const targetUserId=input?.targetUserId;
    const comment=input?.comment??'';
    const workAgain=input?.workAgain===''?null:input?.workAgain??null;
    check(typeof comment==='string'&&comment.length<=1000,'Comments must be 1,000 characters or fewer.');
    check(workAgain===null||(targetUserId!==undefined&&['yes','no'].includes(workAgain)),'Choose a valid collaboration preference.');
    check(Number.isInteger(halfStars)&&halfStars>=1&&halfStars<=10,
     'Choose a rating from 0.5 to 5 stars in half-star increments.');
    let ratings;
    await db.exec('BEGIN IMMEDIATE');
    try{
     const request=await one('SELECT * FROM requests WHERE id=? AND user_id=?',ratingRoute[1],u.id);
     check(request,'Request not found.',404);
     const event=await eventById(request.event_id);
     const window=ratingWindow(event);
     check(!window?.expired,'The rating period for this shoot has expired.',403);
     check(canSubmitRatings(u)&&window?.open,'Ratings open the day after the shoot ends, for confirmed attendees only.',403);
     const people=await ratingAttendees(event);
     check(people.some(person=>person.request_id===request.id&&person.id===u.id),'Only confirmed attendees can submit ratings.',403);
     const created=new Date().toISOString();
     if(targetUserId!==undefined){
      check(typeof targetUserId==='string'&&targetUserId!==u.id,'Choose another attendee.',400);
      const target=people.find(person=>person.id===targetUserId);
      check(target,'This person did not attend this shoot.',403);
      const result=await run('INSERT INTO shoot_peer_ratings(request_id,target_request_id,half_stars,created,comment,work_again) VALUES(?,?,?,?,?,?) ON CONFLICT(request_id,target_request_id) DO NOTHING',
       request.id,target.request_id,halfStars,created,comment.trim(),workAgain);
      check(result.changes,'You have already rated this attendee for this shoot.',409);
     }else{
      const result=await run('INSERT INTO shoot_ratings(request_id,half_stars,created,comment) VALUES(?,?,?,?) ON CONFLICT(request_id) DO NOTHING',
       request.id,halfStars,created,comment.trim());
      check(result.changes,'You have already rated this shoot.',409);
     }
     ratings=await ratingContext(event,request.id,u,true);
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return send(res,{ok:true,ratings},201);
   }
   if((p==='/api/my-requests'||p.startsWith('/api/my-requests/'))&&method==='GET'){
    requireUser(u);
    const requestId=p.slice('/api/my-requests/'.length);
    const details=async (request,includeAttendees=false)=>{
     const event=await eventById(request.event_id);
     const previousPayment=await payments.forRequest(request.id);
     const cancellation=await one('SELECT refund_percent,refund_total_cents FROM event_member_cancellations WHERE request_id=?',request.id);
     const rosterRole=oppositeShootRole[u.role];
     const attendees=includeAttendees&&rosterRole
      ?await rosterProfiles(await payments.attendingMembers(event.id,rosterRole,admissionPrice(event,rosterRole)),rosterRole):undefined;
     const savedTravel=event.destinationTravelSetId&&await one('SELECT data FROM destination_travel_sets WHERE id=?',event.destinationTravelSetId);
     const villa=await one('SELECT amount_cents FROM event_villa_bookings WHERE request_id=?',request.id);
     const admissionCents=await payments.amountForRequest(request.id,event,u.role)+(villa?.amount_cents??0);
     const payment=request.status==='approved'&&admissionCents===0&&previousPayment?.status==='expired'?null:previousPayment;
     const ratings=mobile?{}:await ratingContext(event,request.id,u,includeAttendees);
     const isPastShoot=completedShoot(event);
     return {...request,isPastShoot,canWithdraw:request.status!=='withdrawn'&&!isPastShoot&&
      (!payment||payment.status==='expired'||payment.refunded_cents===payment.amount_cents),
      cancellation,cancellationQuote:cancellation?null:cancellationQuote(event,request,payment),event:eventForViewer(event,u,savedTravel?JSON.parse(savedTravel.data):undefined),admissionCents,
      ...ratings,...(!mobile?await operations.memberBookingInfo(request,event,includeAttendees):{}),...(villa?{villaCents:villa.amount_cents}:{}),
      attendingPhotographers:rosterRole==='photographer'?attendees:undefined,attendingModels:rosterRole==='model'?attendees:undefined,
      payment:mobile?(payment??null):payment,invoiceQr:canShowInvoiceQr(request,payment)?
       (mobile?'/api/v1/bookings/':'/api/my-requests/')+encodeURIComponent(request.id)+'/qr':null,
      paymentsEnabled:payments.configured,paymentsTestMode:payments.testMode,automatic:await payments.isAutomatic(request.id)};
    };
    if(p!=='/api/my-requests'){
     const request=await one('SELECT * FROM requests WHERE id=? AND user_id=?',requestId,u.id);
     check(request,'Request not found.',404);
     return async()=>{
      const decision=await refreshPayment(request.id);
      const updated=await store.withRequest(async()=>{
       const current=await one('SELECT * FROM requests WHERE id=? AND user_id=?',requestId,u.id);
       return current?details(current,true):null;
      });
      if(!updated)return send(res,{error:'Request not found.'},404);
      send(res,{request:updated});
      if(decision)await mailer.attendanceDecision(decision);
     };
    }
    const requests=await all('SELECT * FROM requests WHERE user_id=? ORDER BY created DESC',u.id);
    const records=await Promise.all(requests.map(request=>details(request)));
    if(incomingPath==='/api/v1/payments')return send(res,{payments:records.filter(request=>request.payment)});
    return send(res,{requests:records});
   }
   if(p==='/api/requests'&&method==='POST'){
    requireUser(u);
    check(['model','photographer'].includes(u.role)&&u.status==='approved','Your account needs admin approval before requesting a spot.',403);
    limit('booking:'+u.id,20);
    const b=await body(req),eventId=text(b.eventId,100);
    check(b.includeVilla===undefined||typeof b.includeVilla==='boolean','Choose whether to include the villa.');
    let event,requestId,amount;
    await db.exec('BEGIN IMMEDIATE');
    try {
     event=await eventById(eventId);
     if(isModelCheckoutTest(eventId)||isModelCheckoutTest(u.id)){
      check(payments.testMode&&event.sandboxModelId===u.id,'Shoot not found.',404);
     }
     check(event.status==='published'&&Date.parse(event.startsAt)>Date.now(),'This shoot is not open for requests.');
     const previous=await one('SELECT * FROM requests WHERE user_id=? AND event_id=?',u.id,event.id);
     requestId=previous?.id??id();
     const payment=previous&&await payments.forRequest(requestId);
     const automatic=previous&&await payments.isAutomatic(requestId);
     const resume=automatic&&previous.status==='pending'&&payment?.status==='pending';
     const existingVilla=previous&&await one('SELECT amount_cents FROM event_villa_bookings WHERE request_id=?',requestId);
     if(resume){
      check(b.includeVilla===undefined||b.includeVilla===Boolean(existingVilla),'This checkout already has a reservation. Resume it from My shoot requests.',409);
      amount=payment.amount_cents;
     }else{
      check(!previous||previous.status==='withdrawn'||(automatic&&previous.status==='pending'&&payment?.status==='expired'),'You already have a request for this shoot.');
      check(!payment||payment.status==='expired','Contact the team about this payment.',409);
      const waitlist=await operations.waitlistFor(event.id,u.id);
      const offered=waitlist?.status==='offered';
      const queued=await one("SELECT 1 FROM event_waitlists w JOIN users u ON u.id=w.user_id WHERE w.event_id=? AND w.role=? AND w.status='waiting' AND u.status='approved' AND u.role=w.role AND NOT EXISTS(SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id) LIMIT 1",event.id,u.role);
      check(offered||!queued,'Join the waitlist and wait for an available spot.',409);
      check(spotsLeft(event,await countedSpots(event.id,true,offered?u.id:''))[u.role]>0,noSpots(u.role));
      const admission=previous?await payments.amountForRequest(requestId,event,u.role):admissionPrice(event,u.role);
      const includeVilla=b.includeVilla??Boolean(existingVilla);
      let villa;
      if(includeVilla){
       const set=event.category==='Destination'&&event.destinationTravelSetId&&await one('SELECT data FROM destination_travel_sets WHERE id=?',event.destinationTravelSetId);
       villa=set&&await villaOffer(event,JSON.parse(set.data).villa,u.role);
       check(villa?.remaining>0,'No host villa spots are available for your role.',409);
      }
      amount=admission+(villa?.priceCents??0);
      if(amount)check(mobile?payments.configured:await payments.embeddedCheckoutKey(),'Checkout is temporarily unavailable.',503);
      const status=amount?'pending':'approved',now=new Date().toISOString();
      const note=b.note===undefined?previous?.note??'':text(b.note,1500);
      if(previous){
       await run('DELETE FROM creative_withdrawals WHERE request_id=?',requestId);
       await run('DELETE FROM creative_slots WHERE request_id=?',requestId);
       await run('DELETE FROM creative_pairs WHERE event_id=? AND (sender=? OR recipient=?)',event.id,u.id,u.id);
       await run('UPDATE requests SET status=?,note=?,updated=? WHERE id=?',status,note,now,requestId);
      }
      else await run('INSERT INTO requests VALUES(?,?,?,?,?,?,?)',requestId,event.id,u.id,status,note,now,now);
      await payments.createInvoice(requestId,event,u.role);
      if(villa)await run(`INSERT INTO event_villa_bookings VALUES(?,?,?) ON CONFLICT(request_id)
       DO UPDATE SET role=excluded.role,amount_cents=excluded.amount_cents`,requestId,u.role,villa.priceCents);
      else if(existingVilla)await run('DELETE FROM event_villa_bookings WHERE request_id=?',requestId);
      if(amount)await payments.reserve(requestId,amount,{useCurrentSubtotal:Boolean(villa||existingVilla)});
      await run("UPDATE event_waitlists SET status='booked',offer_until=NULL WHERE event_id=? AND user_id=? AND status IN ('waiting','offered','expired')",event.id,u.id);
      await audit(u.id,amount?'attendance.checkout-started':'attendance.confirmed',requestId);
     }
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    if(amount){
     if(b.prepareOnly===true)return send(res,{ok:true,requestId,status:'pending'},201);
     try {const checkout=await payments.checkout(u,requestId,undefined,{hosted:mobile});return send(res,{ok:true,requestId,status:'pending',...checkoutResponse(requestId,checkout)},201);}
     catch(error){
      if(![409,502,503].includes(error.status))throw error;
      return send(res,{ok:true,requestId,status:'pending',checkoutError:error.message},201);
     }
    }
    send(res,{ok:true,requestId,status:'approved'},201);
    return ()=>mailer.attendanceDecision({requestId,member:u,event,status:'approved',amount:0});
   }
   if(p==='/api/billing/model-test/repeat'&&method==='POST'){
    requireUser(u);
    check(isModelCheckoutTest(u.id)&&u.role==='model'&&u.status==='approved'&&payments.testMode&&
     await payments.embeddedCheckoutKey(),'An approved sandbox model is required.',403);
    limit('stripe-model-test-repeat:'+u.id,3);
    await createModelTestShoot(u.id);
    return send(res,{ok:true},201);
   }
   if(p==='/api/billing/checkout'&&method==='POST'){
    requireUser(u);
    limit('checkout:'+u.id,20);
    const bodyData=await body(req),requestId=text(bodyData.requestId,100);
    let discount;
    if(bodyData.discountCode!==undefined){
     check(typeof bodyData.discountCode==='string','Enter a valid discount code.');
     discount=text(bodyData.discountCode,33).toUpperCase();
     check(!discount||discountCodePattern.test(discount),'Enter a valid discount code.');
    }
    const native=mobile&&bodyData.native===true;
    const checkout=await payments.checkout(u,requestId,discount,{hosted:mobile&&!native,native});
    return send(res,native?checkout:checkoutResponse(requestId,checkout));
   }
   const cancellationRoute=p.match(/^\/api\/requests\/([A-Za-z0-9_-]{1,100})\/cancel-attendance$/);
   if(cancellationRoute&&method==='POST'){
    requireUser(u);
    const requestId=cancellationRoute[1],{refundCents}=await body(req);
    await db.exec('BEGIN IMMEDIATE');
    try{
     const request=await one('SELECT * FROM requests WHERE id=? AND user_id=?',requestId,u.id);
     check(request,'Request not found.',404);
     const previous=await one('SELECT 1 FROM event_member_cancellations WHERE request_id=?',requestId);
     if(!previous){
      const event=await eventById(request.event_id);
      const payment=await payments.forRequest(requestId);
      const quote=cancellationQuote(event,request,payment);
      check(quote&&quote.remaining===refundCents,'The refund estimate changed or this booking can no longer be cancelled online. Reopen View status for the latest details.',409);
      check(!await one("SELECT 1 FROM event_admin_refunds WHERE request_id=? AND status='pending'",requestId),'A refund is already processing. Contact the site team to cancel this booking.',409);
      const now=new Date().toISOString();
      await run('INSERT INTO event_member_cancellations VALUES(?,?,?,?)',requestId,quote.total,quote.percent,now);
      await run("UPDATE requests SET status='withdrawn',updated=? WHERE id=?",now,requestId);
      await audit(u.id,'attendance.cancelled',requestId);
     }
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return send(res,{ok:true});
   }
   if(p.startsWith('/api/requests/')&&method==='PATCH'){
    requireUser(u);
    await db.exec('BEGIN IMMEDIATE');
    try {
     const request=await one('SELECT * FROM requests WHERE id=? AND user_id=?',p.slice(14),u.id);
     check(request,'Request not found.',404);
     const event=await eventById(request.event_id);
     check(!completedShoot(event),'Completed shoots cannot be withdrawn.',409);
     const payment=await payments.forRequest(request.id);
     check(!payment||payment.status==='expired'||payment.refunded_cents===payment.amount_cents,
      'Contact the team to cancel a request with an active payment.',409);
     if(request.status==='approved'&&(!payment||payment.status!=='expired')){
      await run('INSERT INTO creative_withdrawals VALUES(?) ON CONFLICT DO NOTHING',request.id);
     }
     await run("UPDATE requests SET status='withdrawn',updated=? WHERE id=?",new Date().toISOString(),request.id);
     await audit(u.id,'attendance.withdrawn',request.event_id);
     await db.exec('COMMIT');
    }catch(error){await db.exec('ROLLBACK');throw error;}
    return send(res,{ok:true});
   }
   if(p==='/api/uploads'&&method==='POST'){
    requireUser(u);check(!u.must_change,'Change your temporary password first.',403);
    limit('uploads:'+u.id,50);
    const b=await body(req,8*1024*1024),branding=(!mobile||adminMobile)&&Object.values(brandAssetPurposes).includes(b.purpose);
    const purpose=(!mobile||adminMobile)&&(branding||['event','partner','slide','community'].includes(b.purpose))?b.purpose:'profile';
    if(purpose!=='profile')requireStaff(u,branding?'settings':purpose==='event'?'shoots':'website');
    const total=(await one('SELECT coalesce(sum(size),0) n FROM uploads WHERE owner=?',u.id)).n;
    check(total<100*1024*1024,'Your upload storage is full. Contact the team.');
    const match=typeof b.data==='string'&&b.data.match(/^data:(image\/(?:jpeg|png|webp|svg\+xml));base64,([A-Za-z0-9+/=]+)$/);
    const svg=match?.[1]==='image/svg+xml';
    check(match&&(!svg||branding),branding?'Upload a JPEG, PNG, WebP, or SVG image.':'Upload a JPEG, PNG, or WebP image.');
    const data=Buffer.from(match[2],'base64'),uid=id();
    check(data.length>12&&data.length<=5*1024*1024,'Images must be smaller than 5 MB.');
    const valid=svg?isStandaloneSvg(data):match[1]==='image/jpeg'?data[0]===255&&data[1]===216&&data[2]===255:
     match[1]==='image/png'?data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):
     data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP';
    check(valid,svg?'Choose a self-contained SVG under 512 KB without embedded images or external links.':'The image file does not match its format.');
    let image=data,mime=match[1];
    if(svg||purpose==='favicon'||purpose==='email-logo'){
     const dimensions=purpose==='favicon'?[64,64]:purpose==='email-logo'?[392,208]:[1024,1024];
     // Decode in memory and serve only the resulting raster image.
     image=await sharp(data,{limitInputPixels:25_000_000}).autoOrient().resize(...dimensions,{
      fit:purpose==='favicon'?'contain':'inside',background:'transparent',withoutEnlargement:true
     }).timeout({seconds:5}).png().toBuffer().catch(()=>null);
     check(image,'Choose an image that can be opened.');
     mime='image/png';
    }else if(purpose==='profile'){
     // Enforce the storage budget for every client, including direct API uploads.
     let edge=1600;
     do{
      image=await sharp(data,{limitInputPixels:25_000_000}).autoOrient().resize(edge,edge,{
       fit:'inside',withoutEnlargement:true
      }).timeout({seconds:5}).webp({quality:78}).toBuffer().catch(()=>null);
      check(image,'Choose an image that can be opened.');
      edge=Math.floor(edge*.75);
     }while(image.length>500*1024&&edge>=500);
     check(image.length<=500*1024,'This photo could not be compressed. Try a smaller image.');
     mime='image/webp';
    }
    const filename=uid+'.'+mime.split('/')[1],destination=path.join(store.directory,'uploads',filename);
    await writeFile(destination,image,{mode:0o600,flag:'wx'});
    const created=new Date().toISOString();
    const saveUpload=()=>run('INSERT INTO uploads VALUES(?,?,?,?,?,?,?)',uid,u.id,purpose,mime,filename,image.length,created);
    let user;
    try{
     if(b.purpose==='portfolio'){
      await db.exec('BEGIN IMMEDIATE');
      try{
       const owner=requireUser(await one(`SELECT u.*,${emailGate} FROM users u WHERE u.id=?`,u.id));
       check(!owner.must_change,'Change your temporary password first.',403);
       const profile=JSON.parse(owner.profile),portfolio=portfolioRefs(profile.portfolio);
       check(portfolio.length<portfolioLimit(owner.role),portfolioLimitMessage(owner.role),409);
       const updated=JSON.stringify({...profile,portfolio:[...portfolio,uid]});
       await saveUpload();
       await run('UPDATE users SET profile=? WHERE id=?',updated,u.id);
       await audit(u.id,'profile.updated','Selected work');
       await db.exec('COMMIT');
       user=publicUser({...owner,profile:updated});
      }catch(error){await db.exec('ROLLBACK');throw error;}
     }else await saveUpload();
    }catch(error){await unlink(destination).catch(()=>{});throw error;}
    return send(res,{id:uid,url:(mobile&&!adminMobile?'/api/v1/me/photos/':'/media/')+uid,...(user?{user}:{})},201);
   }
   if(p.startsWith('/media/')&&['GET','HEAD'].includes(method)){
    const upload=await one('SELECT * FROM uploads WHERE id=?',p.slice(7));check(upload&&(!mobile||adminMobile||upload.purpose==='profile'),'Image not found.',404);const owner=await one('SELECT * FROM users WHERE id=?',upload.owner);const profile=owner?JSON.parse(owner.profile):{};const publicMember=canViewProfiles(u)&&owner?.status==='approved'&&profile.published&&(profile.avatar===upload.id||profile.portfolio?.includes(upload.id));const publicEvent=upload.purpose==='event'&&(await getEvents()).some(e=>e.image==='/media/'+upload.id&&e.status!=='draft');const websiteImage=websiteImagePurposes.includes(upload.purpose)&&websiteImageMimes.includes(upload.mime);const publicPartner=websiteImage&&(await partners()).some(logo=>logo.image==='/media/'+upload.id);const publicSlide=(websiteImage||upload.purpose==='slide-video')&&(await slides()).some(slide=>slide.image==='/media/'+upload.id||slide.video==='/media/'+upload.id);
    const publicCommunity=websiteImagePurposes.includes(upload.purpose)&&websiteImageMimes.includes(upload.mime)&&(await settings()).communityImage==='/media/'+upload.id;
    const publishedBrandField={logo:'siteLogo',favicon:'siteFavicon'}[upload.purpose];
    const publicBrand=publishedBrandField&&(await settings())[publishedBrandField]==='/media/'+upload.id;
    check(canReadStaffMedia(u,upload.purpose)||u?.id===upload.owner||publicMember||publicEvent||publicPartner||publicSlide||publicCommunity||publicBrand,'Media not found.',404);
    if(upload.purpose==='slide-video'){
     res.set({'Content-Type':'video/mp4','Cache-Control':'private, no-store'});
     res.sendFile(upload.filename,{root:path.join(store.directory,'uploads'),cacheControl:false});
     return;
    }
    const data=await readFile(path.join(store.directory,'uploads',upload.filename)).catch(cause=>{if(cause.code==='ENOENT')throw error(404,'Image not found.');throw cause;});res.writeHead(200,{'Content-Type':upload.mime,'Content-Length':data.length,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(method==='HEAD'?null:data);return;
   }
   if(p.startsWith('/api/admin/')){
    const pickerKind=url.searchParams.get('kind');
    const flyerPicker=method==='GET'&&p==='/api/admin/media'&&['shoot-flyers','bundled'].includes(pickerKind)&&canStaff(u,'shoots');
    const websitePicker=method==='GET'&&p==='/api/admin/media'&&['website-images','website-videos','bundled'].includes(pickerKind)&&canStaff(u,'website');
    const travelPicker=method==='GET'&&p==='/api/admin/destination-travel'&&!url.searchParams.has('fromShoot')&&canStaff(u,'shoots');
    const settingsWrite=method==='PATCH'&&p==='/api/admin/settings'&&canStaff(u,'settings');
    if(!flyerPicker&&!websitePicker&&!travelPicker&&!settingsWrite)requireStaff(u,adminPermission(p,method));
    // Both readers and writers of capacity run inside serializable staff transactions.
    const checkAdminCapacity=async(skip='')=>{
     const {n}=await one("SELECT COUNT(*) AS n FROM staff_access WHERE level='admin' AND enabled=1 AND user_id<>?",skip);
     check(n<staffAdminLimit,'All '+staffAdminLimit+' active Admin slots are filled.',409);
    };
    const staffAccount=p.match(/^\/api\/admin\/staff\/([A-Za-z0-9_-]{1,100})(?:\/(setup))?$/);
    if(p==='/api/admin/staff'&&method==='GET'){
     const staff=await all(`SELECT u.id,u.name,u.email,u.must_change,a.level,a.enabled,p.pages
      FROM users u LEFT JOIN staff_access a ON a.user_id=u.id LEFT JOIN staff_page_access p ON p.user_id=u.id
      WHERE u.role='admin' AND u.id NOT LIKE 'deleted-%' AND (a.level IS NULL OR a.level<>'super-admin')
      ORDER BY CASE a.level WHEN 'admin' THEN 1 WHEN 'manager' THEN 2 WHEN 'editor' THEN 3 ELSE 4 END,u.created,u.id`);
     return send(res,{pages:staffPages,defaults:defaultStaffPages,adminLimit:staffAdminLimit,
      staff:staff.map(row=>({id:row.id,name:row.name,email:row.email,level:row.level,
       pages:row.pages?JSON.parse(row.pages):null,enabled:!!row.enabled,setupPending:!!row.must_change}))});
    }
    if(p==='/api/admin/staff'&&method==='POST'){
     limit('staff-invite:'+u.id,12);
     const input=await body(req),name=text(input.name,100),address=email(input.email),level=input.level;
     check(name,'Enter a staff name.');
     check(['admin','manager','editor'].includes(level),'Choose a staff level.');
     const pages=staffPagesInput(level,input.pages);
     if(!adminMobile)check(mailer.configured,'Email delivery is unavailable. Check SMTP before inviting staff.',503);
     const lifetime=adminMobile?60*60_000:staffSetupLifetime;
     const uid=id(),token=id(),password=await hashPassword(id());
     await db.exec('BEGIN IMMEDIATE');
     try{
      check(!await one('SELECT 1 FROM users WHERE email=?',address),'An account already uses this email address.',409);
      if(level==='admin')await checkAdminCapacity();
      await run("INSERT INTO users(id,email,name,role,password,status,must_change,created) VALUES(?,?,?,'admin',?,'approved',1,?)",
       uid,address,name,password,new Date().toISOString());
      await run('INSERT INTO staff_access(user_id,level) VALUES(?,?)',uid,level);
      if(pages!==null)await run('INSERT INTO staff_page_access VALUES(?,?)',uid,pages);
      await run('INSERT INTO resets VALUES(?,?,?)',digest(token),uid,Date.now()+lifetime);
      await audit(u.id,'staff.invited',name+' · '+level);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');if(error.code==='23505')throw Object.assign(new Error('An account already uses this email address.'),{status:409});throw error;}
     if(adminMobile)return send(res,{id:uid,setupPath:'/#reset/'+token,expiresMinutes:60},201);
     return async()=>send(res,{id:uid,emailSent:await mailer.staffSetup({name,email:address},token),expiresHours:24},201);
    }
    if(staffAccount&&method==='PATCH'&&!staffAccount[2]){
     const target=staffAccount[1],{level,enabled,pages:requestedPages}=await body(req);
     check(['admin','manager','editor'].includes(level)&&typeof enabled==='boolean','Choose a staff level and access status.');
     await db.exec('BEGIN IMMEDIATE');
     try{
      const account=await one(`SELECT u.name,a.level,a.enabled,p.pages FROM users u LEFT JOIN staff_access a ON a.user_id=u.id
       LEFT JOIN staff_page_access p ON p.user_id=u.id WHERE u.id=? AND u.role='admin' AND u.id NOT LIKE 'deleted-%'`,target);
      check(account,'Staff account not found.',404);
      check(account.level!=='super-admin','The Super Admin account cannot be changed here.',403);
      const pages=requestedPages===undefined&&account.level===level?account.pages:staffPagesInput(level,requestedPages);
      if(account.level!==level||Boolean(account.enabled)!==enabled||account.pages!==pages){
       if(level==='admin'&&enabled&&(account.level!==level||!account.enabled))await checkAdminCapacity(target);
       await run(`INSERT INTO staff_access(user_id,level,enabled) VALUES(?,?,?)
        ON CONFLICT(user_id) DO UPDATE SET level=excluded.level,enabled=excluded.enabled`,target,level,Number(enabled));
       if(pages===null)await run('DELETE FROM staff_page_access WHERE user_id=?',target);
       else await run(`INSERT INTO staff_page_access VALUES(?,?)
        ON CONFLICT(user_id) DO UPDATE SET pages=excluded.pages`,target,pages);
       await run('DELETE FROM sessions WHERE user_id=?',target);
       if(!enabled)await run('DELETE FROM resets WHERE user_id=?',target);
       await audit(u.id,'staff.access-changed',account.name+' · '+(enabled?level:'disabled'));
      }
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{ok:true});
    }
    if(staffAccount&&method==='POST'&&staffAccount[2]){
     limit('staff-setup:'+u.id,12);
     if(!adminMobile)check(mailer.configured,'Email delivery is unavailable. Check SMTP before inviting staff.',503);
     let target,token;
     await db.exec('BEGIN IMMEDIATE');
     try{
      target=await one(`SELECT u.id,u.name,u.email FROM users u JOIN staff_access a ON a.user_id=u.id
       WHERE u.id=? AND u.role='admin' AND u.must_change=1 AND a.enabled=1 AND a.level<>'super-admin'`,staffAccount[1]);
      check(target,'No pending staff setup found.',404);
      token=await replaceReset(target.id,adminMobile?60*60_000:staffSetupLifetime);
      await audit(u.id,'staff.setup-renewed',target.name);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     if(adminMobile)return send(res,{setupPath:'/#reset/'+token,expiresMinutes:60});
     return async()=>send(res,{emailSent:await mailer.staffSetup(target,token),expiresHours:24});
    }
    if(staffAccount&&method==='DELETE'&&!staffAccount[2]){
     const target=staffAccount[1];
     await db.exec('BEGIN IMMEDIATE');
     try{
      const account=await one(`SELECT u.id,u.name,u.role,a.level FROM users u LEFT JOIN staff_access a ON a.user_id=u.id
       WHERE u.id=? AND u.role='admin' AND u.id NOT LIKE 'deleted-%'`,target);
      check(account,'Staff account not found.',404);
      check(account.level!=='super-admin'&&target!==u.id,'The Super Admin account cannot be removed.',403);
      // Preserve staff-managed media that may be published on the site.
      await run('UPDATE uploads SET owner=? WHERE owner=?',u.id,target);
      await deleteMemberAccount(account,{preserveAudit:true});
      await audit(u.id,'staff.removed',account.name);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{ok:true});
    }
    const travelSetRoute=p.match(/^\/api\/admin\/destination-travel(?:\/([a-f0-9]+))?$/);
    if(travelSetRoute){
     const setId=travelSetRoute[1];
     if(!setId&&method==='GET'){
      const sourceId=url.searchParams.get('fromShoot');
      const source=sourceId?await eventById(sourceId):null;
      const draft=source?.category==='Destination'&&source.destinationTravel?
       {name:source.title.slice(0,120),travel:source.destinationTravel}:null;
      return send(res,{sets:await travelSets(),draft});
     }
     if((!setId&&method==='POST')||(setId&&method==='PATCH')){
      const b=await body(req),name=text(b.name,120),travel=normalizeDestinationTravel(b.travel??{});
      check(name,'Enter a name for this travel set.');
      check(Object.values(travel).some(Boolean),'Add at least one travel detail.');
      const data=JSON.stringify(travel);
      if(setId){
       const result=await run('UPDATE destination_travel_sets SET name=?,data=? WHERE id=?',name,data,setId);
       check(result.changes,'Travel set not found.',404);
      }
      const savedId=setId??id();
      if(!setId)await run('INSERT INTO destination_travel_sets(id,name,data) VALUES(?,?,?)',savedId,name,data);
      await audit(u.id,setId?'shoot.travel_set_updated':'shoot.travel_set_created',name);
      return send(res,{set:{id:savedId,name,travel}},setId?200:201);
     }
    }
    if(p==='/api/admin/notifications'&&method==='GET'){
     const {total}=await one('SELECT COUNT(*) AS total FROM member_notifications');
     const {page,pages,pageSize,offset}=paginate(url,total,25);
     const messages=await all(`${threadSummaries} ORDER BY latest DESC,n.id DESC LIMIT ? OFFSET ?`,'member',pageSize,offset);
     const recipients=await all(`SELECT u.id,u.name,u.email,u.role FROM users u
      WHERE ${notificationRecipientFilter} ORDER BY LOWER(u.name),u.id`,'');
     return send(res,{messages,recipients,page,pages});
    }
    if(p==='/api/admin/notifications'&&method==='POST'){
     const input=await body(req),recipient=text(input.recipient,100);
     const subject=text(input.subject,121),message=text(input.message,4001);
     check(subject&&subject.length<=120,'Enter a subject of up to 120 characters.');
     check(message&&message.length<=4000,'Enter a message of up to 4,000 characters.');
     const notificationId=id(),now=new Date().toISOString(),broadcast=recipient==='all-members';
     let sent;
     await db.exec('BEGIN IMMEDIATE');
     try{
      const result=broadcast
       ? await run(`INSERT INTO member_notifications(id,recipient_id,subject,message,created)
        SELECT ? || '-' || CAST(ROW_NUMBER() OVER (ORDER BY u.id) AS TEXT),u.id,?,?,?
        FROM users u WHERE ${notificationRecipientFilter}`,notificationId,subject,message,now,'')
       : await run(`INSERT INTO member_notifications(id,recipient_id,subject,message,created)
        SELECT ?,u.id,?,?,? FROM users u WHERE u.id=? AND ${notificationRecipientFilter}`,
        notificationId,subject,message,now,recipient,'');
      sent=result.changes;
      check(sent,broadcast?'There are no active members to notify.':'Choose an active member.',404);
      await audit(u.id,broadcast?'notification.broadcast':'notification.sent',broadcast?String(sent):recipient);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,broadcast?{sent}:{id:notificationId},201);
    }
    if(p==='/api/admin/activity'&&method==='GET'){
     if(url.searchParams.get('view')==='people'){
      const {total}=await one('SELECT COUNT(DISTINCT actor) AS total FROM audit');
      const {page,pages,pageSize,offset}=paginate(url,total,100);
      const people=await all(`SELECT recent.actor,recent.update_count,u.id AS user_id,u.name,u.role,a.action,a.detail,a.created
       FROM (SELECT actor,MAX(id) AS latest,COUNT(*) AS update_count FROM audit GROUP BY actor) recent
       JOIN audit a ON a.id=recent.latest LEFT JOIN users u ON u.id=recent.actor
       ORDER BY recent.latest DESC LIMIT ? OFFSET ?`,pageSize,offset);
      return send(res,{people:people.map(person=>({...person,update_count:Number(person.update_count)})),page,pages,total:Number(total)});
     }
     const actor=url.searchParams.get('actor');
     if(actor!==null)check(actor.length>0&&actor.length<=200,'Activity history not found.',404);
     const where=actor===null?'':' WHERE a.actor=?';
     const params=actor===null?[]:[actor];
     const {total}=await one('SELECT COUNT(*) AS total FROM audit a'+where,...params);
     if(actor!==null)check(Number(total)>0,'Activity history not found.',404);
     const {page,pages,pageSize,offset}=paginate(url,total,100);
     const activity=await all(`SELECT a.id,a.action,a.detail,a.created,u.id AS user_id,u.name,u.role
      FROM audit a LEFT JOIN users u ON u.id=a.actor${where} ORDER BY a.id DESC LIMIT ? OFFSET ?`,...params,pageSize,offset);
     const person=actor===null?null:{actor,user_id:activity[0]?.user_id??null,name:activity[0]?.name??null,role:activity[0]?.role??null};
     return send(res,{activity,page,pages,total:Number(total),...(person?{person}:{})});
    }
    const bundledItem=p.match(/^\/api\/admin\/media\/assets\/([A-Za-z0-9][A-Za-z0-9_.-]{1,120})$/);
    if(bundledItem&&method==='GET'){
     const file=await bundledMediaFile(bundledItem[1]);
     check(file,'Bundled media not found.',404);
     const {uses}=await mediaUsage(file.id,true);
     return send(res,{file,uses});
    }
    const mediaItem=p.match(/^\/api\/admin\/media\/([A-Za-z0-9_-]{1,100})$/);
    if(mediaItem&&['GET','DELETE'].includes(method)){
     const uploadId=mediaItem[1];
     const readFileRecord=()=>one(`SELECT ${mediaColumns} FROM uploads a LEFT JOIN users u ON u.id=a.owner
      WHERE a.id=?${!canStaff(u,'members')?" AND a.purpose<>'profile'":''}`,uploadId);
     if(method==='GET'){
      const file=await readFileRecord();
      check(file,'Media file not found.',404);
      const {uses,usageToken}=await mediaUsage(uploadId);
      return send(res,{file,uses,usageToken});
     }
     const confirmation=await body(req);
     check(confirmation?.confirm===true,'Confirm deletion to remove this file.');
     await db.exec('BEGIN IMMEDIATE');
     try{
      const file=await readFileRecord();
      check(file,'Media file not found.',404);
      const usage=await mediaUsage(uploadId);
      check(!usage.uses.length||confirmation.usageToken===usage.usageToken,
       'Review the current usage before deleting this file. Reopen the media details and try again.',409);
      await usage.detach();
      check(await uploadCleanup.queueUpload(uploadId,file.purpose),'Media file not found.',404);
      await audit(u.id,'media.deleted',uploadId+' · '+file.purpose);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return async()=>{await uploadCleanup.drain();send(res,{ok:true});};
    }
    if(p==='/api/admin/media'&&method==='GET'){
     if(url.searchParams.get('kind')==='bundled'){
      const media=await bundledMediaFiles();
      return send(res,{media,bundled:true,total:media.length});
     }
     const ownerId=url.searchParams.get('owner')||'';
     const kind=url.searchParams.get('kind'),websiteImages=kind==='website-images',websiteVideos=kind==='website-videos',shootFlyers=kind==='shoot-flyers';
     const flyerFilter=`a.purpose=? AND a.mime IN (${websiteImageMimes.map(()=>'?').join(',')})`;
     const conditions=[!canStaff(u,'members')?"a.purpose<>'profile'":'',ownerId?'a.owner=?':'',websiteImages?websiteImageFilter:websiteVideos?websiteVideoFilter:shootFlyers?flyerFilter:''].filter(Boolean);
     const filter=conditions.length?' WHERE '+conditions.join(' AND '):'';
     const params=[...(ownerId?[ownerId]:[]),...(websiteImages?websiteImageParams:shootFlyers?['event',...websiteImageMimes]:[])];
     const {total}=await one('SELECT COUNT(*) AS total FROM uploads a'+filter,...params);
     const {page,pages,pageSize,offset}=paginate(url,total,24);
     const media=await all(`SELECT ${mediaColumns}
      FROM uploads a LEFT JOIN users u ON u.id=a.owner${filter}
      ORDER BY a.created DESC,a.id DESC LIMIT ? OFFSET ?`,...params,pageSize,offset);
     if(websiteImages||websiteVideos||shootFlyers)return send(res,{media,page,pages,total:Number(total)});
     const owners=!canStaff(u,'members')?[]:await all(`SELECT u.id,u.name,u.email FROM users u
      WHERE EXISTS (SELECT 1 FROM uploads a WHERE a.owner=u.id) ORDER BY LOWER(u.name),u.id`);
     return send(res,{media,owners,ownerId,page,pages,total:Number(total)});
    }
    if(p==='/api/admin/payments/model-test'&&method==='POST'){
     check(payments.testMode&&await payments.embeddedCheckoutKey(),'On-site Stripe test mode is required.',403);
     limit('stripe-model-test:'+u.id,3);
     const uid='model-qa-'+id(), password=id(), hash=await hashPassword(password);
     const testEmail=uid+'@example.com', now=new Date().toISOString();
     await db.exec('BEGIN IMMEDIATE');
     try{
      await run("INSERT INTO users(id,email,name,role,password,status,profile,created) VALUES(?,?,?,'model',?,'approved','{}',?)",
       uid,testEmail,'Sandbox Test Model',hash,now);
      await createModelTestShoot(uid);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{email:testEmail,password},201);
    }
    if(p==='/api/admin/payments/test'&&method==='POST'){
     limit('stripe-test:'+u.id,4);
     return send(res,await payments.startTestCheckout(u),201);
    }
    if(p==='/api/admin/payments/test-status'&&method==='POST'){
     const {requestId}=await body(req);
     const request=await one("SELECT id FROM requests WHERE id=? AND user_id=? AND event_id LIKE 'stripe-test-%'",text(requestId,100),u.id);
     check(request,'Test checkout not found.',404);
     return async()=>{
      await payments.refresh(request.id).catch(()=>{});
      const payment=await store.withRequest(()=>payments.forRequest(request.id));
      send(res,{status:payment.status});
     };
    }
    if(p==='/api/admin/payments/embedded'&&method==='PATCH'){
     const {publishableKey}=await body(req);
     await payments.savePublishableKey(text(publishableKey,200));
     return send(res,{ok:true});
    }
    if(p==='/api/admin/payments/connection'&&method==='POST'){
     limit('stripe-connection:'+u.id,6);
     return async()=>send(res,await payments.checkConnection());
    }
    const paymentAction=p.match(/^\/api\/admin\/payments\/([A-Za-z0-9_-]{1,100})\/(cancel|refund)$/);
    if(paymentAction&&method==='POST'){
     limit('stripe-payment-action:'+u.id,20);
     const [,requestId,action]=paymentAction;
     const {attempt,amount}=await body(req);
     const result=await payments.managePayment(requestId,action,attempt,amount);
     await audit(u.id,'payment.'+result.status,requestId);
     send(res,result);
     if(result.status==='refunded')return drainRefundEmails;
     return;
    }
    if(p==='/api/admin/payments'&&method==='GET'){
     await payments.reconcileAdminRefunds();
     const rows=await payments.list();
     const transactions=await Promise.all(rows.map(async row=>({...row,eventTitle:(await eventById(row.event_id)).title})));
     send(res,{configured:payments.configured,testMode:payments.testMode,liveMode:payments.liveMode,embedded:!!await payments.embeddedCheckoutKey(),publishableKeyInEnvironment:payments.publishableKeyInEnvironment,transactions});
     return drainRefundEmails;
    }
    if(p==='/api/admin/removed-drafts'&&method==='GET'){
     const drafts=(await getEvents({includeRemoved:true})).filter(event=>event.removedDraftAt);
     return send(res,{drafts:drafts.map(({id,title,removedDraftAt})=>({id,title,removedDraftAt}))});
    }
    if(p==='/api/admin/overview'&&method==='GET'){
     return send(res,{users:canStaff(u,'members')?(await all(`SELECT u.* FROM users u WHERE ${adminMemberFilter} ORDER BY u.created DESC`,'')).map(publicUser):[],events:canStaff(u,'shoots')?await Promise.all((await getEvents()).filter(e=>!isModelCheckoutTest(e.id)).map(async e=>({...e,ratingsAvailable:canStaff(u,'admin-operations')&&completedShoot(e),approvedSpots:await countedSpots(e.id),occupiedSpots:await countedSpots(e.id,true)}))):[],requests:canStaff(u,'attendance')?await Promise.all((await all('SELECT r.*,u.name,u.email,u.role,b.request_id AS booking_id,p.status AS payment_status,p.amount_cents,p.refunded_cents FROM requests r JOIN users u ON u.id=r.user_id LEFT JOIN event_booking_intents b ON b.request_id=r.id LEFT JOIN event_payments p ON p.request_id=r.id WHERE u.id NOT LIKE \'deleted-%\' AND r.event_id NOT LIKE ? AND r.event_id NOT LIKE ? ORDER BY r.created DESC','stripe-test-%','model-qa-%')).map(async r=>({...r,eventTitle:(await eventById(r.event_id)).title,automatic:!!r.booking_id}))):[],settings:await settings()});
    }
    if(p==='/api/admin/lockouts'){
     requireStaff(u,'admin-operations');
     if(method==='GET')return send(res,await currentLockouts(u));
     check(method==='POST','Use GET or POST.',405);
     const input=await body(req),uid=text(input.userId,100),expires=input.expires;
     check(uid&&Number.isSafeInteger(expires),'Select a current lockout.');
     const result=await operations.transaction(async()=>{
      const target=await one(`SELECT u.id,u.email,u.name FROM users u LEFT JOIN staff_access a ON a.user_id=u.id
       WHERE ${lockoutEligible} AND u.id=?`,Number(canStaff(u,'staff')),uid);
      check(target,'Account unavailable.',404);
      // Ignore an old unlock button if this address has since been locked again.
      const cleared=await run('DELETE FROM login_failures WHERE address_hash=? AND failures>=? AND expires=? AND expires>?',
       digest(target.email),maxFailures,expires,Date.now());
      check(cleared.changes,'This lockout expired or changed. Refresh the list.',409);
      await audit(u.id,'sign-in.unlocked',target.id);
      return target;
     });
     send(res,{ok:true});
     return ()=>mailer.signInUnlocked(result);
    }
    if(p==='/api/admin/members'&&method==='GET'){
     const members=await all(`SELECT u.*,v.verified_at,l.last_login_at,EXISTS(SELECT 1 FROM requests r WHERE r.user_id=u.id) AS has_requests
      FROM users u LEFT JOIN email_verifications v ON v.user_id=u.id LEFT JOIN user_logins l ON l.user_id=u.id
      WHERE ${adminMemberFilter} ORDER BY u.created DESC`,text(url.searchParams.get('member'),100));
     return send(res,{members:members.map(member=>({
      ...publicUser(member),emailVerified:!!member.verified_at,canChangeRole:!member.has_requests,lastLoginAt:member.last_login_at
     }))});
    }
    const memberReleasesRoute=p.match(/^\/api\/admin\/members\/([A-Za-z0-9_-]{1,100})\/releases$/);
    if(memberReleasesRoute&&method==='GET'){
     requireStaff(u,'admin-operations');
     const memberId=memberReleasesRoute[1];
     check(await one("SELECT 1 FROM users WHERE id=? AND role IN ('model','photographer') AND id NOT LIKE 'deleted-%'",memberId),'Member not found.',404);
     return send(res,{releaseCopies:await operations.memberReleaseCopies(memberId)});
    }
    const memberRatingsRoute=p.match(/^\/api\/admin\/members\/([A-Za-z0-9_-]{1,100})\/ratings$/);
    if(memberRatingsRoute&&method==='GET'){
     requireStaff(u,'admin-operations');
     const memberId=memberRatingsRoute[1];
     check(await one("SELECT 1 FROM users WHERE id=? AND role IN ('model','photographer') AND id NOT LIKE 'deleted-%'",memberId),'Member not found.',404);
     const received=await all(`SELECT p.half_stars,p.created,p.comment,p.work_again,u.name,u.role,e.id AS event_id,e.data AS event_data
      FROM shoot_peer_ratings p JOIN requests target ON target.id=p.target_request_id
      JOIN requests r ON r.id=p.request_id JOIN users u ON u.id=r.user_id
      JOIN events e ON e.id=r.event_id WHERE target.user_id=? ORDER BY p.created DESC,r.id`,memberId);
     return send(res,{ratings:received.map(({event_data,...row})=>{
      const event=JSON.parse(event_data);
      return {...row,eventTitle:event.title,eventStartsAt:event.startsAt,eventTimeZone:event.timeZone};
     })});
    }
    const memberRoleRoute=p.match(/^\/api\/admin\/members\/([A-Za-z0-9_-]{1,100})\/role$/);
    if(memberRoleRoute&&method==='PATCH'){
     const uid=memberRoleRoute[1],{role}=await body(req);
     await db.exec('BEGIN IMMEDIATE');
     try{
      const member=await one("SELECT id,role FROM users WHERE id=? AND role!='admin' AND id NOT LIKE 'deleted-%'",uid);
      check(member,'Member not found.',404);
      await validateMemberRole(member,role);
      if(role!==member.role){
       await run('UPDATE users SET role=? WHERE id=?',role,uid);
       await audit(u.id,'member.role-corrected',uid);
      }
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{ok:true});
    }
    if(p.startsWith('/api/admin/members/')&&method==='PATCH'){
     const uid=p.slice('/api/admin/members/'.length);
     const b=await body(req),address=email(b.email);
     await db.exec('BEGIN IMMEDIATE');
     try {
      const member=await one("SELECT * FROM users WHERE id=? AND role!='admin' AND id NOT LIKE 'deleted-%'",uid);
      check(member,'Member not found.',404);
      const role=b.role??member.role;
      await validateMemberRole(member,role);
      if(address!==member.email)requireStaff(u,'admin-operations');
      check(!await one('SELECT 1 FROM users WHERE email=? AND id<>?',address,uid),'This email is already registered.',409);
      const current=JSON.parse(member.profile);
      const {name,firstName,lastName}=memberName(b,current,member.name);
      const editable=['bio','location','specialties','specialtyList','height','measurements','heightFeet','heightInches','weightLbs','bustInches','waistInches','hipsInches','bustBand','bustCup','camera','cameraBrand','cameraModel','website','instagram','instagramHandle','xHandle','youtubeHandle','portfolioUrl',...modelAttributes.map(({key})=>key)];
      const updates=Object.fromEntries(editable.filter(key=>Object.hasOwn(b,key)).map(key=>[key,b[key]]));
      const profile={...profileFields(updates,current,role),firstName,lastName};
      await run('UPDATE users SET name=?,email=?,role=?,profile=? WHERE id=?',name,address,role,JSON.stringify(profile),uid);
      if(address!==member.email){
       await run('DELETE FROM sessions WHERE user_id=?',uid);
       await run('DELETE FROM resets WHERE user_id=?',uid);
       await run('DELETE FROM email_verifications WHERE user_id=?',uid);
       await run('DELETE FROM account_email_changes WHERE user_id=?',uid);
      }
      await audit(u.id,'member.edited',uid);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{ok:true});
    }
    if(p==='/api/admin/tester-invites'&&method==='GET'){
     return send(res,{configured:mailer.configured,maintenance:await maintenanceEnabled()});
    }
    if(p==='/api/admin/tester-invites'&&method==='POST'){
     const input=await body(req),address=email(input.email),name=text(input.name,121),note=text(input.note,1001);
     check(name.length<=120,'Enter a name of up to 120 characters.');
     check(note.length<=1000,'Enter a note of up to 1,000 characters.');
     check(mailer.configured,'Email is temporarily unavailable. Check the SMTP settings.',503);
     limit('tester-invites:'+u.id,20);
     limit('tester-invite-recipient:'+digest(address),2);
     return async()=>{
      if(!await mailer.testerInvite(address,{name:name||'there',note})){
       return send(res,{error:'The invite could not be sent. Try again shortly.'},503);
      }
      await audit(u.id,'tester-invite.sent','');
      return send(res,{ok:true},201);
     };
    }
    if(p==='/api/admin/email-templates'&&method==='GET'){
     const saved=new Map((await all('SELECT id,data FROM email_templates')).map(row=>[row.id,JSON.parse(row.data)]));
     return send(res,{templates:Object.entries(emailTemplates).map(([id,template])=>({
      id,...template,...saved.get(id),tokens:['siteTitle',...template.tokens],custom:saved.has(id)
     }))});
    }
    if(p.startsWith('/api/admin/email-templates/')&&['PATCH','DELETE'].includes(method)){
     const id=p.slice('/api/admin/email-templates/'.length);
     check(Object.hasOwn(emailTemplates,id),'Email template not found.',404);
     if(method==='DELETE'){
      await run('DELETE FROM email_templates WHERE id=?',id);
      await audit(u.id,'email-template.restored',id);
      return send(res,{ok:true});
     }
     const b=await body(req),values={};
     for(const [field,max] of Object.entries(editableTemplateFields)){
      const value=typeof b[field]==='string'?b[field].trim().replace(/\r\n/g,'\n'):'';
      check(value&&value.length<=max,`Enter ${field==='body'?'a message':field} of up to ${max} characters.`);
      check([...value.matchAll(templateToken)].every(([,token])=>token==='siteTitle'||emailTemplates[id].tokens.includes(token)),'Use only the placeholders listed for this template.');
      values[field]=value;
     }
     await run('INSERT INTO email_templates(id,data) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',id,JSON.stringify(values));
     await audit(u.id,'email-template.edited',id);
     return send(res,{ok:true});
    }
    if(p.startsWith('/api/admin/members/')&&method==='DELETE'){
     const uid=p.slice('/api/admin/members/'.length);
     await db.exec('BEGIN IMMEDIATE');
     try{
      const member=await one("SELECT id,role FROM users WHERE id=? AND role!='admin' AND id NOT LIKE 'deleted-%'",uid);
      check(member,'Member not found.',404);
      await deleteMemberAccount(member);
      await audit(u.id,'member.deleted',uid);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return async()=>{await uploadCleanup.drain();send(res,{ok:true});};
    }
    if(p.startsWith('/api/admin/users/')&&method==='PATCH'){
     const uid=p.slice(17),target=await one('SELECT * FROM users WHERE id=?',uid);
     check(target&&target.role!=='admin'&&!uid.startsWith('deleted-'),'Member not found.',404);
     const {status}=await body(req);
     check(['approved','declined','suspended','pending'].includes(status),'Choose a valid account status.');
     const approval=status==='approved';
     const updated=approval
      ? await run("UPDATE users SET status='approved' WHERE id=? AND status<>'approved'",uid)
      : await run('UPDATE users SET status=? WHERE id=?',status,uid);
     if(!approval)await run('DELETE FROM sessions WHERE user_id=?',uid);
     await audit(u.id,'member.'+status,uid);
     send(res,{ok:true});
     if(approval&&updated.changes)return ()=>mailer.approved(target);
     return;
    }
    if(p.startsWith('/api/admin/reset/')&&method==='POST'){
     const uid=p.slice(17),target=await one('SELECT role FROM users WHERE id=?',uid);
     check(!uid.startsWith('deleted-')&&target&&target.role!=='admin','Member account not found.',404);const token=await issueReset(uid);await audit(u.id,'reset.created',uid);return send(res,{path:'#reset/'+token,expiresMinutes:60});
    }
    const adminProfilePreview=p.match(/^\/api\/admin\/members\/([A-Za-z0-9_-]{1,100})\/preview$/);
    if(adminProfilePreview&&method==='GET'){
     const member=await one(`SELECT u.*,${emailGate} FROM users u WHERE id=? AND role!='admin' AND id NOT LIKE 'deleted-%'`,adminProfilePreview[1]);
     check(member,'Profile not found.',404);
     return send(res,{member:await publicProfile(member,u,publishedMember(member))});
    }
    const shootPreview=p.match(/^\/api\/admin\/events\/([A-Za-z0-9_-]{1,100})\/preview$/);
    if(shootPreview&&method==='GET'){
     const event=await eventById(shootPreview[1]);
     check(event.status==='draft'&&!isTestCheckoutEvent(event.id)&&!isModelCheckoutTest(event.id),'Draft shoot not found.',404);
     const savedTravel=event.destinationTravelSetId&&await one('SELECT data FROM destination_travel_sets WHERE id=?',event.destinationTravelSetId);
     const checkoutFees=await payments.feeSettings();
     return send(res,{event:eventForViewer(event,u,savedTravel?JSON.parse(savedTravel.data):undefined),checkoutFees});
    }
    const attendeeRoute=p.match(/^\/api\/admin\/events\/([A-Za-z0-9_-]{1,100})\/attendees$/);
    if(attendeeRoute&&method==='POST'){
     requireStaff(u,'admin-operations');
     const {memberId}=await body(req);
     await db.exec('BEGIN IMMEDIATE');
     try{
      const event=await eventById(attendeeRoute[1]);
      check(completedShoot(event),'Only completed shoots can have past attendance recorded.',409);
      const member=await one(`SELECT u.id,u.role FROM users u WHERE u.id=? AND u.status='approved'
       AND u.role IN ('model','photographer') AND u.id NOT LIKE 'deleted-%' AND u.id NOT LIKE 'model-qa-%'
       AND NOT EXISTS (SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)`,text(memberId,100));
      check(member,'Choose an approved member.',404);
      check(admissionPrice(event,member.role)===0,'Only free admission can be recorded here.',409);
      check(spotsLeft(event,await countedSpots(event.id,true))[member.role]>0,noSpots(member.role),409);
      check(!await one('SELECT 1 FROM requests WHERE event_id=? AND user_id=?',event.id,member.id),
       'This member already has a booking for the shoot.',409);
      const requestId=id(),now=new Date().toISOString();
      await run("INSERT INTO requests VALUES(?,?,?,'approved','',?,?)",requestId,event.id,member.id,now,now);
      await payments.createInvoice(requestId,event,member.role);
      await audit(u.id,'attendance.past_recorded',requestId);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{ok:true},201);
    }
    if(attendeeRoute&&method==='GET'){
     const event=await eventById(attendeeRoute[1]);
     const attendees=await all(`SELECT u.id,u.name,u.role,u.profile FROM requests r JOIN users u ON u.id=r.user_id
      WHERE r.event_id=? AND r.status='approved' AND u.role IN ('model','photographer') ORDER BY u.role,u.name,u.id`,event.id);
     const totals=await all(`SELECT p.live_mode,SUM(p.amount_cents-p.refunded_cents) AS total
      FROM event_payments p JOIN requests r ON r.id=p.request_id
      WHERE r.event_id=? AND p.status='paid' GROUP BY p.live_mode`,event.id);
     const roles={model:[],photographer:[]};
     for(const {id,name,role,profile} of attendees)roles[role].push({id,name,avatar:JSON.parse(profile).avatar??null});
     const totalFor=mode=>Number(totals.find(row=>row.live_mode===mode)?.total??0);
     const ratings=canStaff(u,'admin-operations')&&completedShoot(event)
      ?await all(`SELECT u.name,u.role,v.half_stars,v.created,v.comment FROM shoot_ratings v
       JOIN requests r ON r.id=v.request_id JOIN users u ON u.id=r.user_id
       WHERE r.event_id=? ORDER BY v.created DESC,r.id`,event.id):undefined;
     const peerRatings=ratings?await all(`SELECT p.half_stars,p.created,p.comment,p.work_again,u.name,u.role,
      targetUser.id AS target_user_id,targetUser.name AS target_name,targetUser.role AS target_role
      FROM shoot_peer_ratings p JOIN requests r ON r.id=p.request_id JOIN users u ON u.id=r.user_id
      JOIN requests target ON target.id=p.target_request_id JOIN users targetUser ON targetUser.id=target.user_id
      WHERE r.event_id=? ORDER BY p.created DESC,r.id,target.id`,event.id):undefined;
     let pastAttendeeCandidates;
     if(ratings){
      const remaining=spotsLeft(event,await countedSpots(event.id,true));
      const freeRoles=['model','photographer'].filter(role=>remaining[role]>0&&admissionPrice(event,role)===0);
      if(freeRoles.length){
       const members=await all(`SELECT u.id,u.name,u.role FROM users u WHERE u.status='approved'
        AND u.role IN (${freeRoles.map(()=>'?').join(',')}) AND u.id NOT LIKE 'deleted-%' AND u.id NOT LIKE 'model-qa-%'
        AND NOT EXISTS (SELECT 1 FROM signup_verifications sv WHERE sv.user_id=u.id)
        AND NOT EXISTS (SELECT 1 FROM requests r WHERE r.event_id=? AND r.user_id=u.id)
        ORDER BY u.name,u.id`,...freeRoles,event.id);
       pastAttendeeCandidates=members;
      }
     }
     return send(res,{attendees:roles,liveNetCents:totalFor(1),testNetCents:totalFor(0),ratings,peerRatings,pastAttendeeCandidates});
    }
    const draftDeletion=p.match(/^\/api\/admin\/events\/([A-Za-z0-9_-]{1,100})\/delete-draft$/);
    if(draftDeletion&&['GET','DELETE'].includes(method)){
     const eventId=draftDeletion[1];
     if(method==='GET'){
      const {event}=await removedDraftById(eventId);
      const upload=await draftFlyerUpload(event);
      const bundled=event.image?.match(/^\/(?:media\/)?assets\/([A-Za-z0-9_.-]+)$/)?.[1];
      const usage=upload?await mediaUsage(upload.id,false,eventId):bundled?await mediaUsage(bundled,true,eventId):null;
      return send(res,{title:event.title,image:event.image,bundled:Boolean(bundled),uploadId:upload?.id,uses:usage?.uses??[],
       usageToken:usage?.usageToken??''});
     }
     const input=await body(req);
     check(input?.confirm===true,'Confirm permanent deletion of this draft.');
     await db.exec('BEGIN IMMEDIATE');
     try{
      const {event,data}=await removedDraftById(eventId);
      check(!await one('SELECT 1 FROM requests WHERE event_id=? LIMIT 1',eventId),'Shoots with attendance history cannot be deleted.',409);
      if(input.uploadId){
       const upload=await draftFlyerUpload(event);
       check(upload&&upload.id===input.uploadId,'The draft flyer changed. Reopen the confirmation and try again.',409);
       const usage=await mediaUsage(upload.id,false,eventId);
       check(input.usageToken===usage.usageToken,'The flyer usage changed. Reopen the confirmation and review the current locations.',409);
       await usage.detach();
       check(await uploadCleanup.queueUpload(upload.id,upload.purpose),'Media file not found.',404);
       await audit(u.id,'media.deleted',upload.id+' · '+upload.purpose);
      }
      const result=await run('DELETE FROM events WHERE id=? AND data=?',eventId,data);
      check(result.changes,'The shoot changed. Reopen the confirmation and try again.',409);
      await audit(u.id,'shoot.draft_deleted',event.title);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     if(input.uploadId)return async()=>{await uploadCleanup.drain();send(res,{ok:true});};
     return send(res,{ok:true});
    }
    const draftDisposition=p.match(/^\/api\/admin\/events\/([A-Za-z0-9_-]{1,100})\/draft-disposition$/);
    if(draftDisposition&&method==='POST'){
     const eventId=draftDisposition[1],{removed}=await body(req);
     check(typeof removed==='boolean','Choose whether to remove or restore the draft.');
     await db.exec('BEGIN IMMEDIATE');
     try{
      const row=await one('SELECT data FROM events WHERE id=?',eventId);
      const event=row&&JSON.parse(row.data);
      check(event?.status==='draft'&&!isTestCheckoutEvent(eventId)&&!isModelCheckoutTest(eventId),'Draft shoot not found.',404);
      if(removed!==Boolean(event.removedDraftAt)){
       if(removed){
        check(!await one('SELECT 1 FROM requests WHERE event_id=? LIMIT 1',eventId),'Shoots with attendance history cannot be removed.',409);
        event.removedDraftAt=new Date().toISOString();
       }else delete event.removedDraftAt;
       const result=await run('UPDATE events SET data=? WHERE id=? AND data=?',JSON.stringify(event),eventId,row.data);
       check(result.changes,'The shoot changed. Refresh and try again.',409);
       await audit(u.id,removed?'shoot.draft_removed':'shoot.draft_restored',event.title);
      }
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{removed});
    }
    if(p==='/api/admin/events'&&method==='POST'){
     const b=await body(req);
     let event;
     await db.exec('BEGIN IMMEDIATE');
     try{
      event=await eventData(b,id());
      await run('INSERT INTO events VALUES(?,?)',event.id,JSON.stringify(event));
      await audit(u.id,'shoot.created',event.title);
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{event},201);
    }
    if(p.startsWith('/api/admin/events/')&&method==='PATCH'){const eid=p.slice(18),b=await body(req);let event;await db.exec('BEGIN IMMEDIATE');try{const previous=await eventById(eid);event=await eventData(b,eid,previous);await run('UPDATE events SET data=? WHERE id=?',JSON.stringify(event),eid);await audit(u.id,'shoot.updated',event.title);await db.exec('COMMIT');}catch(e){await db.exec('ROLLBACK');throw e;}return send(res,{event});}
    if(p.startsWith('/api/admin/requests/')&&method==='PATCH'){
     const {status}=await body(req);
     check(['approved','declined'].includes(status),'Choose approved or declined.');
     let decision;
     await db.exec('BEGIN IMMEDIATE');
     try {
      const request=await one('SELECT * FROM requests WHERE id=?',p.slice(20));
      check(request&&['pending','approved','declined'].includes(request.status),'Request is not active.',404);
      if(request.status!==status){
       const event=await eventById(request.event_id);
       const member=await one('SELECT name,email,role,status FROM users WHERE id=?',request.user_id);
       const payment=await payments.forRequest(request.id);
       let amount=0;
       if(status==='approved'){
        check(member?.status==='approved','Approve the member first.');
        check(!await payments.isAutomatic(request.id),'This booking is confirmed automatically when Stripe verifies payment.',409);
        check(event.status==='published'&&Date.parse(event.startsAt)>Date.now(),'This shoot is not open.');
        check(spotsLeft(event,await countedSpots(event.id,true))[member.role]>0,noSpots(member.role));
        const quote=await payments.createInvoice(request.id,event,member.role);
        amount=payment?.amount_cents??quote;
       }else{
        check(!payment||payment.status==='expired'||payment.refunded_cents===payment.amount_cents,'Resolve the payment before declining this request.',409);
       }
       await run('UPDATE requests SET status=?,updated=? WHERE id=?',status,new Date().toISOString(),request.id);
       await audit(u.id,'attendance.'+status,request.id);
       decision={requestId:request.id,member,event,status,amount,payment};
      }
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     send(res,{ok:true});
     if(decision)return ()=>mailer.attendanceDecision(decision);
     return;
    }
    if(p==='/api/admin/maintenance'&&method==='GET')return send(res,{enabled:await maintenanceEnabled()});
    if(p==='/api/admin/maintenance'&&method==='PATCH'){
     const {enabled}=await body(req);
     check(typeof enabled==='boolean','Choose whether maintenance mode is on.');
     await saveSiteControl('maintenance',Number(enabled));
     await audit(u.id,'website.maintenance',enabled?'Enabled':'Disabled');
     return send(res,{enabled});
    }
    if(p==='/api/admin/slides/video'&&method==='POST'){
     limit('slide-video:'+u.id,20);
     check(Number(req.headers['content-length']||0)<=slideVideoLimit,'Choose an MP4 video no larger than 20 MB.',413);
     const data=await rawBody(req,slideVideoLimit);
     const headerLength=data.length>=16?data.readUInt32BE(0):0;
     check(headerLength>=16&&headerLength<=data.length&&data.toString('ascii',4,8)==='ftyp','Choose a valid MP4 video.');
     const uid=id(),filename=uid+'.mp4',destination=path.join(store.directory,'uploads',filename);
     await writeFile(destination,data,{mode:0o600,flag:'wx'});
     try{await run('INSERT INTO uploads VALUES(?,?,?,?,?,?,?)',uid,u.id,'slide-video','video/mp4',filename,data.length,new Date().toISOString());}
     catch(error){await unlink(destination).catch(()=>{});throw error;}
     return send(res,{id:uid,url:'/media/'+uid},201);
    }
    if(p==='/api/admin/slides'&&method==='GET')return send(res,{slides:await slides(),images:slideImages,videos:slideVideos});
    if(p==='/api/admin/slides'&&method==='PATCH'){
     const {slides:input}=await body(req);
     check(Array.isArray(input)&&input.length<=12,'Choose up to 12 homepage slides.');
     const next=input.map(item=>({
      headline:text(item?.headline,80),accent:text(item?.accent,80),eyebrow:text(item?.eyebrow,100),
      caption:text(item?.caption,120),image:text(item?.image,200),video:text(item?.video,200)
     }));
     let queued=false;
     await db.exec('BEGIN IMMEDIATE');
     try {
      const previous=await slides();
      const retained=new Set([(await settings()).communityImage,...next.flatMap(slide=>[slide.image,slide.video])]);
      for(const slide of next){
       check(slide.headline,'Enter a headline for each slide.');
       check(await validSlideVideo(slide.video),'Choose an available background video.');
       check(await validWebsiteImage(slide.image,Object.hasOwn(slideImages,slide.image)),
        'Choose or upload an image for each slide.');
      }
      await run('INSERT INTO site_slides VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(next));
      for(const slide of previous){
       for(const [url,purpose] of [[slide.image,'slide'],[slide.video,'slide-video']]){
        if(url?.startsWith('/media/')&&!url.startsWith('/media/assets/')&&!retained.has(url)&&
           !(await mediaUsage(url.slice(7))).uses.length&&(await uploadCleanup.queueUpload(url.slice(7),purpose)))queued=true;
       }
      }
      await audit(u.id,'website.slides-updated',String(next.length));
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     if(queued)return async()=>{await uploadCleanup.drain();send(res,{slides:next});};
     return send(res,{slides:next});
    }
    if(p==='/api/admin/partners'&&method==='GET')return send(res,{partners:await partners(),columns:await siteControl('partnerColumns')??3});
    if(p==='/api/admin/partners'&&method==='PATCH'){
     const {partners:input,columns}=await body(req);
     check(columns===undefined||(Number.isInteger(columns)&&columns>=1&&columns<=24),'Enter a whole number from 1 to 24 for the column count.');
     check(Array.isArray(input)&&input.length<=24,'Choose up to 24 partner icons.');
     const logos=input.map(item=>({name:text(item?.name,100),image:text(item?.image,200)}));
     let queued=false;
     await db.exec('BEGIN IMMEDIATE');
     try {
      const previous=await partners();
      const retained=new Set([(await settings()).communityImage,...logos.map(logo=>logo.image)]);
      for(const logo of logos){
       check(logo.name,'Enter a name for each partner.');
       check(await validWebsiteImage(logo.image,defaultPartners.some(item=>item.image===logo.image)),
        'Choose or upload an icon for each partner.');
      }
      await run('INSERT INTO site_partners VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify(logos));
      if(columns!==undefined)await saveSiteControl('partnerColumns',columns);
      for(const {image} of previous){
       if(image.startsWith('/media/')&&!image.startsWith('/media/assets/')&&!retained.has(image)&&
          !(await mediaUsage(image.slice(7))).uses.length&&(await uploadCleanup.queueUpload(image.slice(7),'partner')))queued=true;
      }
      await audit(u.id,'website.partners-updated','Partner icons');
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     const data={partners:logos,columns:await siteControl('partnerColumns')??3};
     if(queued)return async()=>{await uploadCleanup.drain();send(res,data);};
     return send(res,data);
    }
    if(p==='/api/admin/checkout-fees'&&method==='GET')return send(res,await payments.feeSettings());
    if(p==='/api/admin/checkout-fees'&&method==='PATCH'){
     const {serviceCents,processingBps}=await body(req);
     check(Number.isInteger(serviceCents)&&serviceCents>=0&&serviceCents<=99999999,'Enter a service fee from $0 to $999,999.99.');
     check(Number.isInteger(processingBps)&&processingBps>=0&&processingBps<=10000,'Enter a processing rate from 0% to 100%.');
     await run(`INSERT INTO checkout_fees VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET
      service_cents=excluded.service_cents,processing_bps=excluded.processing_bps`,serviceCents,processingBps);
     await audit(u.id,'payment.fees-updated','Website checkout fees');
     return send(res,{serviceCents,processingBps});
    }
    if(p==='/api/admin/discounts'&&method==='GET'){
     const rows=await all('SELECT code,rate_bps,enabled FROM checkout_discounts ORDER BY code');
     return send(res,{discounts:rows.map(row=>({...row,link:'/?discount='+encodeURIComponent(row.code)+'#shoots'}))});
    }
    if(p==='/api/admin/discounts'&&method==='PATCH'){
     const input=await body(req),code=text(input.code,33).toUpperCase();
     check(discountCodePattern.test(code),'Use 3–32 letters, numbers, dashes, or underscores.');
     check(Number.isInteger(input.rateBps)&&input.rateBps>=1&&input.rateBps<=10000,'Enter a discount from 0.01% to 100%.');
     check(typeof input.enabled==='boolean','Choose whether the discount is active.');
     await run(`INSERT INTO checkout_discounts VALUES(?,?,?) ON CONFLICT(code) DO UPDATE SET
      rate_bps=excluded.rate_bps,enabled=excluded.enabled`,code,input.rateBps,Number(input.enabled));
     await audit(u.id,'payment.discount-updated',code);
     return send(res,{ok:true});
    }
    const discountQr=p.match(/^\/api\/admin\/discounts\/([A-Z0-9_-]{3,32})\/qr$/);
    if(discountQr&&method==='GET'){
     const code=discountQr[1];
     check(siteOrigin&&await one('SELECT 1 FROM checkout_discounts WHERE code=?',code),'Discount code not found.',404);
     const url=new URL('/?discount='+encodeURIComponent(code)+'#shoots',siteOrigin);
     const image=invoiceQrGif(url.href);
     res.writeHead(200,{'Content-Type':'image/gif','Content-Length':image.length,'Cache-Control':'private, no-store'});
     res.end(image);
     return;
    }
    if(p==='/api/admin/branding'&&method==='GET')return send(res,{defaults:defaultBranding});
    if(p==='/api/admin/settings'&&method==='PATCH'){
     const input=await body(req);
     for(const key of Object.keys(input)){
      requireStaff(u,editorWebsiteFields.includes(key)?'website':'settings');
     }
     let next;
     await db.exec('BEGIN IMMEDIATE');
     try{
      const previous=await settings();
      next={
       headline:text(input.headline??previous.headline,80),
       accent:text(input.accent??previous.accent,80),
       intro:text(input.intro??previous.intro,500),
       communityTitle:text(input.communityTitle??previous.communityTitle,80),
       communityAccent:text(input.communityAccent??previous.communityAccent,80),
       communityCopy:text(input.communityCopy??previous.communityCopy,2000),
       communityImage:text(input.communityImage??previous.communityImage,200),
       communityImageAlt:text(input.communityImageAlt??previous.communityImageAlt,200),
       communityImagePosition:text(input.communityImagePosition??previous.communityImagePosition,20),
       ...Object.fromEntries(Object.keys(brandAssetPurposes).map(field=>[field,text(input[field]??previous[field],200)])),
       contactEmail:email(input.contactEmail??previous.contactEmail),
       branding:siteBranding(input.branding,previous.branding)
      };
      check(next.headline&&next.accent&&next.communityTitle,'Complete the required headings.');
      if(next.communityImage!==previous.communityImage){
       check(await validWebsiteImage(next.communityImage,Object.hasOwn(slideImages,next.communityImage)),
        'Choose an available community image.');
      }
      for(const [field,purpose] of Object.entries(brandAssetPurposes)){
       if(next[field]===previous[field]||next[field]===defaultBrandAssets[field])continue;
       check(next[field].startsWith('/media/')&&await one(
        'SELECT 1 FROM uploads WHERE id=? AND purpose=?',next[field].slice(7),purpose
       ),'Choose a valid branding image for this setting.');
      }
      check(['top','center','bottom'].includes(next.communityImagePosition),'Choose where to focus the image.');
      await run('UPDATE settings SET data=? WHERE id=1',JSON.stringify(next));
      await audit(u.id,'website.updated',input.branding?'Global appearance':'Homepage and contact details');
      await db.exec('COMMIT');
     }catch(error){await db.exec('ROLLBACK');throw error;}
     return send(res,{settings:next});
    }
   }
   throw error(404,'Not found.');
  }catch(e){if(!res.headersSent){if(e.code==='23505'){e.status=409;e.message='This record already exists. Refresh and try again.';}if(e.code==='40001'){e.status=409;e.message='The data changed during this action. Please try again.';}if(!e.status)console.error('API error:',e.message);if(e.retryAfter)res.setHeader('Retry-After',String(e.retryAfter));send(res,{error:e.status?e.message:'Something went wrong. Please try again.'},e.status||500);
    return e.onLockout;
   }else res.end();}
  return true;
 }
 async function refreshPayment(requestId) {
  try{return await payments.refresh(requestId);}
  catch(error){console.warn('Unable to check Stripe payment status.',error.code);}
 }
 let refundEmailSweep;
 function drainRefundEmails() {
  if(!mailer.configured)return;
  if(refundEmailSweep)return refundEmailSweep;
  refundEmailSweep=(async()=>{
   const due=Date.now();
   const rows=await all(`SELECT n.refund_id,n.request_id,n.amount_cents,r.event_id,u.name,u.email,p.live_mode
    FROM event_refund_emails n JOIN requests r ON r.id=n.request_id JOIN users u ON u.id=r.user_id
    JOIN event_payments p ON p.request_id=n.request_id
    WHERE n.sent_at IS NULL AND n.retry_after<=? AND u.id NOT LIKE 'deleted-%' ORDER BY n.retry_after,n.refund_id LIMIT 10`,due);
   for(const row of rows){
    const lock=await run('UPDATE event_refund_emails SET retry_after=? WHERE refund_id=? AND sent_at IS NULL AND retry_after<=?',
     Date.now()+300_000,row.refund_id,due);
    if(!lock.changes)continue;
    const event=await eventById(row.event_id);
    if(await mailer.paymentRefund({requestId:row.request_id,member:row,event,amount:row.amount_cents,liveMode:row.live_mode})){
     await run('UPDATE event_refund_emails SET sent_at=? WHERE refund_id=?',new Date().toISOString(),row.refund_id);
    }
   }
  })().catch(error=>console.warn('Unable to send refund notifications.',error.code)).finally(()=>{refundEmailSweep=null;});
  return refundEmailSweep;
 }
 let checkoutSweep;
 function reconcileCheckouts() {
  if(checkoutSweep)return checkoutSweep;
  checkoutSweep=payments.pendingCheckouts().then(async ids=>{
   for(const id of ids){
    const decision=await refreshPayment(id);
    if(decision)await mailer.attendanceDecision(decision);
   }
  }).then(()=>store.withRequest(()=>payments.reconcileAdminRefunds())).then(drainRefundEmails)
   .catch(error=>console.warn('Unable to reconcile Stripe payments.',error.code)).finally(()=>{checkoutSweep=null;});
  return checkoutSweep;
 }
 // Send after the response and after releasing the request's database connection.
 async function handleRequest(...args) {
  const notify=await store.withRequest(()=>handle(...args));
  if(typeof notify==='function')await notify();
 }
 return {handle:handleRequest,websiteSettings:settings,sessionUser,cleanupUploads:uploadCleanup.drain,reconcileCheckouts,processInactiveMembers,runOperations:async()=>{await operations.runJobs();await studio.drain().catch(()=>console.warn("Campaign processing paused."));},backupTick:operations.backupTick};
}
