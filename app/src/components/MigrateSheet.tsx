import {LocationPanel} from './Controls'
export default function MigrateSheet({onClose,onConfirm}:{onClose:()=>void;onConfirm:(pid:string,rid:string)=>void}){
  return <LocationPanel title="迁移到" action="确认迁移" property="" room="" close={onClose} confirm={onConfirm}/>
}
