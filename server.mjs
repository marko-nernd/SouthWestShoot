import http from 'node:http';
import { stat } from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { connectStore } from './lib/store.mjs';
import { createApi } from './lib/api.mjs';
const root=fileURLToPath(new URL('./public/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.mp4':'video/mp4','.svg':'image/svg+xml','.webp':'image/webp'};
export async function createApp(options={}){
 const store=await connectStore(options.dataDir),api=createApi(store,options);
 const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','same-origin');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self' mailto:");
  try{
   const url=new URL(req.url,'http://localhost');
   if(url.pathname.startsWith('/api/')||url.pathname.startsWith('/media/')){await api.handle(req,res,url);return;}
   if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
   const relative=decodeURIComponent(url.pathname).replace(/^\/+/, '')||'index.html',file=path.resolve(root,relative);
   if(!file.startsWith(root)){res.writeHead(403);return res.end();}
   const info=await stat(file);if(!info.isFile())throw new Error('Not a file');
   const headers={'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':relative.startsWith('assets/')?'public, max-age=86400':'no-cache','Content-Length':info.size,'Accept-Ranges':'bytes'};
   const range=req.headers.range?.match(/^bytes=(\d+)-(\d*)$/);
   let start=0,end=info.size-1,status=200;
   if(range){start=Number(range[1]);end=range[2]?Math.min(Number(range[2]),info.size-1):info.size-1;if(start>end||start>=info.size){res.writeHead(416,{'Content-Range':`bytes */${info.size}`});return res.end();}status=206;headers['Content-Range']=`bytes ${start}-${end}/${info.size}`;headers['Content-Length']=end-start+1;}
   res.writeHead(status,headers);if(req.method==='HEAD')res.end();else createReadStream(file,{start,end}).on('error',()=>res.destroy()).pipe(res);
  }catch{if(!res.headersSent)res.writeHead(404,{'Content-Type':'text/plain'});res.end('Not found');}
 });
 server.requestTimeout=30000;
 server.on('close',()=>store.db.close());
 return {server,store};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 if(process.env.NODE_ENV==='production'&&!process.env.APP_ORIGIN)throw new Error('Set APP_ORIGIN to the public HTTPS origin before production startup.');
 const {server}=await createApp();const port=Number(process.env.PORT||4178);server.listen(port,process.env.HOST||(process.env.NODE_ENV==='production'?'0.0.0.0':'127.0.0.1'),()=>console.log(`Southwest Shoot: http://localhost:${port}`));
}
