import QuickAddSheet from './QuickAddSheet'

export default function ItemDetailSheet({itemId,onClose,onChanged,inline=false}:{
  itemId:string; onClose:()=>void; onChanged:()=>Promise<void>; inline?:boolean
}) {
  return <QuickAddSheet itemId={itemId} inline={inline} onClose={onClose} onSaved={onChanged}/>
}
