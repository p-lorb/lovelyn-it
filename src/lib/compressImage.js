// Shrinks a photo in the browser before it is uploaded, so new product
// photos are small. Phone photos are often 3–8 MB; after this they are
// typically 150–400 KB.

export const MAX_IMAGE_WIDTH = 1200

const JPEG_QUALITY = 0.82
const WEBP_QUALITY = 0.82

// PNG product photos compress poorly, so they are re-encoded as JPEG.
// WebP stays WebP.
function getOutputType(inputType) {
  return inputType === 'image/webp' ? 'image/webp' : 'image/jpeg'
}

export function getExtensionForType(type) {
  if (type === 'image/png') {
    return 'png'
  }

  if (type === 'image/webp') {
    return 'webp'
  }

  return 'jpg'
}

export function getScaledSize(width, height, maxWidth = MAX_IMAGE_WIDTH) {
  if (width <= maxWidth) {
    return { width, height }
  }

  return {
    width: maxWidth,
    height: Math.round((height * maxWidth) / width),
  }
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, type, quality)
  })
}

function renameForType(fileName, type) {
  const baseName = fileName.replace(/\.[^.]+$/, '') || 'photo'
  return `${baseName}.${getExtensionForType(type)}`
}

/**
 * Returns a smaller File (max 1200px wide, re-encoded), or the original
 * file if compression is unsupported, fails, or would not make it smaller.
 */
export async function compressImage(file) {
  if (
    typeof createImageBitmap !== 'function' ||
    typeof document === 'undefined' ||
    !file?.type?.startsWith('image/')
  ) {
    return file
  }

  let bitmap

  try {
    // Applies the phone's EXIF orientation so photos are not sideways.
    bitmap = await createImageBitmap(file, {
      imageOrientation: 'from-image',
    })

    const { width, height } = getScaledSize(bitmap.width, bitmap.height)

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height

    const context = canvas.getContext('2d')

    if (!context) {
      return file
    }

    const outputType = getOutputType(file.type)

    if (outputType === 'image/jpeg') {
      // JPEG has no transparency: put transparent PNG areas on white.
      context.fillStyle = '#ffffff'
      context.fillRect(0, 0, width, height)
    }

    context.imageSmoothingQuality = 'high'
    context.drawImage(bitmap, 0, 0, width, height)

    const blob = await canvasToBlob(
      canvas,
      outputType,
      outputType === 'image/webp' ? WEBP_QUALITY : JPEG_QUALITY
    )

    // Some browsers fall back to PNG when they cannot encode WebP.
    if (!blob || blob.type !== outputType || blob.size >= file.size) {
      return file
    }

    return new File([blob], renameForType(file.name, outputType), {
      type: outputType,
      lastModified: file.lastModified,
    })
  } catch (error) {
    console.warn('Image compression skipped:', error)
    return file
  } finally {
    bitmap?.close?.()
  }
}
