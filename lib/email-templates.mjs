import qrcode from 'qrcode-generator';
import { fileURLToPath } from 'node:url';
import {brandText,escapeHtml,originalSiteTitle} from './branding.mjs';

const logo={
 filename:'southwest-shoot-logo.png',
 path:fileURLToPath(new URL('../public/media/assets/logo.png',import.meta.url)),
 contentType:'image/png',
 cid:'logo@southwestshoot.com'
};

export function invoiceQrGif(url) {
 const code=qrcode(0,'M');
 code.addData(url);
 code.make();
 return Buffer.from(code.createDataURL(5).split(',',2)[1],'base64');
}

function renderEmail({subject, heading, paragraphs, action, url, withQr=false,verificationCode,siteTitle,attachment}) {
 const text = [heading,...(verificationCode?['Your verification code is '+verificationCode+'.']:[]),...paragraphs,`${action}: ${url}`,siteTitle].join('\n\n');
 const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;background:#121619;color:#f5f2eb;font-family:Barlow,Arial,sans-serif;line-height:1.6">
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" bgcolor="#121619"><tr><td align="center" style="padding:20px 12px">
 <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;border:1px solid #414744">
  <tr><td bgcolor="#121619" style="padding:6px 20px;border-bottom:3px solid #f67b25">
   <img src="cid:${attachment.cid}" width="196" alt="${escapeHtml(siteTitle)}" style="display:block;max-width:100%;height:auto;color:#f5f2eb;font:700 18px Arial,sans-serif">
  </td></tr>
  <tr><td bgcolor="#1c2223" style="padding:28px 24px;color:#f5f2eb">
   <h1 style="color:#f5f2eb;font-size:30px;letter-spacing:-.5px;line-height:1.15;margin:0 0 18px">${escapeHtml(heading)}</h1>
   ${verificationCode?`<p style="margin:0 0 18px;padding:14px 12px;background:#121619;border:1px solid #f67b25;text-align:center"><span style="display:block;color:#f5f2eb;font-size:14px">Verification code</span><strong style="display:block;color:#f67b25;font:bold 36px/1.3 Arial,sans-serif;letter-spacing:5px">${escapeHtml(verificationCode)}</strong></p>`:''}
   ${paragraphs.map(paragraph=>`<p style="color:#d6d6cf;margin:0 0 16px">${escapeHtml(paragraph)}</p>`).join('\n   ')}
   <p style="margin:24px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 18px;background:#f67b25;color:#121619;font-weight:700;text-decoration:none">${escapeHtml(action)}</a></p>
   ${withQr?'<p style="margin:18px 0 0"><img src="cid:invoice-status@southwestshoot.com" width="168" height="168" alt="Scan to open your invoice status" style="display:block;width:168px;height:168px;background:#fff"></p>':''}
  </td></tr>
 </table></td></tr></table>
</body></html>`;
 if(!withQr)return {subject,text,html,attachments:[attachment]};
 return {subject,text,html,attachments:[attachment,{
  filename:'invoice-status.gif',content:invoiceQrGif(url),contentType:'image/gif',cid:'invoice-status@southwestshoot.com'
 }]};
}

function renderVerificationEmail({subject,heading,body,action,url,resendReference,siteTitle,attachment}) {
 const paragraphs=body.split(/\n\s*\n/).map(part=>part.trim()).filter(Boolean);
 if(resendReference)paragraphs.unshift('Use this new link to verify your email address. It replaces the link in your previous email.');
 const text=[heading,...paragraphs,`${action}: ${url}`,siteTitle].join('\n\n');
 const html=`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;background-color:#fff;color:#171717;font-family:Arial,sans-serif">
 <div style="max-width:540px;margin:auto;padding:24px;color:#171717">
  ${attachment?`<p style="margin:0 0 12px;background:#121619;padding:8px"><img src="cid:${attachment.cid}" width="196" alt="" style="display:block;max-width:100%;height:auto"></p>`:''}
  <p style="margin:0 0 16px;font-size:14px;font-weight:bold;color:#171717">${escapeHtml(siteTitle)}</p>
  <h1 style="margin:0 0 20px;color:#171717;font-size:26px">${escapeHtml(heading)}</h1>
  ${paragraphs.map(paragraph=>`<p style="margin:0 0 16px;color:#171717;line-height:1.5">${escapeHtml(paragraph)}</p>`).join('')}
  <p style="margin:0 0 16px"><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 18px;background-color:#f67b25;color:#171717;font-weight:bold;text-decoration:none">${escapeHtml(action)}</a></p>
  <p style="margin:0 0 6px;color:#171717">You can also copy and paste this link into your browser.</p>
  <p style="margin:0;overflow-wrap:anywhere;word-break:break-all"><a href="${escapeHtml(url)}" style="color:#174c8f">${escapeHtml(url)}</a></p>
 </div>
</body></html>`;
 return {subject,text,html,...(attachment?{attachments:[attachment]}:{})};
}

export const emailTemplates = {
 signupConfirmation:{
  label:'Signup confirmation', tokens:['name'],
  subject:'We received your Southwest Shoot application', heading:'Your application is in',
  body:'Hi {name},\n\nThanks for joining Southwest Shoot. Your application is waiting for admin review. You can sign in and edit your profile while you wait.',
  action:'Open my workspace'
 },
 adminSignupAlert:{
  label:'New application alert to admin', tokens:['name','role'],
  subject:'Southwest Shoot has a new member application', heading:'A new member is waiting for review',
  body:'{name} applied as a {role}.\n\nOpen Members & approvals to review the application.', action:'Review application'
 },
 membershipApproval:{
  label:'Membership approval', tokens:['name'],
  subject:'Your Southwest Shoot account is approved', heading:'You’re approved',
  body:'Hi {name},\n\nYour account is approved. Sign in to open your workspace and request a spot on upcoming shoots.',
  action:'Sign in to Southwest Shoot'
 },
 staffSetup:{
  label:'Staff setup invitation', tokens:['name'],
  subject:'Set up your {siteTitle} staff account', heading:'You’re invited to join the staff',
  body:'Hi {name},\n\nChoose a password to activate your {siteTitle} staff account. This private link works once and expires in 24 hours.',
  action:'Set up my account'
 },
 testerInvite:{
  label:'Tester invitation', tokens:['name','note'],
  subject:'Help us test {siteTitle}', heading:'You’re invited to test {siteTitle}',
  body:'Hi {name},\n\nWe’d like your help trying {siteTitle}. Use the button below to create a model or photographer account. After you verify your email and we approve your account, try setting up your profile, browsing shoots, and exploring the directory.\n\nPlease send any bugs or feedback using the Support form.\n\n{note}',
  action:'Create a test account'
 },
 signInLocked:{
  label:'Sign-in lockout', tokens:['name','minutes'],
  subject:'Your {siteTitle} sign-in is temporarily locked', heading:'Try again in {minutes} minutes',
  body:'Hi {name},\n\nAfter five incorrect password attempts, we locked sign-in to your {siteTitle} account for {minutes} minutes. You can try again when the lock expires.\n\nIf you did not make these attempts, reset your password.',
  action:'Reset password'
 },
 signInUnlocked:{
  label:'Early sign-in unlock', tokens:['name'],
  subject:'Your {siteTitle} sign-in is unlocked', heading:'You can sign in now',
  body:'Hi {name},\n\nAn administrator unlocked your {siteTitle} account early. You can sign in now with your usual password.',
  action:'Sign in'
 },
 passwordReset:{
  label:'Password reset', tokens:['name'],
  subject:'Reset your Southwest Shoot password', heading:'Reset your password',
  body:'Hi {name},\n\nThis link works once and expires in one hour. If you did not request a reset, you can ignore this message.',
  action:'Choose a new password'
 },
 verifyEmail:{
  label:'Email verification', tokens:['name'],
  subject:'Verify your Southwest Shoot email address', heading:'Verify your email address',
  body:'Hi {name},\n\nConfirm this address so you can receive updates about your Southwest Shoot account and bookings. The link expires in 24 hours.',
  action:'Verify my email'
 },
 accountDeletionCode:{
  label:'Account deletion code', tokens:['code'],
  subject:'Your Southwest Shoot account deletion code', heading:'Confirm account deletion',
  body:'This code expires in 15 minutes. Enter it in the Delete account window only if you want to permanently delete your account. If you did not request this, ignore this email.',
  action:'Open Southwest Shoot'
 },
 confirmEmailChange:{
  label:'Email change confirmation link', tokens:['name','newEmail'],
  subject:'Confirm your {siteTitle} email change', heading:'Confirm your email change',
  body:'Hi {name},\n\nYou asked to change the email address on your {siteTitle} account to {newEmail}. Confirm below to update your sign-in email. The link works once and expires in one hour.\n\nIf you did not request this change, ignore this email.',
  action:'Confirm email change'
 },
 emailChangeCode:{
  label:'Email change confirmation code', tokens:['code'],
  subject:'Confirm your new Southwest Shoot email address', heading:'Confirm the change to your sign-in email',
  body:'Your verification code is {code}. It expires in 15 minutes. Enter it in the email change form. If you did not request this, ignore this email.',
  action:'Open Southwest Shoot'
 },
 waitlistOffer:{
  label:'Waitlist spot available', tokens:['name','event','deadline'],
  subject:'A spot opened up for {event}', heading:'Your waitlist spot is available',
  body:'Hi {name},\n\nA spot for {event} is reserved for you until {deadline}. Sign in and complete your booking before that time to claim it.',
  action:'Claim my spot'
 },
 releaseSigned:{
  label:'Signed release copy',tokens:['name','event','releaseTitle','version'],
  subject:'Your signed release for {event}',heading:'Your release is signed',
  body:'Hi {name},\n\nThank you for signing the {releaseTitle} (version {version}) for {event}. A PDF copy of your signed agreement is attached for your records. You can also download it anytime from Release Forms in your account.',
  action:'View my release forms'
 },
 eventReminder:{
  label:'Upcoming shoot reminder', tokens:['name','event','when','location'],
  subject:'Upcoming shoot reminder for {event}', heading:'Your next shoot is coming up',
  body:'Hi {name},\n\nYou are booked for {event} on {when}. Location: {location}. Open your booking for details, check-in QR code and any required release form.',
  action:'View my booking'
 },
 inactivityWarning:{
  label:'Inactive account deletion warning', tokens:['name','deleteDate'],
  subject:'Your {siteTitle} account is scheduled for deletion', heading:'Sign in to keep your account',
  body:'Hi {name},\n\nWe noticed that you have not signed in to {siteTitle} for at least 18 months. Your account, profile, and uploaded media are scheduled for permanent deletion on {deleteDate}, 90 days after this warning.\n\nSign in before that date to keep your account active and cancel the scheduled deletion. If you have forgotten your password, you can reset it from the sign-in page.',
  action:'Sign in to keep my account'
 },
 accountDeleted:{
  label:'Account deletion confirmation', tokens:[],
  subject:'Your Southwest Shoot account was permanently deleted', heading:'Your account was deleted',
  body:'Your Southwest Shoot account, profile, and uploaded media were permanently deleted. Your account cannot be restored. Any payment records kept for accounting no longer contain your Southwest Shoot account details.',
  action:'Visit Southwest Shoot'
 },
 supportRequest:{
  label:'Member support request', tokens:['name','email','role','memberId','category','subject','message','reference'],
  subject:'Southwest Shoot support: {category} · {subject}', heading:'New support request',
  body:'{name} ({role}) submitted a support request.\n\nEmail: {email}\n\nMember ID: {memberId}\n\nCategory: {category}\n\nSubject: {subject}\n\nShoot or booking reference: {reference}\n\n{message}',
  action:'Open the member record'
 },
 eventInvoice:{
  label:'Event invoice with QR code', tokens:['name','event','amount'],
  subject:'Southwest Shoot invoice: {event}', heading:'Your event invoice',
  body:'Hi {name},\n\nYour request for {event} was approved.\n\nAdmission: {amount}. Sign in to view your payment status and checkout options. Use the link or scan the QR code to open your invoice after signing in.',
  action:'View invoice and payment status'
 },
 paymentRefund:{
  label:'Payment refund', tokens:['name','event','amount','mode'],
  subject:'Southwest Shoot refund for {event}', heading:'Your refund was issued',
  body:'Hi {name},\n\nA refund of {amount} was issued for {event}. {mode}\n\nSign in to see the updated payment record.',
  action:'View refunded payment'
 },
 deliveryTest:{
  label:'Test center delivery',tokens:['name'],subject:'Southwest Shoot delivery test',heading:'Your test email arrived',
  body:'Hi {name}, this message was sent from the admin test center.',action:'Return to test center'
 },
 promotion:{
  label:'Member promotion',tokens:['name','headline','message','unsubscribe'],
  subject:'{headline}', heading:'{headline}',body:'Hi {name},\n\n{message}',action:'Explore shoots'
 },
 shootApproval:{
  label:'Shoot request approval', tokens:['name','event'],
  subject:'Your Southwest Shoot request was approved', heading:'Your spot was approved',
  body:'Hi {name},\n\nYour request for {event} was approved.', action:'View request status'
 },
 shootDecline:{
  label:'Shoot request declined', tokens:['name','event'],
  subject:'Your Southwest Shoot request was declined', heading:'Your shoot request was declined',
  body:'Hi {name},\n\nYour request for {event} was declined.', action:'View request status'
 }
};

export const editableTemplateFields = {subject:180,heading:120,body:5000,action:80};
export const templateToken = /\{([a-zA-Z][a-zA-Z0-9_]*)\}/g;

export function renderTemplate(key, custom, values, url,{title:siteTitle=originalSiteTitle,logo:customLogo}={}) {
 const template={...emailTemplates[key],...custom};
 const tokens={...values,event:brandText(values.event,siteTitle),siteTitle};
 const attachment=customLogo?{filename:'website-logo.png',content:customLogo,contentType:'image/png',cid:logo.cid}:logo;
 const replace=value=>String(value??'').replace(/\{([a-zA-Z][a-zA-Z0-9_]*)\}|\bSouthwest Shoot\b/gi,(_,token)=>token?(tokens[token]??''):siteTitle);
 const line=value=>replace(value).replace(/[\r\n]+/g,' ');
 if(key==='verifyEmail'){
  const defaults=emailTemplates.verifyEmail;
  const subject=line(template.subject).trim()||line(defaults.subject);
  const resendReference=values.resendReference;
  return renderVerificationEmail({
   subject:resendReference?`New link: ${subject} [${resendReference}]`:subject,
   heading:line(template.heading).trim()||line(defaults.heading),
   body:replace(template.body).trim()||replace(defaults.body),
   action:line(template.action).trim()||line(defaults.action),
   url,resendReference,siteTitle,attachment:customLogo?attachment:undefined
  });
 }
 const paragraphs=replace(template.body).split(/\n\s*\n/);
 if(key==='promotion'&&values.address)paragraphs.push(values.address+' '+'You opted in to shoot promotions. Unsubscribe: '+values.unsubscribe);
 const verificationCode=key==='accountDeletionCode'?values.code:undefined;
 if(values.code&&!verificationCode&&!template.body.includes('{code}'))paragraphs.push('Verification code: '+values.code);
 const optOut=key==='promotion'&&values.unsubscribe?.startsWith('https://');
 return renderEmail({subject:line(template.subject),heading:line(template.heading),paragraphs,action:optOut?'Unsubscribe':line(template.action),url:optOut?values.unsubscribe:url,verificationCode,withQr:key==='eventInvoice',siteTitle,attachment});
}
