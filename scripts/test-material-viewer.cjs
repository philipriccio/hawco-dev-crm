const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const { NextResponse } = require('next/server')
function load(file, mocks = {}) {
  const source = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true } }).outputText
  const module = { exports: {} }
  new Function('require', 'exports', 'module', source)(id => mocks[id] || require(id), module.exports, module)
  return module.exports
}
let authorized = true, material = { filename:'script.pdf',title:'Script',fileUrl:'private-file' }, reads = 0, fail = false, bytes = Buffer.from('%PDF-1.7\nfixture')
const storage = load('src/lib/file-storage.ts')
const helpers = load('src/lib/material-preview.ts', {'./file-storage':storage})
const mocks = {
  '@/lib/db':{prisma:{material:{findUnique:async()=>material}}},
  '@/lib/api-auth':{requireApiAuth:async()=>authorized?{id:'test'}:NextResponse.json({error:'Unauthorized'},{status:401}),isAuthResponse:v=>v instanceof NextResponse},
  '@/lib/file-storage':{...storage,getUploadedFileAccessUrl:async(url,name,disposition)=>{assert.equal(disposition,'attachment');return '/api/files/script.pdf?download=1'}},
  '@/lib/material-preview':{...helpers,readMaterialPreview:async()=>{reads++;if(fail)throw Error('Missing');return bytes}},
}
const preview = load('src/app/api/materials/[id]/preview/route.ts',mocks)
const download = load('src/app/api/materials/[id]/download/route.ts',mocks)
const request = {url:'https://crm.test/api/materials/id/preview'}
const ctx = {params:Promise.resolve({id:'id'})}
;(async()=>{
  authorized=false
  assert.equal((await preview.GET(request,ctx)).status,401)
  assert.equal((await download.GET(request,ctx)).status,401)
  assert.equal(reads,0)
  authorized=true
  let response = await preview.GET(request,ctx)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('content-type'),'application/pdf')
  assert.match(response.headers.get('content-disposition'),/^inline;/)
  assert.equal(response.headers.get('cache-control'),'private, no-store')
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),bytes)
  response = await download.GET(request,ctx)
  assert.equal(response.status,307)
  assert.equal(response.headers.get('location'),'/api/files/script.pdf?download=1')
  material.filename='script.docx'
  assert.equal((await preview.GET(request,ctx)).status,415)
  material.filename='script.pdf';fail=true
  assert.equal((await preview.GET(request,ctx)).status,422)
  fail=false;bytes=Buffer.from('<html>not a PDF</html>')
  assert.equal((await preview.GET(request,ctx)).status,422)
  material=null
  assert.equal((await preview.GET(request,ctx)).status,404)
  assert.equal((await download.GET(request,ctx)).status,404)
  assert.equal(helpers.materialPreviewKind('SCRIPT.PDF'),'pdf')
  assert.equal(helpers.materialPreviewKind('script.docx'),'docx')
  assert.equal(helpers.materialPreviewKind('script.html'),'unsupported')
  assert.match(storage.contentDispositionFilename('script.pdf','attachment'),/^attachment;/)
  assert.match(storage.contentDispositionFilename('script.pdf'),/^inline;/)
  assert.equal(await storage.getUploadedFileAccessUrl('/api/files/a.pdf','a.pdf','attachment'),'/api/files/a.pdf?download=1')
  await assert.rejects(()=>helpers.readMaterialPreview('https://untrusted.test/a.docx',100))
  await assert.rejects(()=>helpers.readMaterialPreview('/api/files/../secret',100))
  await assert.rejects(()=>helpers.extractDocumentText(Buffer.from('not a zip'),'docx'))
  let destroyed = false
  const oversizedStorage = load('src/lib/material-preview.ts', {'./file-storage':{
    getSpacesKeyFromUrl:()=> 'private-key',
    getS3Client:()=>({send:async()=>({ContentLength:101,Body:{destroy:()=>{destroyed=true}}})}),
  }})
  await assert.rejects(()=>oversizedStorage.readMaterialPreview('private-file',100),/too large/)
  assert.equal(destroyed,true)
  const { zipSync, strToU8 } = require('fflate')
  const doc = zipSync({
    '[Content_Types].xml':strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'),
    'word/document.xml':strToU8('<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Shallow &lt;script&gt;safe&lt;/script&gt;</w:t></w:r></w:p></w:body></w:document>'),
  })
  const text = await helpers.extractDocumentText(Buffer.from(doc),'docx')
  assert.match(text,/Shallow <script>safe<\/script>/)
  const page = load('src/app/materials/[id]/view/page.tsx',{
    ...mocks,
    '@/lib/auth':{getSession:async()=>authorized?{id:'test'}:null},
    'next/navigation':{redirect:()=>{throw Error('redirect')},notFound:()=>{throw Error('not found')}},
    '@/components/PdfMaterialPreview':{PdfMaterialPreview:()=>null},
    '@/components/MaterialReader':{MaterialReader:({children})=>children},
    '@/lib/material-preview':{...helpers,readMaterialPreview:async()=>Buffer.from(doc)},
  }).default
  material={filename:'script.docx',title:'Shallow',fileUrl:'private-file'}
  const html = require('react-dom/server').renderToStaticMarkup(await page(ctx))
  assert.match(html,/Text preview/)
  assert.match(html,/Download original/)
  assert.match(html,/&lt;script&gt;safe&lt;\/script&gt;/)
  assert.doesNotMatch(html,/<script>/)
  material.filename='script.fdx'
  assert.match(require('react-dom/server').renderToStaticMarkup(await page(ctx)),/preview isn’t available/)
  authorized=false
  await assert.rejects(()=>page(ctx),/redirect/)
  console.log('Material viewer: auth, original bytes, inline/attachment, unsupported/corrupt files, private-source boundary and safe Word text PASS')
})().catch(error=>{console.error(error);process.exit(1)})
