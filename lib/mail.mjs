import nodemailer from 'nodemailer';
import { emailTemplates } from './email-templates.mjs';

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

 async function deliver(type, address, message) {
  try {
   await transport.sendMail({
    from: {name: 'Southwest Shoot', address: sender},
    to: {address},
    ...message
   });
  } catch (error) {
   const code = typeof error.code === 'string' && /^[A-Z0-9_]+$/.test(error.code) ? error.code : 'UNKNOWN';
   console.warn(`Southwest Shoot email failed (${type}, ${code}).`);
  }
 }

 return {
  configured,
  async signup(user, verificationToken) {
   if (!transport) return;
   await Promise.all([
    deliver('signup confirmation', user.email, emailTemplates.signupConfirmation(user,origin)),
    deliver('admin signup alert', adminAddress, emailTemplates.adminSignupAlert(user,origin)),
    ...(verificationToken ? [deliver('email verification',user.email,emailTemplates.verifyEmail(user,verificationToken,origin))] : [])
   ]);
  },
  async approved(user) {
   if (!transport) return;
   await deliver('membership approval', user.email, emailTemplates.membershipApproval(user,origin));
  },
  async passwordReset(user,token) {
   if (!transport) return;
   await deliver('password reset',user.email,emailTemplates.passwordReset(user,token,origin));
  },
  async verifyEmail(user,token) {
   if (!transport) return;
   await deliver('email verification',user.email,emailTemplates.verifyEmail(user,token,origin));
  },
  async attendanceDecision(decision) {
   if (!transport) return;
   await deliver('attendance decision',decision.member.email,emailTemplates.attendanceDecision(decision,origin));
  }
 };
}
