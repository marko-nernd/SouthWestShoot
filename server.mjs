import http from 'node:http';
import {readFile} from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import express from 'express';
import { connectStore } from './lib/store.mjs';
import { createApi } from './lib/api.mjs';
import {escapeHtml} from './lib/branding.mjs';
import {bundledMediaDirectory} from './lib/bundled-media.mjs';

const publicDirectory = fileURLToPath(new URL('./public/', import.meta.url));
const workspaceRoutes = new Map(Object.entries({
 events:'shoots', shoots:'shoots', models:'members', photographers:'members',
 members:'members', login:'login', signup:'signup', admin:'admin',
 dashboard:'dashboard', support:'support', about:'about', host:'admin/shoots', membership:'signup'
}));
const contentSecurityPolicy = "default-src 'self'; script-src 'self' https://js.stripe.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self' https://api.stripe.com; frame-src https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self' mailto:";

export async function createApp(options = {}) {
 const app = express();
 app.disable('x-powered-by');
 const store = await connectStore(options.dataDir);
 const api = createApi(store, options);
 const shell=await readFile(path.join(publicDirectory,'index.html'),'utf8');
 app.use((req, res, next) => {
  res.set({
   'X-Content-Type-Options':'nosniff',
   'X-Frame-Options':'DENY',
   'Referrer-Policy':'same-origin',
   'Content-Security-Policy':contentSecurityPolicy
  });
  next();
 });
 const bundledImages={index:false,redirect:false,maxAge:86400000};
 app.use('/media/assets',express.static(bundledMediaDirectory,{...bundledImages,fallthrough:false}));
 // Saved content and older clients still use /assets/ for bundled media.
 app.use('/assets',express.static(bundledMediaDirectory,bundledImages));
 app.use(async (req, res, next) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/media/')) {
   // Leave the body stream available to the API, including Stripe signature verification.
   await api.handle(req, res, url);
   return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
   res.sendStatus(405);
   return;
  }
  if(url.pathname==='/undefined'){
   res.set('Cache-Control','no-store');
   res.redirect(302,'/#dashboard/payments');
   return;
  }
  if(url.pathname==='/favicon.ico'){
   const {siteFavicon}=await api.websiteSettings();
   res.set('Cache-Control','no-cache').redirect(302,siteFavicon);
   return;
  }
  if (['/','/index.html'].includes(url.pathname)||/^\/shoots\/[A-Za-z0-9_-]{1,100}\/?$/.test(url.pathname)||
      /^\/(model|photographer)\/[A-Za-z0-9%_-]{1,1440}\/?$/.test(url.pathname)) {
   const {branding,siteFavicon,siteLogo}=await api.websiteSettings();
   const values={siteTitle:branding.title,siteFavicon,siteLogo};
   const html=shell.replace(/\{\{(siteTitle|siteFavicon|siteLogo)\}\}/g,(_,key)=>escapeHtml(values[key]));
   res.set('Cache-Control','no-cache').type('html').send(html);
   return;
  }
  const route = url.pathname.replace(/^\//, '').replace(/\/$/, '');
 const workspace = route==='admin/settings'?'admin/settings':workspaceRoutes.get(route);
  if (workspace) {
   res.redirect(307, '/#' + workspace);
   return;
  }
  next();
 });
 app.use(express.static(publicDirectory, {
  redirect:false,
  setHeaders(res, filename) {
   const isAsset = path.relative(publicDirectory, filename).startsWith('assets' + path.sep);
   res.setHeader('Cache-Control', isAsset ? 'public, max-age=86400' : 'no-cache');
  }
 }));
 app.use((_req, res) => res.status(404).type('text').send('Not found'));
 app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status >= 400 && error.status < 500 ? error.status : 500;
  res.status(status).json({error: status === 500 ? 'Something went wrong. Please try again.' : 'Invalid request.'});
 });
 const server = http.createServer(app);
 server.requestTimeout = 30000;
 let cleanupTimer,checkoutTimer,inactivityTimer,operationsTimer,backupTimer;
 server.on('listening',()=>{
  void api.cleanupUploads();
  cleanupTimer=setInterval(api.cleanupUploads,60_000);
  cleanupTimer.unref();
  void api.reconcileCheckouts();
  checkoutTimer=setInterval(api.reconcileCheckouts,30_000);
  checkoutTimer.unref();
  if(options.production??(process.env.NODE_ENV==='production')){
   void api.processInactiveMembers();
   inactivityTimer=setInterval(api.processInactiveMembers,60*60_000);
   inactivityTimer.unref();
  }
  if(process.env.NODE_ENV==='production'){
   void api.runOperations();
   operationsTimer=setInterval(api.runOperations,60_000);
   operationsTimer.unref();
   void api.backupTick();
   backupTimer=setInterval(api.backupTick,60*60_000);
   backupTimer.unref();
  }
 });
 server.on('close',()=>{
  clearInterval(cleanupTimer);
  clearInterval(checkoutTimer);
  clearInterval(inactivityTimer);
  clearInterval(operationsTimer);
  clearInterval(backupTimer);
  store.db.close();
 });
 return {server,store,processInactiveMembers:api.processInactiveMembers,runOperations:api.runOperations,backupTick:api.backupTick};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 process.env.NODE_ENV ||= process.argv.includes('--dev') ? 'development' : 'production';
 const production = process.env.NODE_ENV === 'production';
 if (production && !process.env.APP_ORIGIN?.trim() && !process.env.NEXT_PUBLIC_SITE_URL?.trim()) {
  throw new Error('Set APP_ORIGIN to the public HTTPS origin before production startup.');
 }
 const {server} = await createApp();
 const port = Number(process.env.PORT || 3000);
 const host = process.env.HOST || (production ? '0.0.0.0' : '127.0.0.1');
 server.listen(port, host, () => console.log(`Site server is listening on port ${port}`));
}
