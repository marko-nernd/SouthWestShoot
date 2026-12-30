import {randomBytes} from 'node:crypto';
import nodemailer from 'nodemailer';
import { renderTemplate } from './email-templates.mjs';
import {originalSiteTitle} from './branding.mjs';

export function createMailer({
 origin,
 username = process.env.SMTP_USER,
 appPassword = process.env.SMTP_APP_PASSWORD,
 adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'pixbymarko@gmail.com',
 readTemplate = async()=>undefined,
 readBranding = async()=>({title:originalSiteTitle}),
 createTransport = options => nodemailer.createTransport(options)
} = {}) {
 const sender = username?.trim();
 const password = appPassword?.replace(/\s/g, '');
 const adminAddress = adminEmail.trim();
 const configured = Boolean(origin && sender && password && adminAddress);
 if (!configured && (sender || password)) {
  console.warn('Email notifications require APP_ORIGIN, SMTP_USER, and SMTP_APP_PASSWORD.');
 }
 const transport = configured ? createTransport({
  host: 'smtp.gmail.com',
  port: 587,
  secure: false,
  requireTLS: true,
  auth: {user: sender, pass: password},
  connectionTimeout: 8000,
  greetingTimeout: 5000,
  socketTimeout: 10000
 }) : null;

 async function deliver(key, address, values, path, replyTo, attachments=[]) {
  if (!transport) return false;
  let custom;
  try {custom=await readTemplate(key);}
  catch {console.warn(`Using the default email template (${key}).`);}
  try {
   const branding=await readBranding();
   const message=renderTemplate(key,custom,values,new URL(path,origin).href,branding);
   await transport.sendMail({
    from: {name: branding.title, address: sender},
    to: {address},
    ...(replyTo?{replyTo:{address:replyTo}}:{}),
    ...message,
    ...(attachments.length?{attachments:[...(message.attachments??[]),...attachments]}:{})
   });
   return true;
  } catch (error) {
   const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'UNKNOWN';
   console.warn(`Email delivery failed (${key}, ${code}).`);
   return false;
  }
 }

 return {
  configured,
  testMessage:member=>deliver('deliveryTest',member.email,member,'/#admin/operations/tests'),
  promotion:(member,headline,message,address,code)=>deliver('promotion',member.email,{
   name:member.name,headline,message,address,unsubscribe:code?new URL('/#unsubscribe/'+code,origin).href:'Preview only'
  },'/#shoots'),
  async signup(user, verificationToken) {
   const results=await Promise.all([
    deliver('signupConfirmation',user.email,user,'/#dashboard'),
    deliver('adminSignupAlert',adminAddress,user,'/#admin/members'),
    ...(verificationToken?[deliver('verifyEmail',user.email,user,`/#verify-email/${verificationToken}`)]:[])
   ]);
   return results[2]??false;
  },
  staffSetup:(user,token)=>deliver('staffSetup',user.email,user,`/#reset/${token}`),
  testerInvite:(address,values)=>deliver('testerInvite',address,values,'/#signup'),
  approved:user=>deliver('membershipApproval',user.email,user,'/#login'),
  signInLocked:(user,minutes)=>deliver('signInLocked',user.email,{name:user.name,minutes},'/#forgot-password'),
  signInUnlocked:user=>deliver('signInUnlocked',user.email,{name:user.name},'/#login'),
  passwordReset:(user,token)=>deliver('passwordReset',user.email,user,`/#reset/${token}`),
  verifyEmail:(user,token)=>deliver('verifyEmail',user.email,{
   ...user,resendReference:randomBytes(4).toString('hex').toUpperCase()
  },`/#verify-email/${token}`),
  confirmEmailChange:(user,newEmail,token)=>deliver('confirmEmailChange',user.email,{name:user.name,newEmail},`/#confirm-email-change/${token}`),
  accountCode:(purpose,address,code)=>deliver(purpose==='delete'?'accountDeletionCode':'emailChangeCode',address,{code},'/#dashboard/security'),
  waitlistOffer:(user,event)=>deliver('waitlistOffer',user.email,{
   name:user.name,event:event.title,deadline:new Intl.DateTimeFormat('en-US',{dateStyle:'medium',timeStyle:'short',timeZone:event.timeZone||'America/Phoenix',}).format(new Date(Number(user.offer_until)))+' ('+(event.timeZone||'America/Phoenix')+')'
  },'/shoots/'+encodeURIComponent(event.id)),
  releaseSigned:({member,eventTitle,signature,filename,content})=>deliver('releaseSigned',member.email,{
   name:member.name,event:eventTitle,releaseTitle:signature.title,version:signature.version
  },'/#dashboard/releases',undefined,[{filename,content,contentType:'application/pdf'}]),
  eventReminder:(user,event)=>deliver('eventReminder',user.email,{
   name:user.name,event:event.title,location:event.location||'See shoot details',
   when:new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeStyle:'short',timeZone:event.timeZone||'America/Phoenix'}).format(new Date(event.startsAt))+' ('+(event.timeZone||'America/Phoenix')+')'
  },'/#invoice/'+encodeURIComponent(user.id)),
  inactivityWarning:(user,deadline)=>deliver('inactivityWarning',user.email,{
   name:user.name,deleteDate:new Intl.DateTimeFormat('en-US',{dateStyle:'long',timeStyle:'short',timeZone:'America/Phoenix'}).format(new Date(deadline))+' AZ'
  },'/#login'),
  accountDeleted:address=>deliver('accountDeleted',address,{},'/'),
  supportRequest(address,user,request){
   const role={model:'Model',photographer:'Photographer',admin:'Administrator'}[user.role];
   return deliver('supportRequest',address,{
    ...request,name:user.name,email:user.email,role,memberId:user.id,reference:request.reference||'None provided'
   },user.role==='admin'?'/#admin/security':'/#admin/members/'+encodeURIComponent(user.id),user.email);
  },
  paymentRefund({requestId,member,event,amount,liveMode}) {
   const price=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(amount/100);
   const mode=liveMode?'The funds go back to the original payment method.':'This was a Stripe test transaction. No money moved.';
   return deliver('paymentRefund',member.email,{name:member.name,event:event.title,amount:price,mode},`/#invoice/${requestId}`);
  },
  attendanceDecision({requestId,member,event,status,amount}) {
   const key=status==='declined'?'shootDecline':amount>0?'eventInvoice':'shootApproval';
   const price=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(amount/100);
   return deliver(key,member.email,{name:member.name,event:event.title,amount:price},`/#invoice/${requestId}`);
  }
 };
}
