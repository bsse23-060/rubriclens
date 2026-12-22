import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const port=Number(process.env.PORT??4173);
const allowed=new Set(['/','/index.html','/styles.css','/app.mjs','/src/engine.mjs','/data/benchmark.json','/data/model.json','/data/results.json','/data/challenge.json','/data/audit.json','/assets/favicon.svg']);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml'};
const server=http.createServer(async(req,res)=>{
 try{const pathname=new URL(req.url,'http://localhost').pathname;
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);res.end();return;}
  if(!allowed.has(pathname)){res.writeHead(404);res.end('Not found');return;}
  const filename=path.join(root,pathname==='/'?'index.html':pathname.slice(1)),body=await fs.readFile(filename);
  res.writeHead(200,{'Content-Type':mime[path.extname(filename)]??'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'});
  res.end(req.method==='HEAD'?undefined:body);
 }catch{res.writeHead(500);res.end('Local file unavailable');}
});
server.listen(port,'127.0.0.1',()=>console.log('RubricLens: http://127.0.0.1:'+server.address().port));
