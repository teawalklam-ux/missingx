// CSV 导出
import { localDate, DEFAULT_ITEM_TYPES, type ItemWithLocation } from '../types'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Capacitor } from '@capacitor/core'

function escape(s?: string | number): string {
  if (s === undefined || s === null) return ''
  const t = /^[=+@\-\t\r]/.test(String(s)) ? "'"+s : String(s)
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
}

export function toCsv(items: ItemWithLocation[]): string {
  const headers = ['物品名称', '类型', '数量', '单位', '房产', '房间', '购买时间', '有效期', '品牌', '备注']
  const rows = items.map(i => [
    escape(i.name), escape(DEFAULT_ITEM_TYPES.find(t=>t.value===i.type)?.label ?? i.type), escape(i.qty), escape(i.unit),
    escape(i.property_name), escape(i.room_name),
    escape(i.purchased_at ? localDate(i.purchased_at) : ''),
    escape(i.expires_at ? localDate(i.expires_at) : ''),
    escape(i.brand), escape(i.note),
  ].join(','))
  return '﻿' + headers.join(',') + '\n' + rows.join('\n')
}

export async function exportCsv(items: ItemWithLocation[]): Promise<string | null> {
  const csv = toCsv(items)
  const filename = `MissingX_${localDate()}.csv`
  if (Capacitor.isNativePlatform()) {
    await Filesystem.writeFile({ path: filename, data: csv, directory: Directory.Cache, encoding: 'utf8' as never })
    const { Share } = await import('@capacitor/share')
    const res = await Filesystem.getUri({ path: filename, directory: Directory.Cache })
    await Share.share({ title: '妈我东西呢物品清单', files: [res.uri] })
    return res.uri
  }
  // Web 调试：直接下载
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = filename; a.click()
  URL.revokeObjectURL(url)
  return filename
}
