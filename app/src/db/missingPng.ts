import { Capacitor, registerPlugin } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

export const MISSING_TITLE='找不到的物品清单'
type Entry={name:string;note:string}
const SavePng=registerPlugin<{
  save(options:{data:string;filename:string;gallery:boolean}):Promise<{saved:boolean}>
}>('SavePng')

export async function renderMissingPng(entries:Entry[]) {
  if(!entries.length) throw new Error('没有找不到的物品。')
  await document.fonts.ready
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d')
  if(!ctx) throw new Error('无法生成图片。')
  const width=840, pad=54, inner=width-pad*2
  const titleFont='bold 46px sans-serif', nameFont='bold 32px sans-serif', noteFont='26px sans-serif'
  function wrap(text:string,font:string) {
    ctx!.font=font
    const lines:string[]=[]
    for(const paragraph of text.split(/\r\n?|\n/)){
      let line=''
      for(const character of Array.from(paragraph)) {
        if(line && ctx!.measureText(line+character).width>inner) { lines.push(line);line=character }
        else line+=character
      }
      lines.push(line)
    }
    return lines
  }
  const rows=entries.map((e,i)=>({name:wrap((i+1)+'. '+e.name,nameFont),note:e.note?wrap('备注：'+e.note,noteFont):[]}))
  const height=134+rows.reduce((n,r)=>n+38*r.name.length+34*r.note.length+42,0)
  if(height>15000) throw new Error('清单太长，无法在本机生成一张完整图片。请先缩短长备注或处理部分物品。')
  canvas.width=width;canvas.height=height
  ctx.fillStyle='#fffdf9';ctx.fillRect(0,0,width,height)
  ctx.textBaseline='top'
  ctx.fillStyle='#263151';ctx.font=titleFont;ctx.fillText(MISSING_TITLE,pad,38)
  let y=116
  for(const row of rows){
    ctx.fillStyle='#d8dced';ctx.fillRect(pad,y,inner,1);y+=20
    ctx.font=nameFont;ctx.fillStyle='#222939'
    for(const line of row.name){ctx.fillText(line,pad,y);y+=38}
    ctx.font=noteFont;ctx.fillStyle='#424c63'
    for(const line of row.note){ctx.fillText(line,pad,y);y+=34}
    y+=22
  }
  const url=canvas.toDataURL('image/png')
  if(!url.startsWith('data:image/png;base64,')) throw new Error('图片生成失败。')
  return {url, data:url.slice(url.indexOf(',')+1), filename:MISSING_TITLE+'-'+Date.now()+'.png'}
}
export type MissingPng=Awaited<ReturnType<typeof renderMissingPng>>
export async function saveMissingPng(png:MissingPng, destination:'file'|'gallery'='file') {
  if(Capacitor.getPlatform()==='android' || Capacitor.getPlatform()==='ios') {
    const result = await SavePng.save({data:png.data,filename:png.filename,gallery:destination==='gallery'})
    return result.saved
  }
  const a=document.createElement('a');a.href=png.url;a.download=png.filename;a.click()
  return true
}
export async function shareMissingPng(png:MissingPng) {
  if(Capacitor.isNativePlatform()){
    const result=await Filesystem.writeFile({path:png.filename,data:png.data,directory:Directory.Cache})
    await Share.share({title:MISSING_TITLE,dialogTitle:'分享找不到的物品清单',files:[result.uri]})
  } else {
    const file=new File([await (await fetch(png.url)).blob()],png.filename,{type:'image/png'})
    if(!navigator.canShare?.({files:[file]})) throw new Error('此浏览器不支持分享图片，请先保存 PNG。')
    await navigator.share({files:[file]})
  }
}
