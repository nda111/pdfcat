// A picture blurred (69_shelf_feedback.md, 8; 71, 6 and 9): a small Gaussian blur, so what it is shows a little and nothing on it can be
// read. Kept in the clear beside what's locked (a bookshelf file's first page, a signature), to tell it by without opening it.

/** As a data address: the picture made `width` px wide, blurred by `radius` px; `on`: a colour under it first (a signature on nothing) */
export async function blurredOf(picture: string, { width = 120, radius = 2.5, on, type = 'image/jpeg' }: { width?: number; radius?: number; on?: string; type?: 'image/jpeg' | 'image/png' } = {}): Promise<string | undefined> {
  try {
    const img = new Image(); img.src = picture; await img.decode()
    const height = Math.max(1, Math.round((width * img.naturalHeight) / img.naturalWidth))
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
    const g = canvas.getContext('2d')!
    g.fillStyle = on ?? '#ffffff'; g.fillRect(0, 0, width, height)
    // (drawn a little bigger than the canvas: its edges blurred with what's next to them, not with the empty outside)
    g.filter = `blur(${radius}px)`
    g.drawImage(img, -radius * 2, -radius * 2, width + radius * 4, height + radius * 4)
    return canvas.toDataURL(type, 0.8)
  } catch { return undefined }
}
