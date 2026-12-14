import express from 'express';
import pkg from 'whatsapp-web.js';
import QRCode from 'qrcode';
import {randomInt, randomBytes, createCipheriv, timingSafeEqual} from 'node:crypto';
import {readFileSync, writeFileSync, renameSync, mkdirSync} from 'node:fs';
import {join} from 'node:path';
const {Client,LocalAuth}=pkg;
const app=express();
const admin=process.env.AMIGO_ADMIN_KEY || '', owner=process.env.AMIGO_OWNER_KEY || '', expected=process.env.AMIGO_EXPECTED_NUMBER || '';
const origin='https://zmphotodico-ai.github.io';
const site=origin+'/amigo-secreto/';
const dataDir=process.env.AMIGO_DATA_DIR || '/app/.wwebjs_auth';
if(admin.length<24 || owner.length<24 || !/^55\d{11}$/.test(expected)) throw Error('Configure as três variáveis AMIGO antes de iniciar.');
mkdirSync(dataDir,{recursive:true});
const file=join(dataDir,'amigo-secreto-jobs.json');
let jobs={};
try {jobs=JSON.parse(readFileSync(file,'utf8'))} catch(e){if(e.code!=='ENOENT')throw e}
function persist(){const temp=file+'.tmp';writeFileSync(temp,JSON.stringify(jobs),{mode:0o600});renameSync(temp,file)}
for(const job of Object.values(jobs))for(const p of job.people)if(p.status==='enviando')p.status='incerto';
persist();
const client=new Client({authStrategy:new LocalAuth({dataPath:join(dataDir,'amigo-session')}),puppeteer:{headless:true,executablePath:process.env.PUPPETEER_EXECUTABLE_PATH||undefined,args:['--no-sandbox','--disable-setuid-sandbox','--disable-dev-shm-usage','--disable-gpu','--no-zygote','--single-process']}});
let qr=null,actual='',ready=false;
client.on('qr',value=>{qr=value;ready=false;actual=''});
client.on('ready',()=>{actual=String(client.info?.wid?.user||'').replace(/\D/g,'');ready=actual===expected;qr=null;console.log(ready?'Amigo secreto: remetente autorizado conectado.':'Amigo secreto: remetente diferente do autorizado; envio bloqueado.')});
client.on('disconnected',()=>{ready=false;actual='';qr=null});
client.on('auth_failure',()=>{ready=false;actual='';qr=null});
client.initialize().catch(e=>console.error('Falha ao iniciar WhatsApp:',String(e?.message||e).slice(0,600)));
function equal(a,b){const x=Buffer.from(a),y=Buffer.from(b);return x.length===y.length&&timingSafeEqual(x,y)}
function authorized(key){return(req,res,next)=>{if(!equal(req.get('authorization')||'','Bearer '+key))return res.status(401).json({error:'Código de acesso incorreto.'});next()}}
app.use((req,res,next)=>{res.set('Cache-Control','no-store');res.set('Referrer-Policy','no-referrer');res.set('X-Content-Type-Options','nosniff');if(req.get('origin')===origin){res.set('Access-Control-Allow-Origin',origin);res.set('Vary','Origin');res.set('Access-Control-Allow-Headers','Authorization, Content-Type');res.set('Access-Control-Allow-Methods','GET, POST, OPTIONS')}if(req.method==='OPTIONS')return res.sendStatus(204);next()});
app.use(express.json({limit:'64kb'}));
const number=s=>{const raw=String(s||'').trim(),d=raw.replace(/\D/g,'');return !raw.startsWith('+')&&(d.length===10||d.length===11)?'55'+d:d};
function shuffle(a){a=[...a];for(let i=a.length-1;i>0;i--){const j=randomInt(i+1);[a[i],a[j]]=[a[j],a[i]]}return a}
function match(ids,rules){const blocked=new Set(rules.map(r=>r.join(':'))),owner=new Map();const opts=new Map(ids.map(a=>[a,shuffle(ids.filter(b=>a!==b&&!blocked.has(a+':'+b)))]));function visit(a,seen){for(const b of opts.get(a)){if(seen.has(b))continue;seen.add(b);if(!owner.has(b)||visit(owner.get(b),seen)){owner.set(b,a);return true}}return false}for(const a of shuffle(ids))if(!visit(a,new Set()))throw Error('Não há sorteio possível com essas restrições.');return new Map([...owner].map(([b,a])=>[a,b]))}
function seal(data){const key=randomBytes(32),iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv),body=Buffer.concat([cipher.update(JSON.stringify(data),'utf8'),cipher.final(),cipher.getAuthTag()]);return ['v1',key.toString('base64url'),iv.toString('base64url'),body.toString('base64url')].join('.')}
function validate(body){const {people,rules=[],date='',amount='',requestId}=body||{};if(!Array.isArray(people)||people.length<2||people.length>100||!Array.isArray(rules)||rules.length>10000||!/^[a-f0-9-]{36}$/i.test(requestId||''))throw Error('Lista, restrições ou identificação inválidas.');const p=people.map(x=>({id:String(x.id||''),name:String(x.name||'').trim(),phone:number(x.phone)}));if(p.some(x=>!/^[a-f0-9-]{36}$/i.test(x.id)||!x.name||x.name.length>80||!/^\d{10,15}$/.test(x.phone)||x.phone===expected))throw Error('Confirme todos os nomes e telefones. O número do robô não pode participar.');if(new Set(p.map(x=>x.id)).size!==p.length||new Set(p.map(x=>x.phone)).size!==p.length||new Set(p.map(x=>x.name.normalize('NFC').toLowerCase())).size!==p.length)throw Error('Cada participante precisa de nome e telefone exclusivos.');if(rules.some(r=>!Array.isArray(r)||r.length!==2||r[0]===r[1]||r.some(id=>!p.some(x=>x.id===id))))throw Error('Restrição inválida.');if(date&&!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Data inválida.');if(amount!==''&&(!Number.isFinite(Number(amount))||Number(amount)<0||Number(amount)>999999))throw Error('Valor inválido.');return{people:p,rules,date,amount,requestId}}
function createJob(body){const data=validate(body),m=match(data.people.map(x=>x.id),data.rules);return {id:data.requestId,created:Date.now(),people:data.people.map(p=>({...p,status:'pendente',link:site+'#revelar='+seal({giver:p.name,receiver:data.people.find(x=>x.id===m.get(p.id)).name,date:data.date,amount:data.amount})})),date:data.date,amount:data.amount}}
function publicJob(j){return {id:j.id,people:j.people.map(({id,name,status})=>({id,name,status}))}}
function message(p,j){return 'Olá, '+p.name+'! 🎄 Você está participando do nosso amigo secreto!'+(j.date?'\n📅 Data: '+j.date.split('-').reverse().join('/'):'')+(j.amount!==''?'\n🎁 Valor do presente: '+Number(j.amount).toLocaleString('pt-BR',{style:'currency',currency:'BRL'}):'')+'\n\nSeu link pessoal e secreto:\n'+p.link+'\n\nAbra somente você. Não compartilhe o link! 🤫'}
let active=false;
async function deliver(j){if(active||!ready)return;active=true;try{for(const p of j.people){if(!ready)break;if(p.status!=='pendente')continue;p.status='enviando';persist();try{const id=await client.getNumberId(p.phone);if(!id){p.status='falhou'}else if(!ready){p.status='pendente';break}else{await client.sendMessage(id._serialized,message(p,j),{linkPreview:false});p.status='enviado'}}catch{p.status='incerto'}finally{persist()}await new Promise(r=>setTimeout(r,1500));}}finally{active=false}}
app.get('/',(req,res)=>res.send('Amigo secreto — serviço de envio.'));
app.get('/api/health',authorized(admin),(req,res)=>res.json({ready,number:ready?actual:null,wrongNumber:!!actual&&!ready,busy:active}));
app.post('/api/draw',authorized(admin),(req,res)=>{if(!ready)return res.status(503).json({error:'WhatsApp autorizado não está conectado.'});if(active)return res.status(409).json({error:'Já existe um envio em andamento.'});try{const id=req.body?.requestId;if(jobs[id]&&Object.hasOwn(jobs,id))return res.json(publicJob(jobs[id]));const j=createJob(req.body);if(Object.keys(jobs).length>=100)throw Error('Limite de sorteios armazenados.');jobs[j.id]=j;persist();res.json(publicJob(j));void deliver(j)}catch(e){res.status(400).json({error:e.message})}});
app.get('/api/job/:id',authorized(admin),(req,res)=>{const j=Object.hasOwn(jobs,req.params.id)?jobs[req.params.id]:null;if(!j)return res.status(404).json({error:'Sorteio não encontrado.'});res.json(publicJob(j))});
app.post('/api/job/:id/retry',authorized(admin),(req,res)=>{const j=Object.hasOwn(jobs,req.params.id)?jobs[req.params.id]:null;if(!j)return res.sendStatus(404);if(!ready||active)return res.status(409).json({error:'Envio indisponível. Tente depois.'});for(const p of j.people)if(p.status==='falhou'||p.status==='incerto')p.status='pendente';persist();res.json(publicJob(j));void deliver(j)});
app.get('/api/connect',authorized(owner),async(req,res)=>res.json({ready,number:actual||null,qr:qr?await QRCode.toDataURL(qr):null}));
app.get('/connect',(req,res)=>res.type('html').send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Conectar o WhatsApp</title><style>body{font:18px system-ui;text-align:center;padding:25px}input,button{font:inherit;padding:10px}img{max-width:90%}</style><h1>Conectar WhatsApp do robô</h1><p>Digite o código privado do proprietário.</p><input id="key" type="password" autocomplete="off"><button id="go">Verificar</button><p id="status"></p><img id="qr" hidden><script>let timer;async function check(){try{const r=await fetch('/api/connect',{headers:{Authorization:'Bearer '+document.querySelector('#key').value}});const d=await r.json();document.querySelector('#status').textContent=d.error||(d.ready?'Conectado: '+d.number:d.number?'Número incorreto: '+d.number:'Escaneie o QR pelo WhatsApp → Aparelhos conectados.');const image=document.querySelector('#qr');image.hidden=!d.qr;if(d.qr)image.src=d.qr}catch{document.querySelector('#status').textContent='Não foi possível consultar.'}}document.querySelector('#go').onclick=()=>{clearInterval(timer);check();timer=setInterval(check,4000)}</script>`));
app.listen(process.env.PORT||8080,()=>console.log('Servidor de amigo secreto iniciado.'));
