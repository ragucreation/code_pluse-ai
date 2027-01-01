import {privacy} from './privacy'
import type {Result} from './ScanCard'

export type Message={role:'user'|'model',text:string,provider?:string}
export type Answer={provider:string,model:string,label:string,answer:string,index?:number,context:boolean,at:string,question?:string}
export type Attachment={name:string,loading?:boolean,result?:Result,uid?:string,chatTitle?:string,chatDeleted?:boolean,pinned?:boolean,checked?:number[],answers?:Answer[]}
type Saved={uid:string,project:number,created:string,name:string,result:Result,chatTitle?:string,chatDeleted?:boolean,pinned?:boolean,checked?:number[],answers:Answer[],messages:Message[]}

let connection:Promise<IDBDatabase>|undefined
function open(){
  return connection??=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open('codepulse-conversations',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('scans',{keyPath:'uid'}).createIndex('project','project')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>resolve(request.result)
  })
}
export async function expireHistory(project:number,days:number){
  const db=await open()
  const cutoff=Date.now()-days*86400000
  await new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('scans','readwrite')
    const req=tx.objectStore('scans').index('project').openCursor(project)
    req.onsuccess=()=>{
      const c=req.result
      if(!c)return
      if(Date.parse(c.value.created)<cutoff)c.delete()
      c.continue()
    }
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
  })
}
export async function loadConversations(project:number){
  const {days}=await privacy(project)
  if(days)await expireHistory(project,days)
  const db=await open()
  return new Promise<Saved[]>((resolve,reject)=>{
    const request=db.transaction('scans').objectStore('scans').index('project').getAll(project)
    request.onsuccess=()=>resolve(request.result.sort((a,b)=>a.created.localeCompare(b.created)))
    request.onerror=()=>reject(request.error)
  })
}
export async function persist(project:number,archive:Attachment,messages:Message[]){
  if(!archive.uid||!archive.result)return
  const {days}=await privacy(project)
  if(days&&Date.parse(archive.result.completedAt??archive.uid)<Date.now()-days*86400000)return
  const record:Saved={uid:archive.uid,name:archive.name,project,result:archive.result,created:archive.result.completedAt??archive.uid,
    chatTitle:archive.chatTitle,chatDeleted:archive.chatDeleted,pinned:archive.pinned,checked:archive.checked,answers:archive.answers??[],messages}
  const db=await open()
  const write=(value:Saved)=>new Promise<void>((resolve,reject)=>{
    const tx=db.transaction('scans','readwrite')
    tx.oncomplete=()=>resolve()
    tx.onabort=()=>reject(tx.error)
    tx.objectStore('scans').put(value)
  })
  try{
    await write(record)
  }catch(e){
    if(e instanceof DOMException&&e.name==='QuotaExceededError'){
      const {sourceFiles,...smaller}=archive.result
      await write({...record,result:smaller})
    }else throw e
  }
}
