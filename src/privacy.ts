export type Policy={local:boolean,preview:boolean,days:number}
export async function privacy(project=0,data?:Policy):Promise<Policy>{
  const res=await fetch('/api/privacy?project='+project,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})
  if(!res.ok)throw Error('Privacy settings unavailable.')
  return res.json()
}
export function exported(status='Requested'){
  void fetch('/api/activity/export?status='+status,{method:'POST',keepalive:true}).catch(()=>{})
}
function preview(body:string,provider:string){
  return new Promise<boolean>(resolve=>{
    const dialog=document.createElement('dialog')
    dialog.className='privacy-dialog'
    const title=document.createElement('h2'),text=document.createElement('pre')
    title.textContent='Send to '+provider+'?'
    text.textContent=JSON.stringify(JSON.parse(body),null,2)
    dialog.append(title,text)
    for(const label of ['Cancel','Send']){
      const button=document.createElement('button')
      button.className=label==='Send'?'primary':'chip'
      button.textContent=label
      button.onclick=()=>dialog.close(label)
      dialog.append(button)
    }
    dialog.onclose=()=>{dialog.remove();resolve(dialog.returnValue==='Send')}
    document.body.append(dialog)
    dialog.showModal()
  })
}
export async function aiFetch(url:string,init:RequestInit){
  const settings=await privacy()
  const headers=new Headers(init.headers)
  const provider=headers.get('X-CodePulse-Model')||'configured model'
  if(settings.preview){
    const res=await fetch('/api/learning-preview')
    if(!res.ok)throw Error('Could not preview saved learnings.')
    const {text,revision}=await res.json()
    const body=String(init.body)
    if(!await preview(text?JSON.stringify({request:JSON.parse(body),savedLearnings:text.split('\n')}):body,provider))throw Error('Cancelled. Nothing was sent.')
    if(revision)headers.set('X-Learning-Revision',revision)
    headers.set('X-CodePulse-Preview','approved')
  }
  return fetch(url,{...init,headers})
}
