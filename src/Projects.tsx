import {createContext,useContext,useState,useEffect,useRef,type ReactNode} from 'react'
import {Folder,FolderOpen,FolderPlus,X} from 'lucide-react'
type Project={id:number,name:string}
const home={id:0,name:'Personal'}
const Context=createContext({project:home,list:[] as Project[],choose:(_p:Project)=>{},add:()=>{}})
export const useProject=()=>useContext(Context).project
export const useProjectActions=()=>useContext(Context)
export function Projects({children}:{children:ReactNode}){
  const [list,setList]=useState<Project[]>([])
  const [active,setActive]=useState(0)
  const [visited,visit]=useState([0])
  const [name,setName]=useState('')
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const dialog=useRef<HTMLDialogElement>(null)
  function choose(p:Project){
    setActive(p.id)
    visit(old=>old.includes(p.id)?old:[...old,p.id])
    sessionStorage.setItem('current-project',String(p.id))
    history.replaceState(null,'',location.pathname)
  }
  useEffect(()=>{
    fetch('/api/projects').then(r=>r.json()).then((data:Project[])=>{
      setList(data)
      const saved=data.find(p=>p.id===Number(sessionStorage.getItem('current-project')))
      if(saved){setActive(saved.id);visit(old=>[...new Set([...old,saved.id])])}
    }).catch(()=>fail('Could not load projects. Refresh to retry.'))
  },[])
  async function create(){
    if(!name.trim()||busy)return
    wait(true);fail('')
    try{
      const res=await fetch('/api/projects',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:name.trim()})})
      const p=await res.json()
      if(!res.ok){fail(typeof p.detail==='string'?p.detail:'Check your project name.');return}
      setList(prev=>[p,...prev]);choose(p);dialog.current?.close()
    }catch{fail('Unable to create project. Check the local server.')}
    finally{wait(false)}
  }
  return <>{[home,...list].filter(p=>visited.includes(p.id)).map(p=>
    <Context.Provider key={p.id} value={{project:p,list,choose,add:()=>{setName('');fail('');dialog.current?.showModal()}}}>
      <div hidden={p.id!==active} className="project-shell">{children}</div>
    </Context.Provider>)}
    <dialog className="project-modal" ref={dialog} aria-labelledby="new-project">
      <form onSubmit={e=>{e.preventDefault();create()}}>
        <div className="flex justify-between items-center mb-5"><FolderPlus color="var(--accent)"/><button type="button" aria-label="Close" onClick={()=>dialog.current?.close()}><X size={19}/></button></div>
        <h2 id="new-project" className="text-2xl font-semibold">Add project</h2>
        <p className="text-sm text-stone-600 mt-2 mb-5">Start a separate space for chats, ZIP reviews and scan history.</p>
        <label>Project name<input autoFocus maxLength={64} value={name} onChange={e=>setName(e.target.value)} className="w-full p-3 border border-black/15 rounded-xl mt-2 mb-4" placeholder="My app"/></label>
        {error&&<p role="alert" className="text-red-800 mb-3">{error}</p>}
        <button className="primary w-full justify-center" disabled={!name.trim()||busy}>{busy?'Creating…':'Create project'}</button>
      </form>
    </dialog>
  </>
}

export function ProjectList({close}:{close:()=>void}){
  const {project,list,choose,add}=useContext(Context)
  return <><button className="nav-item flex items-center gap-2 w-full rounded-lg px-3 py-2 mt-1" title="Add project" aria-label="Add project" onClick={add}><FolderPlus size={18} className="ico-pop"/>Add project</button>
    <p className="mt-3 mb-1 px-3 text-[11px] font-semibold tracking-[0.14em] uppercase">PROJECTS</p>
    <div className="max-h-[22vh] overflow-auto shrink-0">{[home,...list].map(p=>
      <button key={p.id} title={p.name} aria-label={p.name} aria-pressed={p.id===project.id} onClick={()=>{choose(p);close()}} className="nav-item flex gap-2 items-center w-full rounded-lg px-3 py-1.5">
        {p.id===project.id?<FolderOpen size={16} className="shrink-0 ico-pop"/>:<Folder size={16} className="shrink-0 ico-pop"/>}<span className="truncate">{p.name}</span></button>)}</div></>
}
