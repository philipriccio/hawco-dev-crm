// Optional integration test. Run only against a disposable local representation_qa database.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const { PrismaClient, Prisma } = require('@prisma/client')
const url = process.env.REPRESENTATION_TEST_DATABASE_URL
if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname) || new URL(url).pathname !== '/representation_qa') throw new Error('A disposable localhost /representation_qa database is required')
const db = new PrismaClient({ datasourceUrl: url })
function load(file, mocks = {}) {
  const output = ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
  const m={exports:{}};new Function('require','exports','module',output)(id=>mocks[id]||require(id),m.exports,m);return m.exports
}
const helpers=load('src/lib/contact-representation.ts')
const mocks={'@/lib/db':{prisma:db},'@/lib/contact-representation':helpers,'@/lib/api-auth':{requireApiAuth:async()=>({id:'synthetic'}),isAuthResponse:()=>false},'@/lib/activity':{logActivity:async()=>{},calculateChanges:()=>null}}
const route=load('src/app/api/contacts/[id]/representation/route.ts',mocks)
const detail=load('src/app/api/contacts/[id]/route.ts',mocks)
const contacts=load('src/app/api/contacts/route.ts',mocks)
const req=body=>({json:async()=>body})
;(async()=>{
 await db.contactRepresentation.deleteMany();await db.contact.deleteMany();await db.company.deleteMany()
 const agent=await db.contact.create({data:{name:'Synthetic Existing Agent',type:'AGENT'}})
 const writer=await db.contact.create({data:{name:'Synthetic Writer',type:'WRITER',agentId:agent.id}})
 const ctx={params:Promise.resolve({id:writer.id})}
 const post=body=>route.POST(req(body),ctx)
 assert.equal((await post({role:'AGENT',action:'link',representativeId:agent.id,notes:'Canadian TV representation'})).status,200)
 assert.equal(await db.contactRepresentation.count(),1)
 assert.equal((await post({role:'AGENT',action:'link',newRepresentative:{name:'US Agent',company:'Synthetic Agency'},notes:'US television'})).status,200)
 assert.equal((await post({role:'MANAGER',action:'link',newRepresentative:{name:'New Manager',company:'synthetic agency'}})).status,200)
 assert.equal(await db.company.count(),1);assert.equal(await db.contactRepresentation.count(),3)
 assert.equal((await post({role:'AGENT',action:'link',newRepresentative:{name:'us agent'}})).status,409)
 assert.equal((await detail.PATCH(req({agentId:null}),ctx)).status,200)
 assert.equal((await db.contact.findUnique({where:{id:writer.id}})).agentId,null)
 assert.equal(await db.contactRepresentation.count(),2)
 const before=await db.contact.count();const companyBefore=await db.company.count()
 const originalError=console.error;console.error=()=>{}
 // Invalid writer enum forces the final insert to fail AFTER both nested reps are created.
 const failed=await contacts.POST(req({name:'Bad Writer',type:'WRITER',writerTier:'NOT_A_TIER',newAgent:{name:'Rollback Agent',company:'Rollback Company'},newManager:{name:'Rollback Manager'}}))
 console.error=originalError;assert.equal(failed.status,500);assert.equal(await db.contact.count(),before);assert.equal(await db.company.count(),companyBefore)
 const concurrent=await Promise.all([post({role:'AGENT',action:'link',newRepresentative:{name:'Concurrent Agent'}}),post({role:'AGENT',action:'link',newRepresentative:{name:'Concurrent Agent'}})])
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);assert.equal(await db.contact.count({where:{name:'Concurrent Agent'}}),1)
 // Check database constraints independently of API validation.
 await assert.rejects(db.contactRepresentation.create({data:{writerId:writer.id,representativeId:agent.id,role:'WRITER'}}))
 await assert.rejects(db.contactRepresentation.create({data:{writerId:writer.id,representativeId:writer.id,role:'AGENT'}}))
 await assert.rejects(db.$transaction(async tx=>{await helpers.resolveRepresentation(tx,{newManager:{name:'Explicit Rollback',company:'Rollback Again'}},'WRITER',writer.id);throw Error('rollback')},{isolationLevel:Prisma.TransactionIsolationLevel.Serializable}))
 assert.equal(await db.contact.count({where:{name:'Explicit Rollback'}}),0)
 await db.contact.delete({where:{id:writer.id}});assert.equal(await db.contactRepresentation.count(),0)
 console.log('PASS real PostgreSQL: additive migration, legacy primary+additional union, scope notes, company reuse, duplicate/concurrent creation protection, primary unlink, atomic nested failure rollback, role/self constraints and cascade.')
})().finally(()=>db.$disconnect()).catch(e=>{console.error(e);process.exitCode=1})
