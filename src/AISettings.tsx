import {useEffect,useState,useSyncExternalStore} from 'react'
import {Save,PlugZap,Database,Loader2,CheckCircle2} from 'lucide-react'
type Profile={model:string,port:number|null,source:string}
type Config={active:string,profiles:Record<string,Profile>,database:{size:number,projects:number,scans:number,retention:number}}
let current={provider:'AI',model:'',configured:false}
const listeners=new Set<()=>void>()
function subscribe(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)}}
async function reload(){
  const r=await fetch('/api/status')
  if(r.ok){current=await r.json();listeners.forEach(fn=>fn())}
}
void reload().catch(()=>{})
export const useAI=()=>useSyncExternalStore(subscribe,()=>current)

export function AISettings({section}:{section:string}){
  const [config,set]=useState<Config>()
  const [provider,select]=useState('')
  const [model,edit]=useState('')
  const [port,changePort]=useState<number|null>(null)
  const [apiKey,enter]=useState('')
  const [clearKey,clear]=useState(false)
  const [models,list]=useState<string[]>([])
  const [notice,notify]=useState('')
  const [busy,wait]=useState(false)
  const [keep,retain]=useState(100)
  const [storageMessage,report]=useState('')
  function choose(name:string,data:Config){
    const profile=data.profiles[name]
    select(name);edit(profile.model);changePort(profile.port);enter('');clear(false);list([]);notify('')
  }
  useEffect(()=>{fetch('/api/settings').then(r=>{if(!r.ok)throw Error();return r.json()}).then(data=>{
    set(data);choose(data.active,data);retain(data.database.retention)
  }).catch(()=>notify('Settings unavailable. Refresh after starting the server.'))},[])
  async function submit(action:'save'|'models'|'storage'){
    const storage=action==='storage'
    const feedback=storage?report:notify
    if(storage&&config&&keep<config.database.retention&&!window.confirm('This will limit visible history and remove older summaries on the next scan in each project. Continue?'))return
    wait(true);feedback('')
    try{
      const res=await fetch('/api/settings'+(action==='save'?'':'/'+action),{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify(storage?{retention:keep}:{provider,model:model.trim(),port,apiKey:apiKey||null,clearKey})})
      const data=await res.json()
      if(!res.ok)throw Error(typeof data.detail==='string'?data.detail:'Check your model name, port or retention limit.')
      if(action==='models'){
        list(data.models);feedback(data.models.length?data.models.length+' models found. Choose a model below.':'Server responded with no models.')
      }else{
        set(data)
        if(!storage){choose(data.active,data);await reload()}
        feedback(storage?'Storage settings saved.':'AI settings saved.')
      }
    }catch(e){feedback(e instanceof Error?e.message:'Connection failed.')}
    finally{wait(false)}
  }
  if(!config)return <p>{notice||'Loading settings…'}</p>
  const profile=config.profiles[provider]
  const db=config.database
  return <>
    {section==='ai'&&<fieldset disabled={busy} className="config-panel">
      <p>Active · {config.active} / {config.profiles[config.active].model}</p>
      <label>Provider<select value={provider} onChange={e=>choose(e.target.value,config)}>
        {Object.keys(config.profiles).map(n=><option key={n} value={n}>{n==='Local'?'Local · OpenAI compatible':n}</option>)}
      </select></label>
      {port!==null&&<label>Local port · 127.0.0.1<input type="number" min="1024" max="65535" value={port||''} onChange={e=>{changePort(Number(e.target.value));list([])}}/></label>}
      <label>API key {port!==null?'(optional)':''}<input type="password" autoComplete="new-password" value={apiKey} disabled={clearKey} onChange={e=>enter(e.target.value)} placeholder={profile.source==='None'?'Enter a key if required':'Configured via '+profile.source+' · leave blank to keep'}/></label>
      {profile.source==='Windows'&&<label><input type="checkbox" checked={clearKey} onChange={e=>{clear(e.target.checked);enter('')}}/> Remove saved key on save</label>}
      <p>New keys are encrypted for this Windows account. Removing a saved key restores any server environment key.</p>
      <button className="chip icon-trigger" onClick={()=>submit('models')}>{busy?<Loader2 size={15} className="animate-spin"/>:<PlugZap size={15} className="ico-pop"/>}Connect &amp; list models</button>
      {!!models.length&&<select aria-label="Available models" value={models.includes(model)?model:''} onChange={e=>edit(e.target.value)}><option value="">Select a model</option>{models.map(m=><option key={m}>{m}</option>)}</select>}
      <label>Model ID<input value={model} onChange={e=>edit(e.target.value)} placeholder="Enter an installed or available model"/></label>
      <p>Switching providers changes where chat history and future AI requests are sent. Start a new chat to keep earlier messages separate.</p>
      <button disabled={!model.trim()} className="primary icon-trigger" onClick={()=>submit('save')}>{busy?<Loader2 size={15} className="animate-spin"/>:<Save size={15} className="ico-pop"/>}Save AI settings</button>
      <p role="status" className="flex items-center gap-1.5">{busy?<><Loader2 size={14} className="animate-spin"/>Working…</>:notice&&<><CheckCircle2 size={14} className="text-emerald-700"/>{notice}</>}</p>
    </fieldset>}
    {section==='database'&&<fieldset className="config-panel" disabled={busy}>
      <h2 className="flex items-center gap-2"><Database size={18}/>SQLite</h2>
      <p>{db.projects} named projects · {db.scans} stored scans · {(db.size/1024).toFixed(1)} KiB</p>
      <label>Saved scans per project (1–1000)<input type="number" min={1} max={1000} value={keep||''} onChange={e=>retain(Number(e.target.value))}/></label>
      <p>Older summaries are pruned on the next scan. ZIPs, source previews and chats are not stored in scan history.</p>
      <button className="chip icon-trigger" disabled={!Number.isInteger(keep)||keep<1||keep>1000} onClick={()=>submit('storage')}><Save size={15} className="ico-pop"/>Save storage settings</button>
      <p role="status">{storageMessage}</p>
    </fieldset>}
  </>
}
