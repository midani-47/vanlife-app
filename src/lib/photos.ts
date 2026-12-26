/** Photos of the journal: made smaller, then kept in the browser's own database. */
import { createStore, del, get, set } from 'idb-keyval'
import { useEffect, useState } from 'react'
import type { Photo } from '../state/store'
import { readExif, type PhotoFacts } from './exif'
import { newId } from './share'

const store = createStore('vanlife-photos', 'photos')
const LONGEST = 1600

/** Draws the picture again, at most `longest` pixels long. The new file has no hidden notes about place and time any more. */
export async function smaller(file: Blob, longest: number): Promise<{ blob: Blob; width: number; height: number }> {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, longest / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(picture.width * scale)
  canvas.height = Math.round(picture.height * scale)
  canvas.getContext('2d')!.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.82))
  if (!blob) throw new Error('The photo could not be drawn.')
  return { blob, width: canvas.width, height: canvas.height }
}

export async function addPhoto(file: File): Promise<{ photo: Photo; facts: PhotoFacts }> {
  const facts = readExif(await file.slice(0, 256 * 1024).arrayBuffer())
  const { blob, width, height } = await smaller(file, LONGEST).catch(() => {
    throw new Error(`This browser cannot open ${file.name}. Save it as JPEG first.`)
  })
  const photo = { id: newId(), width, height }
  await set(photo.id, blob, store)
  return { photo, facts }
}

export const getPhoto = (id: string) => get<Blob>(id, store)
export const putPhoto = (id: string, blob: Blob) => set(id, blob, store)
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
