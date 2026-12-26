/** Shrink an uploaded image to a small square that can be stored with the team. */
export async function shrinkImage(file: File, size = 96): Promise<string> {
  let bitmap: ImageBitmap
  try { bitmap = await createImageBitmap(file) } catch { throw new Error('That file could not be read as an image. Try a PNG or JPG.') }
  const canvas = Object.assign(document.createElement('canvas'), { width: size, height: size })
  const scale = Math.min(size / bitmap.width, size / bitmap.height)
  const [w, h] = [bitmap.width * scale, bitmap.height * scale]
  canvas.getContext('2d')!.drawImage(bitmap, (size - w) / 2, (size - h) / 2, w, h)
  bitmap.close()
  return canvas.toDataURL('image/webp', 0.85) // browsers without WebP encoding return PNG
}
