import { z } from '@doot-games/sdk'

const presignSchema = z.object({
  contentType: z.enum(['image/png', 'image/jpeg', 'image/gif', 'image/webp']),
  // The exact byte size of the file; it is signed, so storage rejects any other.
  size: z.number().int().positive().max(UPLOAD_MAX_BYTES),
})

/** Presign a direct browser upload. Requires a session (uploads are durable). */
export default defineEventHandler(async (event) => {
  const user = await requireUser(event)
  if (!isStorageConfigured()) {
    throw createError({ statusCode: 501, statusMessage: 'Uploads are not configured.' })
  }
  const parsed = presignSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    const tooBig = parsed.error.issues.some((i) => i.path[0] === 'size' && i.code === 'too_big')
    throw createError({
      statusCode: tooBig ? 413 : 400,
      statusMessage: tooBig ? 'Image is too large (max 5 MB).' : 'Unsupported image type or size.',
    })
  }
  const ext = extensionFor(parsed.data.contentType)
  if (!ext) throw createError({ statusCode: 400, statusMessage: 'Unsupported image type.' })
  const key = `uploads/${user.id}/${crypto.randomUUID()}.${ext}`
  return presignUpload(key, parsed.data.contentType, parsed.data.size)
})
