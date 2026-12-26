/** Photos of the journal: made smaller, then kept in the browser's own database. */
import { createStore, del, get, set } from 'idb-keyval'
import { useEffect, useState } from 'react'
import type { Photo } from '../state/store'
import { readExif, type PhotoFacts } from './exif'
import { newId } from './share'

const store = createStore('vanlife-photos', 'photos')
const LONGEST = 1600

/**
 * Draws the picture again, at most `longest` pixels long. The new file has no
 * hidden notes about place and time any more.
 *
 * An image element opens it: that turns portrait photos upright and needs no
 * full-size copy in memory, which would be 98 MB for a photo of 24 megapixels.
 */
export async function smaller(file: Blob, longest: number): Promise<{ blob: Blob; width: number; height: number }> {
  const url = URL.createObjectURL(file)
  const canvas = document.createElement('canvas')
  try {
    const picture = new Image()
    await new Promise((done, fail) => {
      picture.onload = done
      picture.onerror = () => fail(new Error('The photo could not be opened.'))
      picture.src = url
    })
    const scale = Math.min(1, longest / Math.max(picture.naturalWidth, picture.naturalHeight))
    canvas.width = Math.round(picture.naturalWidth * scale)
    canvas.height = Math.round(picture.naturalHeight * scale)
    const pen = canvas.getContext('2d')!
    pen.imageSmoothingQuality = 'high'
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
    if (!blob) throw new Error('The photo could not be drawn.')
    return { blob, width: canvas.width, height: canvas.height }
  } finally {
    URL.revokeObjectURL(url)
    canvas.width = canvas.height = 0 // iPhones keep the memory of a canvas for a while, and twenty photos add up
  }
}

export async function addPhoto(file: File): Promise<{ photo: Photo; facts: PhotoFacts }> {
  const facts = readExif(await file.slice(0, 256 * 1024).arrayBuffer())
  const { blob, width, height } = await smaller(file, LONGEST).catch(() => {
    throw new Error(`This browser cannot open ${file.name}. Save it as JPEG first.`)
  })
  const photo = { id: newId(), width, height }
  await putPhoto(photo.id, blob)
  return { photo, facts }
}

/** A photo in the database: its bytes, because a private window of Safari refuses to keep files. */
interface Kept {
  type: string
  bytes: ArrayBuffer
}

export async function putPhoto(id: string, blob: Blob) {
  const kept: Kept = { type: blob.type, bytes: await blob.arrayBuffer() }
  await set(id, kept, store).catch(() => {
    throw new Error('The browser did not keep the photo. The storage of this device may be full.')
  })
}
export async function getPhoto(id: string): Promise<Blob | undefined> {
  const kept = await get<Kept | Blob>(id, store)
  if (!kept || kept instanceof Blob) return kept // the first version of the app kept the file itself
  return new Blob([kept.bytes], { type: kept.type })
}
export const removePhoto = (id: string) => del(id, store)

export function usePhoto(id: string | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!id) return
    let made = ''
    let current = true
    void getPhoto(id).then((blob) => {
      if (!blob || !current) return
      made = URL.createObjectURL(blob)
      setUrl(made)
    })
    return () => {
      current = false
      if (made) URL.revokeObjectURL(made)
      setUrl(null)
    }
  }, [id])
  return url
}

export async function toDataUrl(blob: Blob): Promise<string> {
  return new Promise((done, fail) => {
    const r = new FileReader()
    r.onload = () => done(String(r.result))
    r.onerror = () => fail(r.error)
    r.readAsDataURL(blob)
  })
}
