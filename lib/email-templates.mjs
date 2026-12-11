const escapeHtml = value => String(value).replace(/[&<>"']/g, char => ({
 '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[char]));

function renderEmail({subject, heading, paragraphs, action, url}) {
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
  </div>
 </div>
</body></html>`;
 return {subject,text,html};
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
 }
};
