import {createContext,useContext,useSyncExternalStore} from 'react'
import {Bookmark,ListPlus,ListChecks} from 'lucide-react'

export const ScanIdentity=createContext('')
export type Mark={uid:string,kind:'task'|'file'|'report'|'answer'|'chat',id:string,done:boolean,assignee?:string}
const key='codepulse.saved.v1'
function read(){try{return localStorage.getItem(key)||'[]'}catch{return '[]'}}
function subscribe(refresh:()=>void){
  window.addEventListener('storage',refresh)
  window.addEventListener('marks',refresh)
  return ()=>{window.removeEventListener('storage',refresh);window.removeEventListener('marks',refresh)}
}
export function useMarks():Mark[]{
  const value=useSyncExternalStore(subscribe,read)
  try{return JSON.parse(value)}catch{return []}
}
export function changeMark(m:Mark,remove=false){
  try{
    const saved:Mark[]=JSON.parse(read())
    const next=saved.filter(x=>x.uid!==m.uid||x.kind!==m.kind||x.id!==m.id)
    if(!remove)next.unshift(m)
    localStorage.setItem(key,JSON.stringify(next))
    window.dispatchEvent(new Event('marks'))
  }catch{window.alert('Browser storage unavailable. Changes were not saved.')}
}
export function SaveItem({kind,id='',scan}:{kind:Mark['kind'],id?:string,scan?:string}){
  const inherited=useContext(ScanIdentity)
  const uid=scan||inherited
  const existing=useMarks().find(x=>x.uid===uid&&x.kind===kind&&x.id===id)
  if(!uid)return null
  const task=kind==='task'
  const label=task?(existing?'Remove from My Tasks':'Add to My Tasks'):(existing?'Remove bookmark':'Bookmark '+(kind==='chat'?'answer':kind))
  const Icon=task?(existing?ListChecks:ListPlus):Bookmark
  return <button type="button" title={label} aria-label={label} aria-pressed={!!existing} className="chip icon-trigger text-xs" onClick={()=>changeMark({uid,kind,id,done:false},!!existing)}>
    <Icon size={15} fill={!task&&existing?'currentColor':'none'}/>{!task&&(existing?'Saved':'Bookmark')}
  </button>
}
