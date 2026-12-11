import qrcode from 'qrcode-generator';

const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
 '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[char]));

function renderEmail({subject, heading, paragraphs, action, url, withQr=false}) {
 const text = [heading,...paragraphs,`${action}: ${url}`,'Southwest Shoot'].join('\n\n');
 const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;background:#f5f2eb;color:#121619;font-family:Arial,sans-serif;line-height:1.6">
 <div style="max-width:560px;margin:0 auto;padding:24px 12px">
  <div style="background:#121619;color:#fff;padding:16px 24px;font-weight:700;border-bottom:4px solid #f67b25">Southwest Shoot</div>
  <div style="background:#fff;padding:24px">
   <h1 style="font-size:24px;line-height:1.2;margin:0 0 16px">${escapeHtml(heading)}</h1>
   ${paragraphs.map(paragraph=>`<p style="margin:0 0 16px">${escapeHtml(paragraph)}</p>`).join('\n   ')}
   <p style="margin:24px 0 0"><a href="${escapeHtml(url)}" style="display:inline-block;padding:10px 16px;background:#f67b25;color:#121619;font-weight:700;text-decoration:none">${escapeHtml(action)}</a></p>
   ${withQr?'<p style="margin:18px 0 0"><img src="cid:invoice-status@southwestshoot.com" width="168" height="168" alt="Scan to open your invoice status" style="display:block;width:168px;height:168px"></p>':''}
  </div>
 </div>
</body></html>`;
 if(!withQr)return {subject,text,html};
 const code=qrcode(0,'M');
 code.addData(url);
 code.make();
 const image=code.createDataURL(5).split(',',2)[1];
 return {subject,text,html,attachments:[{
  filename:'invoice-status.gif',content:Buffer.from(image,'base64'),contentType:'image/gif',cid:'invoice-status@southwestshoot.com'
 }]};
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
 eventInvoice:{
  label:'Event invoice with QR code', tokens:['name','event','amount'],
  subject:'Southwest Shoot invoice: {event}', heading:'Your event invoice',
  body:'Hi {name},\n\nYour request for {event} was approved.\n\nAdmission: {amount}. Sign in to view your payment status and checkout options. Use the link or scan the QR code to open your invoice after signing in.',
  action:'View invoice and payment status'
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

export function renderTemplate(key, custom, values, url) {
 const template={...emailTemplates[key],...custom};
 const replace=value=>value.replace(templateToken,(_,token)=>values[token]??'');
 const line=value=>replace(value).replace(/[\r\n]+/g,' ');
 return renderEmail({subject:line(template.subject),heading:line(template.heading),
  paragraphs:replace(template.body).split(/\n\s*\n/),action:line(template.action),url,withQr:key==='eventInvoice'});
}
