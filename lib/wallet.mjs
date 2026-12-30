import {PKPass} from 'passkit-generator';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';

const pem=value=>value?.trim().replace(/\\n/g,'\n');
const label=value=>({defaultValue:{language:'en-US',value}});
export function walletStatus(env=process.env){
 return {
  apple:['APPLE_PASS_TYPE_ID','APPLE_TEAM_ID','APPLE_WWDR_PEM','APPLE_SIGNER_CERT_PEM','APPLE_SIGNER_KEY_PEM'].every(key=>!!env[key]?.trim()),
  google:['GOOGLE_WALLET_CLASS_ID','GOOGLE_WALLET_CLIENT_EMAIL','GOOGLE_WALLET_PRIVATE_KEY'].every(key=>!!env[key]?.trim())
 };
}
export async function walletPass(provider,{event,member,requestId,origin,brand},env=process.env){
 const qr=new URL('/#invoice/'+encodeURIComponent(requestId),origin).href;
 const when=new Intl.DateTimeFormat('en-US',{timeZone:event.timeZone||'America/Phoenix',dateStyle:'medium',timeStyle:'short'}).format(new Date(event.startsAt));
 const title=brand.title;
 if(provider==='google'){
  const classId=env.GOOGLE_WALLET_CLASS_ID.trim(),issuer=classId.split('.')[0];
  const pass={id:issuer+'.shoot_'+requestId,classId,state:'ACTIVE',cardTitle:label(title),header:label(event.title),
   subheader:label(when),barcode:{type:'QR_CODE',value:qr},textModulesData:[
    {id:'location',header:'Location',body:event.location||'See booking'},
    {id:'admission',header:'Attendee',body:member.name}
   ],...(event.endsAt?{validTimeInterval:{end:{date:new Date(event.endsAt).toISOString()}}}:{})};
  const token=jwt.sign({iss:env.GOOGLE_WALLET_CLIENT_EMAIL.trim(),aud:'google',typ:'savetowallet',
   origins:[new URL(origin).origin],payload:{genericObjects:[pass]}},pem(env.GOOGLE_WALLET_PRIVATE_KEY),{algorithm:'RS256'});
  return 'https://pay.google.com/gp/v/save/'+token;
 }
 const files={};
 for(const scale of [1,2,3]){
  const suffix=scale===1?'':'@'+scale+'x';
  const image=sharp(brand.logo).resize(29*scale,29*scale,{fit:'contain',background:brand.colors?.background||'#17191b'});
  files['icon'+suffix+'.png']=await image.png().toBuffer();
  files['logo'+suffix+'.png']=await sharp(brand.logo).resize(160*scale,50*scale,{fit:'inside'}).png().toBuffer();
 }
 const pass=new PKPass(files,{wwdr:pem(env.APPLE_WWDR_PEM),signerCert:pem(env.APPLE_SIGNER_CERT_PEM),
  signerKey:pem(env.APPLE_SIGNER_KEY_PEM),signerKeyPassphrase:env.APPLE_SIGNER_KEY_PASSWORD||undefined},{
  passTypeIdentifier:env.APPLE_PASS_TYPE_ID.trim(),teamIdentifier:env.APPLE_TEAM_ID.trim(),serialNumber:requestId,
  description:event.title,organizationName:title,logoText:title,backgroundColor:'rgb(20,24,27)',foregroundColor:'rgb(255,255,255)',labelColor:'rgb(255,133,45)'
 });
 pass.type='eventTicket';
 pass.primaryFields.push({key:'shoot',label:'SHOOT',value:event.title});
 pass.secondaryFields.push({key:'when',label:'LOCAL START',value:when},{key:'attendee',label:'ATTENDEE',value:member.name});
 pass.auxiliaryFields.push({key:'venue',label:'LOCATION',value:event.location||'See booking'});
 pass.setBarcodes(qr);
 pass.setRelevantDate(new Date(event.startsAt));
 if(event.endsAt)pass.setExpirationDate(new Date(event.endsAt));
 return pass.getAsBuffer();
}
