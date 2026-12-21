// 照片：拍照/相册 -> 压缩 -> 存到本地 Filesystem -> 入队等待上传
import { getSupabase } from './sync'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'

export type PhotoSource = 'camera' | 'photos'

export interface CapturedPhoto {
  localPath: string
  mimeType: 'image/jpeg'
}

const MAX_EDGE = 1280
const QUALITY = 0.8

export async function capturePhoto(source: PhotoSource): Promise<CapturedPhoto | null> {
  if (!Capacitor.isNativePlatform()) {
    // Web 调试：直接走 <input type=file>
    return pickViaInput()
  }
  const { Camera, CameraSource, CameraResultType } = await import('@capacitor/camera')
  const img = await Camera.getPhoto({
    resultType: CameraResultType.DataUrl,
    source: source === 'camera' ? CameraSource.Camera : CameraSource.Photos,
    quality: 90,
    width: MAX_EDGE,
    correctOrientation: true,
    allowEditing: false,
  }).catch(e => {
    if (!/cancel/i.test(String(e))) alert('无法获取照片，请检查相机或相册权限')
    return null
  })
  if (!img) return null
  const dataUrl = img.dataUrl ?? (img.base64String ? `data:image/jpeg;base64,${img.base64String}` : '')
  if (!dataUrl) return null
  const compressed = await compressDataUrl(dataUrl)
  return persistDataUrl(compressed)
}

async function pickViaInput(): Promise<CapturedPhoto | null> {
  return new Promise(resolve => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = async () => {
      const f = input.files?.[0]
      if (!f) return resolve(null)
      const dataUrl = await fileToDataUrl(f)
      const compressed = await compressDataUrl(dataUrl)
      resolve(persistDataUrl(compressed))
    }
    input.oncancel = () => resolve(null)
    input.click()
  })
}

function fileToDataUrl(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = reject
    r.readAsDataURL(f)
  })
}

export async function compressDataUrl(dataUrl: string): Promise<string> {
  return new Promise(resolve => {
    const img = new Image()
    img.onload = () => {
      const scale = Math.min(1, MAX_EDGE / Math.max(img.width, img.height))
      const w = Math.round(img.width * scale)
      const h = Math.round(img.height * scale)
      const c = document.createElement('canvas')
      c.width = w; c.height = h
      const ctx = c.getContext('2d')!
      ctx.drawImage(img, 0, 0, w, h)
      resolve(c.toDataURL('image/jpeg', QUALITY))
    }
    img.onerror = () => resolve(dataUrl)
    img.src = dataUrl
  })
}

async function persistDataUrl(dataUrl: string): Promise<CapturedPhoto> {
  const base64 = dataUrl.split(',')[1]
  const filename = `photo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.jpg`
  const dir = 'items'
  if (Capacitor.isNativePlatform()) {
    try { await Filesystem.mkdir({ path: dir, directory: Directory.Data, recursive: true }) } catch { /* exists */ }
    await Filesystem.writeFile({ path: `${dir}/${filename}`, data: base64, directory: Directory.Data })
    return { localPath: `${dir}/${filename}`, mimeType: 'image/jpeg' }
  }
  // Web 调试：直接放内存（dataUrl），后续可用 IndexedDB
  return { localPath: dataUrl, mimeType: 'image/jpeg' }
}

// 异步获取原生 file URL（更可靠）
export async function resolvePhotoSrc(localPath?: string, remotePath?: string, _cloudUrl?: string): Promise<string> {
  if (localPath?.startsWith('data:')) return localPath
  if (localPath && Capacitor.isNativePlatform()) {
    try {
      await Filesystem.stat({ path: localPath, directory: Directory.Data })
      const res = await Filesystem.getUri({ path: localPath, directory: Directory.Data })
      return Capacitor.convertFileSrc(res.uri)
    } catch {
      // 其他设备同步来的记录没有本机文件，继续读取云端照片。
    }
  }
  if (remotePath) {
    const sb = getSupabase()
    if (sb) {
      const { data, error } = await sb.storage.from('hk-photos').createSignedUrl(remotePath, 3600)
      if (!error && data.signedUrl) return data.signedUrl
    }
  }
  return ''
}
