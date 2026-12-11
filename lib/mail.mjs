import nodemailer from 'nodemailer';

export function createMailer({
 origin,
 username = process.env.SMTP_USER,
 appPassword = process.env.SMTP_APP_PASSWORD,
 adminEmail = process.env.ADMIN_NOTIFICATION_EMAIL || 'pixbymarko@gmail.com',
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

 async function deliver(type, address, subject, text) {
  try {
   await transport.sendMail({
    from: {name: 'Southwest Shoot', address: sender},
    to: {address},
    subject,
    text
   });
  } catch (error) {
   const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'UNKNOWN';
   console.warn(`Southwest Shoot email failed (${type}, ${code}).`);
  }
 }

 return {
  async signup(user) {
   if (!transport) return;
   const dashboard = new URL('/#dashboard', origin).href;
   const admin = new URL('/#admin/members', origin).href;
   await Promise.all([
    deliver('signup confirmation', user.email, 'We received your Southwest Shoot application',
     `Hi ${user.name},\n\nThanks for joining Southwest Shoot. Your application is waiting for admin review. You can sign in and edit your profile while you wait.\n\n${dashboard}`),
    deliver('admin signup alert', adminAddress, 'Southwest Shoot has a new member application',
     `${user.name} applied as a ${user.role}. Review the application in Members & approvals.\n\n${admin}`)
   ]);
  },
  async approved(user) {
   if (!transport) return;
   const login = new URL('/#login', origin).href;
   await deliver('membership approval', user.email, 'Your Southwest Shoot account is approved',
    `Hi ${user.name},\n\nYour Southwest Shoot account is approved. Sign in to open your workspace and request a spot on upcoming shoots.\n\n${login}`);
  }
 };
}
