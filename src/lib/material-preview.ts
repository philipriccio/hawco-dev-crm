import { readFile, stat } from 'fs/promises'
import { resolve, sep } from 'path'
import { GetObjectCommand } from '@aws-sdk/client-s3'
import { getS3Client, getSpacesKeyFromUrl } from './file-storage'

export function materialPreviewKind(filename: string): 'pdf' | 'docx' | 'text' | 'unsupported' {
  const extension = filename.split('.').pop()?.toLowerCase()
  return extension === 'pdf' ? 'pdf' : extension === 'docx' ? 'docx' : extension === 'txt' ? 'text' : 'unsupported'
}

// Only our private storage is read server-side. Never fetch arbitrary material URLs.
export async function readMaterialPreview(fileUrl: string, limit: number): Promise<Buffer> {
  const key = getSpacesKeyFromUrl(fileUrl)
  if (key) {
    const client = getS3Client()
    if (!client) throw new Error('Storage unavailable')
    const result = await client.send(new GetObjectCommand({ Bucket: process.env.SPACES_BUCKET!, Key: key }))
    if (!result.Body) throw new Error('File unavailable')
    const body = result.Body as AsyncIterable<Uint8Array> & { destroy?: () => void }
    if ((result.ContentLength || 0) > limit) { body.destroy?.(); throw new Error('File too large to preview') }
    const chunks: Uint8Array[] = []
    let size = 0
    for await (const chunk of body) {
      size += chunk.length
      if (size > limit) { body.destroy?.(); throw new Error('File too large to preview') }
      chunks.push(chunk)
    }
    return Buffer.concat(chunks)
  }
  if (process.env.NODE_ENV !== 'production' && fileUrl.startsWith('/api/files/')) {
    const parts = fileUrl.slice('/api/files/'.length).split('/')
    if (parts.some(p => !/^[a-zA-Z0-9._-]+$/.test(p) || p === '.' || p === '..')) throw new Error('Invalid file path')
    const root = resolve(process.cwd(), '.local-uploads')
    const path = resolve(root, ...parts)
    if (!path.startsWith(root + sep)) throw new Error('Invalid file path')
    if ((await stat(path)).size > limit) throw new Error('File too large to preview')
    const bytes = await readFile(path)
    if (bytes.length > limit) throw new Error('File too large to preview')
    return bytes
  }
  throw new Error('Preview is not available for this source')
}

export async function extractDocumentText(bytes: Buffer, kind: 'docx' | 'text'): Promise<string> {
  if (kind === 'text') return bytes.toString('utf8')
  // Validate the expanded archive size before handing it to the Word parser.
  const { unzipSync } = await import('fflate')
  let expandedSize = 0
  let files = 0
  unzipSync(bytes, { filter: entry => {
    expandedSize += entry.originalSize
    files++
    if (expandedSize > 50 * 1024 * 1024 || files > 2000) throw new Error('Document too large to preview')
    return false
  } })
  const { extractRawText } = await import('mammoth')
  const { value } = await extractRawText({ buffer: bytes })
  if (!value.trim()) throw new Error('No readable text in this document')
  if (value.length > 2_000_000) throw new Error('Document too large to preview')
  return value
}
