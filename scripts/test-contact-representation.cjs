const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const { NextResponse } = require('next/server')
function load(file, mocks = {}) {
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const module = { exports: {} }
  new Function('require', 'exports', 'module', source)(id => mocks[id] || require(id), module.exports, module)
  return module.exports
}
const helpers = load('src/lib/contact-representation.ts')
let state, authorized = true, writes = 0, failCreate = false, failLink = false
function reset() {
  state = { contacts: [
    { id:'w',name:'Synthetic Writer',type:'WRITER',agentId:'a',managerId:null },
    { id:'a',name:'Existing Agent',email:'agent@example.test',type:'AGENT' },
    { id:'a2',name:'Second Agent',type:'AGENT' },
    { id:'m',name:'Existing Manager',type:'MANAGER' },
  ], companies: [], links: [] }
  failCreate = false; failLink = false; writes = 0
}
function matches(row, where) {
  if (where.OR) return where.OR.some(w => matches(row,w))
  return Object.entries(where).every(([k,v]) => typeof v === 'object' && v !== null ? (v.in ? v.in.includes(row[k]) : String(row[k] || '').toLowerCase() === v.equals.toLowerCase()) : row[k] === v)
}
const db = {
  contact: {
    findUnique:async({where})=>state.contacts.find(c=>c.id===where.id)||null,
    findFirst:async({where})=>state.contacts.find(c=>matches(c,where))||null,
    create:async({data})=>{writes++;if(failCreate && data.type==='WRITER')throw Error('synthetic DB rejection');const c={id:`new-${state.contacts.length}`,...data};state.contacts.push(c);return c},
    update:async({where,data})=>{writes++;const c=state.contacts.find(c=>c.id===where.id);Object.assign(c,data);return c},
  },
  company: {
    findUnique:async({where})=>state.companies.find(c=>c.id===where.id)||null,
    findMany:async({where})=>state.companies.filter(c=>matches(c,where)),
    create:async({data})=>{const c={id:`co-${state.companies.length}`,...data};state.companies.push(c);return c},
  },
  contactRepresentation: {
    findFirst:async({where})=>state.links.find(c=>matches(c,where))||null,
    upsert:async({create})=>{writes++;if(failLink)throw Error('synthetic link failure');if(!state.links.some(c=>matches(c,create)))state.links.push(create);return create},
    deleteMany:async({where})=>{writes++;state.links=state.links.filter(c=>!matches(c,where));return{}},
  },
  $transaction:async(fn,opts)=>{assert.equal(opts.isolationLevel,'Serializable');const before=structuredClone(state);try{return await fn(db)}catch(e){state=before;throw e}},
}
const mocks = {'@/lib/db':{prisma:db},'@/lib/api-auth':{requireApiAuth:async()=>authorized?{id:'tester'}:NextResponse.json({error:'Unauthorized'},{status:401}),isAuthResponse:v=>v instanceof NextResponse},'@/lib/contact-representation':helpers,'@/lib/activity':{logActivity:async()=>{},calculateChanges:()=>null}}
const route=load('src/app/api/contacts/[id]/representation/route.ts',mocks)
const contacts=load('src/app/api/contacts/route.ts',mocks)
const detail=load('src/app/api/contacts/[id]/route.ts',mocks)
const request=body=>({json:async()=>body})
const ctx={params:Promise.resolve({id:'w'})}
const post=body=>route.POST(request(body),ctx)
;(async()=>{
 reset();authorized=false
 assert.equal((await post({role:'AGENT',action:'link',representativeId:'a2'})).status,401)
 assert.equal((await contacts.POST(request({}))).status,401)
 assert.equal((await detail.PATCH(request({agentId:'a2'}),ctx)).status,401)
 assert.equal(writes,0);authorized=true
 for(const body of [{role:'WRITER',action:'link'},{role:'AGENT',action:'destroy'},{role:'AGENT',action:'link',representativeId:'w'},{role:'AGENT',action:'link',representativeId:'m'},{role:'AGENT',action:'link',representativeId:'missing'}])assert.equal((await post(body)).status,400)
 assert.equal(writes,0)
 assert.equal((await post({role:'AGENT',action:'link',representativeId:'a'})).status,200);assert.equal(state.links.length,0)
 for(let i=0;i<2;i++)assert.equal((await post({role:'AGENT',action:'link',representativeId:'a2'})).status,200)
 assert.equal(state.links.length,1);assert.equal(state.contacts[0].agentId,'a')
 assert.equal((await post({role:'MANAGER',action:'link',representativeId:'m'})).status,200);assert.equal(state.links.length,2)
 assert.equal((await post({role:'AGENT',action:'unlink',representativeId:'a2'})).status,200);assert.equal(state.links.length,1)
 assert.equal((await post({role:'AGENT',action:'unlink',representativeId:'a'})).status,200);assert.equal(state.contacts[0].agentId,null);assert.equal(state.contacts.length,4)
 assert.equal((await post({role:'AGENT',action:'link',newRepresentative:{name:'existing agent'}})).status,409)
 assert.equal((await post({role:'AGENT',action:'link',newRepresentative:{name:'Different Name',email:'AGENT@example.test'}})).status,409)
 assert.equal((await post({role:'AGENT',action:'link',newRepresentative:{name:'New',email:'invalid'}})).status,400)
 const before=structuredClone(state);failLink=true
 assert.equal((await post({role:'MANAGER',action:'link',newRepresentative:{name:'New Manager',company:'Synthetic Company'}})).status,500)
 assert.deepEqual(state,before);failLink=false
 assert.equal((await post({role:'MANAGER',action:'link',newRepresentative:{name:'New Manager',company:'Synthetic Company'}})).status,200)
 assert.equal(state.contacts.at(-1).companyId,state.companies[0].id);assert.equal(state.contacts[0].managerId,null)
 assert.equal((await post({role:'AGENT',action:'link',newRepresentative:{name:'Another Agent',company:'synthetic company'}})).status,200);assert.equal(state.companies.length,1)
 reset();state.links.push({writerId:'w',representativeId:'a',role:'AGENT'});
 assert.equal((await detail.PATCH(request({agentId:null}),ctx)).status,200);assert.equal(state.links.length,0);
 reset();state.contacts[1].type='MANAGER'
 assert.equal((await detail.PATCH(request({name:'Updated',agentId:'a',managerId:null}),ctx)).status,200)
 assert.equal((await detail.PATCH(request({agentId:'m'}),ctx)).status,400)
 assert.equal((await detail.PATCH(request({agentId:null}),ctx)).status,200)
 reset();const original=structuredClone(state);failCreate=true
 assert.equal((await contacts.POST(request({name:'New Writer',type:'WRITER',newAgent:{name:'New Agent',company:'Agency'},newManager:{name:'New Manager'}}))).status,500)
 assert.deepEqual(state,original);failCreate=false
 assert.equal((await contacts.POST(request({name:'New Writer',type:'WRITER',newAgent:{name:'New Agent',company:'Agency'},managerId:'m'}))).status,200)
 assert.equal(state.contacts.at(-1).agentId,state.contacts.at(-2).id)
 assert.equal(state.contacts.at(-1).managerId,'m')
 assert.equal((await detail.PATCH(request({type:'AGENT'}),ctx)).status,400)
 console.log('Representation API: auth, multi-rep union, idempotent links, role/self validation, unlink primary/additional, duplicate guard, company reuse, transaction rollback, new-writer atomicity and unchanged legacy roles passed.')
})().catch(error=>{console.error(error);process.exitCode=1})
