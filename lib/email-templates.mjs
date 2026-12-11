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
 signupConfirmation(user, origin) {
  return renderEmail({
   subject:'We received your Southwest Shoot application',
   heading:'Your application is in',
   paragraphs:[`Hi ${user.name},`, 'Thanks for joining Southwest Shoot. Your application is waiting for admin review. You can sign in and edit your profile while you wait.'],
   action:'Open my workspace',
   url:new URL('/#dashboard',origin).href
  });
 },
 adminSignupAlert(user, origin) {
  return renderEmail({
   subject:'Southwest Shoot has a new member application',
   heading:'A new member is waiting for review',
   paragraphs:[`${user.name} applied as a ${user.role}.`, 'Open Members & approvals to review the application.'],
   action:'Review application',
   url:new URL('/#admin/members',origin).href
  });
 },
 membershipApproval(user, origin) {
  return renderEmail({
   subject:'Your Southwest Shoot account is approved',
   heading:'You’re approved',
   paragraphs:[`Hi ${user.name},`, 'Your account is approved. Sign in to open your workspace and request a spot on upcoming shoots.'],
   action:'Sign in to Southwest Shoot',
   url:new URL('/#login',origin).href
  });
 },
 passwordReset(user, token, origin) {
  return renderEmail({
   subject:'Reset your Southwest Shoot password',
   heading:'Reset your password',
   paragraphs:[`Hi ${user.name},`, 'This link works once and expires in one hour. If you did not request a reset, you can ignore this message.'],
   action:'Choose a new password',
   url:new URL(`/#reset/${token}`,origin).href
  });
 },
 verifyEmail(user, token, origin) {
  return renderEmail({
   subject:'Verify your Southwest Shoot email address',
   heading:'Verify your email address',
   paragraphs:[`Hi ${user.name},`, 'Confirm this address so you can receive updates about your Southwest Shoot account and bookings. The link expires in 24 hours.'],
   action:'Verify my email',
   url:new URL(`/#verify-email/${token}`,origin).href
  });
 },
 attendanceDecision({requestId,member,event,status,amount,payment}, origin) {
  const url=new URL(`/#invoice/${requestId}`,origin).href;
  const approved=status==='approved';
  const hasInvoice=approved&&amount>0;
  const price=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'}).format(amount/100);
  const paymentSummary=payment?.status==='paid'&&payment.refunded_cents<payment.amount_cents
   ? `Admission: ${price}. Sign in to see your current payment status.`
   : `Admission: ${price}. Sign in to view your payment status and checkout options.`;
  return renderEmail({
   subject:hasInvoice?`Southwest Shoot invoice: ${event.title}`:`Your Southwest Shoot request was ${status}`,
   heading:hasInvoice?'Your event invoice':approved?'Your spot was approved':'Your shoot request was declined',
   paragraphs:[`Hi ${member.name},`, `Your request for ${event.title} was ${status}.`,
    ...(hasInvoice?[paymentSummary,'Use the link or scan the QR code to open your invoice after signing in.']:[])],
   action:hasInvoice?'View invoice and payment status':'View request status',
   url,
   withQr:hasInvoice
  });
 }
};
