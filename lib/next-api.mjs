import { connectStore } from './store.mjs';
import { createApi } from './api.mjs';
const key=Symbol.for('southwestshoot.api');
async function getApi(){
 if(!globalThis[key])globalThis[key]=connectStore().then(store=>createApi(store)).catch(error=>{delete globalThis[key];throw error;});
 return globalThis[key];
}
export async function platformRequest(request){
 try{
  const api=await getApi();
  const headers=Object.fromEntries(request.headers.entries());
  const incoming={method:request.method,headers,socket:{remoteAddress:'next-proxy'},async *[Symbol.asyncIterator](){if(request.body)for await(const chunk of request.body)yield Buffer.from(chunk);}};
  const outgoingHeaders=new Headers({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
  let status=200,body=null;
  const outgoing={headersSent:false,setHeader(name,value){outgoingHeaders.set(name,value);},writeHead(code,values={}){status=code;for(const [k,v]of Object.entries(values))outgoingHeaders.set(k,String(v));this.headersSent=true;},end(value){body=value??null;}};
  await api.handle(incoming,outgoing,new URL(request.url));
  return new Response(request.method==='HEAD'?null:body,{status,headers:outgoingHeaders});
 }catch{console.error('Platform storage is unavailable. Check DATABASE_URL and DATA_DIR in the hosting environment.');return Response.json({error:'Storage is unavailable. Please try again later.'},{status:503});}
}
