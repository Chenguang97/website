import { IncomingMessage } from 'node:http';
// Test-only capture of native Hono apps. Real sockets still use the official
// adapter unchanged; minimal legacy fake ServerResponse objects never go online.
import { createProductServer as product } from '../../server/product/http.mjs';
import { createDevServer as dev } from '../../server/dev-server.mjs';
import { createHttpApp } from '../../server/hono-http.mjs';
import { createProductApi as definition } from '../../server/product/product-api.mjs';
import { registerProductRoutes } from '../../server/product-routes.mjs';
import { registerSchedulingRoutes } from '../../server/scheduling-routes.mjs';
const names={'content-type':'Content-Type','cache-control':'Cache-Control','x-content-type-options':'X-Content-Type-Options','x-product-service':'X-Product-Service','referrer-policy':'Referrer-Policy','x-frame-options':'X-Frame-Options','content-security-policy':'Content-Security-Policy','set-cookie':'Set-Cookie','retry-after':'Retry-After'};
export async function captured(response,res) {
 const headers={};for(const[k,v]of response.headers)if(k!=='transfer-encoding')headers[names[k]||k]=k==='set-cookie'?(response.headers.getSetCookie().length===1?response.headers.getSetCookie()[0]:response.headers.getSetCookie()):v;
 res.writeHead(response.status,headers);res.end(await response.text());
}
export async function fetchInput(app,req,url,env={}) {
 const method=req.method||'GET',chunks=[];
 if(!['GET','HEAD'].includes(method))for await(const chunk of req)chunks.push(Buffer.from(chunk));
 const carrier=new Request(new URL(url,'http://localhost'),{method:['TRACE','TRACK','CONNECT'].includes(method)?'POST':method,headers:req.headers||{},...(!['GET','HEAD'].includes(method)?{body:Buffer.concat(chunks)}:{})});
 if(carrier.method!==method)Object.defineProperty(carrier,'method',{value:method});
 return app.fetch(carrier,{incoming:req,...env});
}
function wrap(server){const emit=server.emit;server.emit=function(event,...args){if(event!=='request'||args[0] instanceof IncomingMessage)return emit.call(this,event,...args);const[req,res]=args;void fetchInput(server.honoApp,req,req.url).then(response=>captured(response,res));return true;};return server;}
export function createProductServer(options={}){
 if(typeof options.businessHandler==='function'&&!options.businessHandler.routes){const old=options.businessHandler;options={...options,businessHandler:null,registerBusiness(app,input){app.all('/api/*',async(c,next)=>{let result;const data=input(c),res={writeHead(status,headers){result={status,headers};},end(body){result.body=body;}};if(!await old({...data,res}))return next();return c.body(result.body??null,result.status,result.headers);});}};}
 return wrap(product(options));
}
export const createDevServer=options=>wrap(dev(options));
export const readJsonBody=async req=>req.productBody;
export function createSchedulingRouteHandler(options){const app=createHttpApp();registerSchedulingRoutes(app,options);return async(req,res,pathname)=>{if(!((req.method==='GET'&&pathname==='/api/scheduling/status')||(req.method==='POST'&&pathname==='/api/scheduling/route')))return false;await captured(await fetchInput(app,req,pathname),res);return true;};}

export function createProductApi(options) {
 const api=definition(options);
 const callable=async input=>{const app=createHttpApp();let handled=false,handlerResponse;app.use("*",async(c,next)=>{await next();handlerResponse=c.res.clone();});registerProductRoutes(app,api,()=>{handled=true;return {...input,now:input.now===undefined?new Date():input.now};});app.notFound(c=>c.body(null));const response=await fetchInput(app,{...input.req,[Symbol.asyncIterator]:async function*(){}},input.url.href);if(handled)await captured(handlerResponse,input.res);return handled;};
 Object.defineProperties(callable,{routes:{value:api.routes},serviceFor:{value:api.serviceFor},errorResponse:{value:api.errorResponse}});return callable;
}

export function dispatchRequest(server,req,res) { void fetchInput(server.honoApp,req,req.url).then(response=>captured(response,res)); }
