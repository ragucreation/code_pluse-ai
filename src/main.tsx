import {GlobalAI} from './GlobalAI'
import {useMarks,changeMark} from './Marks'
import {X,Pin,PinOff,Pencil,Ellipsis,Trash2} from 'lucide-react'
import {Library} from './Library'
import {ScanIdentity} from './Marks'
import {ListChecks,Bookmark} from 'lucide-react'
import {aiFetch,exported} from './privacy'
import {Reports} from './Reports'
import {ScanHistory} from './ScanHistory'
import {useProject,useProjectActions,Projects} from './Projects'
import {loadConversations,persist,type Attachment,type Message as Msg} from './conversations'
import {ScanCard,type ChatProps} from './ScanCard'
import {buildScanContext} from './chatContext'
import {useEffect,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {Plus, Menu, FileChartColumn, LayoutGrid, History, PanelLeftClose, PanelLeftOpen, Settings as Gear} from 'lucide-react'
import './style.css'
import './main-sidebar.css'
import {Review} from './Review'
import Dashboard from './Dashboard'
import {useAI} from './AISettings'
import {Settings,usePrefs,updatePrefs} from './Settings'
import {cleanName} from './lib/utils'
import {SplashScreen} from './SplashScreen'

const SESSION_KEY='codepulse.sessionActive'

function App(){
  const freshVisit=useRef<boolean>((()=>{
    try{return !sessionStorage.getItem(SESSION_KEY)}catch{return true}
  })())
  const [splashDone,setSplashDone]=useState(false)
  const prefs=usePrefs()
  const initialHash=freshVisit.current?'':location.hash
  const [library,setLibrary]=useState(['#tasks','#bookmarks'].includes(initialHash)?initialHash.slice(1):'')
  const [reports,setReports]=useState(initialHash==='#reports')
  const [historyPage,setHistoryPage]=useState(initialHash==='#history')
  const [settings,setSettings]=useState(initialHash.split('/')[0]==='#settings')
  const [section,setSection]=useState(initialHash.split('/')[1]||'')
  useEffect(()=>{
    if(freshVisit.current&&location.hash){
      history.replaceState(null,'',location.pathname)
    }
    try{sessionStorage.setItem(SESSION_KEY,'1')}catch{}
  },[])
  useEffect(()=>{
    function sync(){
      const [page,part]=location.hash.split('/')
      setLibrary(['#tasks','#bookmarks'].includes(page)?page.slice(1):'')
      setReports(page==='#reports')
      setHistoryPage(page==='#history')
      setSettings(page==='#settings')
      setOverview(page==='#overview')
      setSection(part||'')
    }
    window.addEventListener('hashchange',sync)
    return ()=>window.removeEventListener('hashchange',sync)
  },[])
  const toggleLabel=prefs.compact?'Expand sidebar':'Collapse sidebar'
  const project=useProject()
  const {choose:chooseProject}=useProjectActions()
  const [overview,setOverview]=useState(initialHash==='#overview')
  function navigate(page:string){
    setLibrary(['tasks','bookmarks'].includes(page)?page:'')
    setSection('')
    setReports(page==='reports')
    setHistoryPage(page==='history')
    setSettings(page==='settings')
    setOverview(page==='overview');toggle(false)
    history.replaceState(null,'',page==='overview'||page==='settings'||['reports','history','tasks','bookmarks'].includes(page)?'#'+page:location.pathname)
  }
  const [loaded,finishLoad]=useState(false)
  const [storageError,storageFail]=useState(false)
  const [archives,save]=useState<Record<number,Attachment>>({})
  const [id,select]=useState(0)
  const [notice,notify]=useState('')
  useEffect(()=>{if(notice){const t=setTimeout(()=>notify(''),6000);return ()=>clearTimeout(t)}},[notice])
  const archive=archives[id]
  function newChat(){
    switchTo(threads.at(-1)?.length||archives[threads.length-1]?threads.length:threads.length-1)
  }
  const [threads,setThreads]=useState<Msg[][]>([[]])

  const [draft,edit]=useState('')
  const {provider,model,configured:ready}=useAI()
  const [error,fail]=useState('')
  const [busy,wait]=useState(false)
  const [open,toggle]=useState(false)
  const messages=threads[id]
  useEffect(()=>{
    let active=true
    const openNew=freshVisit.current
    freshVisit.current=false
    loadConversations(project.id).then(rows=>{
      if(!active||!rows.length)return
      save(Object.fromEntries(rows.map((r,i)=>[i,{uid:r.uid,name:r.name,chatTitle:r.chatTitle,chatDeleted:r.chatDeleted,pinned:r.pinned,checked:r.checked,answers:r.answers,result:r.result}])))
      let savedUid=''
      try{savedUid=localStorage.getItem('codepulse.activeChat.'+project.id)||''}catch{}
      if(openNew||!savedUid||savedUid==='__new__'){
        setThreads([...rows.map(r=>r.messages),[]])
        select(rows.length)
        try{localStorage.setItem('codepulse.activeChat.'+project.id,'__new__')}catch{}
      }else{
        const match=rows.findIndex(r=>r.uid===savedUid)
        if(match>=0){
          setThreads(rows.map(r=>r.messages))
          select(match)
        }else{
          setThreads([...rows.map(r=>r.messages),[]])
          select(rows.length)
        }
      }
    }).catch(()=>storageFail(true)).finally(()=>{if(active)finishLoad(true)})
    return ()=>{active=false}
  },[project.id])
  useEffect(()=>{
    if(!loaded)return
    const uid=archives[id]?.uid
    try{
      localStorage.setItem('codepulse.activeChat.'+project.id,uid||(id===threads.length-1&&!archives[id]?'__new__':''))
    }catch{}
  },[id,archives,loaded,project.id,threads.length])
  const writes=useRef(new Map<string,Promise<void>>())
  const saved=useRef(new Map<string,[Attachment,Msg[]]>())
  useEffect(()=>{
    if(!loaded)return
    threads.forEach((list,i)=>{
      const a=archives[i]
      if(!a?.uid||!a.result)return
      const prev=saved.current.get(a.uid)
      if(prev?.[0]===a&&prev?.[1]===list)return
      if(list.at(-1)?.role==='user'&&busy)return
      saved.current.set(a.uid,[a,list])
      queueWrite(a,list).catch(()=>storageFail(true))
    })
  },[archives,threads,busy,loaded,project.id])

  function queueWrite(a:Attachment,list:Msg[]){
    const uid=a.uid!
    const next=(writes.current.get(uid)??Promise.resolve()).catch(()=>{}).then(()=>persist(project.id,a,list))
    writes.current.set(uid,next)
    return next
  }
  const [revision,refreshLists]=useState(0)
  const marks=useMarks()
  const renameDialog=useRef<HTMLDialogElement>(null)
  const [newTitle,setNewTitle]=useState('')
  const actions=useRef<HTMLDialogElement>(null)
  const confirmDelete=useRef<HTMLDialogElement>(null)
  const [target,setTarget]=useState(0)
  const [deleting,setDeleting]=useState(false)
  const [deleteError,setDeleteError]=useState('')
  const chosen=archives[target]
  function showActions(i:number,button:HTMLElement){
    setTarget(i)
    const box=button.getBoundingClientRect(),d=actions.current!
    d.style.left=Math.max(8,Math.min(innerWidth-188,box.right-180))+'px'
    d.style.top=(box.bottom+168>innerHeight?Math.max(8,box.top-158):box.bottom+3)+'px'
    d.showModal()
  }
  async function removeChat(){
    if(!chosen?.uid||busy||deleting)return
    setDeleting(true)
    const cleared={...chosen,pinned:false,chatTitle:undefined,chatDeleted:true,answers:[]}
    const empty:Msg[]=[]
    try{
      await queueWrite(cleared,empty)
      saved.current.set(chosen.uid,[cleared,empty])
      save(old=>({...old,[target]:{...old[target],pinned:false,chatTitle:undefined,chatDeleted:true,answers:[]}}))
      const next=threads.map((t,i)=>i===target?empty:t)
      if(id===target){
        if(archives[next.length-1]||next.at(-1)?.length)next.push([])
        select(next.length-1);edit('');fail('')
      }
      setThreads(next)
      for(const m of marks)if(m.uid===chosen.uid&&(m.kind==='chat'||m.kind==='answer'))changeMark(m,true)
      refreshLists(n=>n+1)
      confirmDelete.current?.close()
    }catch{setDeleteError('Could not delete this chat. Please retry.')}
    finally{setDeleting(false)}
  }
  function switchTo(i:number){
    if(busy||archive?.loading)return
    navigate('chat')
    if(i===threads.length)setThreads([...threads,[]])
    select(i);edit('');fail('');toggle(false)
  }
  const [resumeKey,requestResume]=useState(0)
  function openScan(target:{id:number,name:string},uid:string){
    if(target.id===project.id){
      const match=Object.entries(archives).find(([,a])=>a.uid===uid)
      if(match){
        navigate('chat')
        requestResume(n=>n+1);select(Number(match[0]));edit('');fail('');toggle(false)
      }
      return
    }
    sessionStorage.setItem('codepulse.open-scan',JSON.stringify({projectId:target.id,uid}))
    chooseProject(target)
    window.dispatchEvent(new CustomEvent('codepulse:open-scan',{detail:{projectId:target.id,uid}}))
  }
  useEffect(()=>{
    if(!loaded)return
    function consume(uid?:string){
      let targetUid=uid
      if(!targetUid){
        try{
          const raw=sessionStorage.getItem('codepulse.open-scan')
          if(raw){
            const parsed=JSON.parse(raw)
            if(parsed.projectId===project.id){targetUid=parsed.uid;sessionStorage.removeItem('codepulse.open-scan')}
          }
        }catch{}
      }
      if(!targetUid)return
      const match=Object.entries(archives).find(([,a])=>a.uid===targetUid)
      if(match){
        navigate('chat')
        requestResume(n=>n+1);select(Number(match[0]));edit('');fail('');toggle(false)
      }
    }
    consume()
    const handler=(e:Event)=>{
      const detail=(e as CustomEvent<{projectId:number,uid:string}>).detail
      if(detail?.projectId===project.id){
        sessionStorage.removeItem('codepulse.open-scan')
        consume(detail.uid)
      }
    }
    window.addEventListener('codepulse:open-scan',handler)
    return ()=>window.removeEventListener('codepulse:open-scan',handler)
  },[loaded,project.id,archives])
  async function send(override?:string,activeFile=''){
    const text=(override??draft).trim()
    if(!text||busy||!ready)return
    const next:Msg[]=[...messages,{role:'user',text}]
    const update=(list:Msg[])=>setThreads(threads.map((t,i)=>i===id?list:t))
    update(next);if(override===undefined)edit('');wait(true);fail('')
    const context=archive?.result?buildScanContext(archive.name,archive.result,text,activeFile):''
    try{
      const body=context?{messages:next.slice(-21),context}:next.slice(-21)
      const res=await aiFetch('/api/chat',{method:'POST',headers:{'Content-Type':'application/json','X-CodePulse-Model':provider+'/'+model},body:JSON.stringify(body)})
      const result=await res.json()
      if(!res.ok)throw Error(typeof result.detail==='string'?result.detail:'Shorten the conversation and retry.')
      if(archive?.chatDeleted)save(old=>({...old,[id]:{...old[id],chatDeleted:false}}))
      update([...next,{role:'model',text:result.text,provider}])
    }catch(e){
      update(messages);if(override===undefined)edit(draft);fail(e instanceof Error?e.message:'Connection failed')
    }finally{wait(false)}
  }
  const chat:ChatProps={messages,draft,edit,send,busy,ready,error,provider,enterToSend:prefs.enter}
  return <>
    {notice&&<div role="status" className="fixed top-4 right-4 z-50 flex gap-3 items-center rounded-xl bg-stone-900 text-white px-4 py-3 shadow-xl text-sm max-w-[90vw]"><span className="break-all">{notice}</span><button aria-label="Dismiss notification" onClick={()=>notify('')}><X size={16}/></button></div>}
    {!splashDone&&<SplashScreen ready={loaded} label={initialHash||archives[id]?.uid?'Opening workspace…':'Opening new chat…'} onDone={()=>setSplashDone(true)}/>}
    {loaded&&<div className="flex h-dvh bg-[#fafbf9] text-[#192e2b]">
    <aside data-compact={prefs.compact} className={(open?'flex fixed inset-y-0 left-0 z-10 shadow-xl':'hidden')+' cp-side md:static md:flex w-64 overflow-y-auto flex-col'}>
      <div className="cp-brand"><img src="/codepulse.svg" width="44" height="28" alt=""/><span><strong>Code</strong>Pulse</span>
        <button title={toggleLabel} aria-label={toggleLabel} aria-expanded={!prefs.compact} className="sidebar-toggle hidden md:block" onClick={()=>updatePrefs({compact:!prefs.compact})}>{prefs.compact?<PanelLeftOpen size={19}/>:<PanelLeftClose size={18}/>}</button></div>
      <button disabled={busy||archive?.loading} className="cp-cta" title="New chat" aria-label="New chat" onClick={newChat}><Plus size={17}/><span>New chat</span></button>
      <p className="cp-sec-label"><span>Workspace</span></p>
      <button title="Reports" aria-label="Reports" aria-pressed={reports} style={{animationDelay:'30ms'}} onClick={()=>navigate('reports')} className="cp-nav"><FileChartColumn size={17}/><span>Reports</span></button>
      <button title="Overview" aria-label="Overview" aria-pressed={overview} style={{animationDelay:'60ms'}} onClick={()=>navigate('overview')} className="cp-nav"><LayoutGrid size={17}/><span>Overview</span></button>
      <button title="Scan history" aria-label="Scan history" aria-pressed={historyPage} style={{animationDelay:'90ms'}} onClick={()=>navigate('history')} className="cp-nav"><History size={17}/><span>Scan history</span></button>
      <p className="cp-sec-label"><span>Library</span></p>
      {([['tasks','My Tasks',ListChecks,120],['bookmarks','Bookmarks',Bookmark,150]] as const).map(([page,label,Icon,delay])=><button key={page} title={label} aria-label={label} aria-pressed={library===page} style={{animationDelay:delay+'ms'}} className="cp-nav" onClick={()=>navigate(page)}><Icon size={17}/><span>{label}</span></button>)}
      <p className="cp-sec-label"><span>Chats</span></p>
      <dialog ref={actions} aria-label="Chat options" className="fixed m-0 rounded-xl bg-white p-1.5 shadow-xl border border-stone-200 w-[180px] backdrop:bg-transparent" onClick={e=>{if(e.target===actions.current)actions.current.close()}}>
        <button className="flex items-center gap-3 w-full rounded-lg p-2 hover:bg-stone-100" onClick={()=>{actions.current?.close();save(old=>({...old,[target]:{...old[target],pinned:!old[target].pinned}}))}}>{chosen?.pinned?<PinOff size={16}/>:<Pin size={16}/>}{chosen?.pinned?'Unpin chat':'Pin chat'}</button>
        <button className="flex items-center gap-3 w-full rounded-lg p-2 hover:bg-stone-100" onClick={()=>{
          actions.current?.close()
          setNewTitle(chosen.chatTitle||cleanName(chosen.name))
          renameDialog.current?.showModal()
          requestAnimationFrame(()=>renameDialog.current?.querySelector('input')?.select())
        }}><Pencil size={16}/>Rename</button>
        <button className="flex items-center gap-3 w-full rounded-lg p-2 text-red-700 hover:bg-red-50" disabled={busy} onClick={()=>{actions.current?.close();setDeleteError('');confirmDelete.current?.showModal()}}><Trash2 size={16}/>Delete chat</button>
      </dialog>
      <dialog ref={renameDialog} aria-label="Rename chat" className="m-auto w-[390px] max-w-[92vw] rounded-2xl bg-white p-6 shadow-xl backdrop:bg-black/35">
        <form onSubmit={e=>{
          e.preventDefault()
          const chatTitle=newTitle.trim()
          if(!chatTitle||!chosen?.uid)return
          save(old=>({...old,[target]:{...old[target],chatTitle}}))
          renameDialog.current?.close()
        }}>
          <h2 className="text-xl font-semibold">Rename chat</h2>
          <input aria-label="Chat name" value={newTitle} onChange={e=>setNewTitle(e.target.value)} required maxLength={120} className="mt-4 w-full rounded-xl border border-stone-300 p-3 focus:outline-stone-700"/>
          <div className="flex justify-end gap-3 mt-6">
            <button type="button" className="chip" onClick={()=>renameDialog.current?.close()}>Cancel</button>
            <button className="rounded-xl bg-stone-900 px-4 py-2 text-white disabled:opacity-40" disabled={!newTitle.trim()||newTitle.length>120}>Save</button>
          </div>
        </form>
      </dialog>
      <dialog ref={confirmDelete} aria-label="Delete chat?" onCancel={e=>{if(deleting)e.preventDefault()}} className="m-auto w-[390px] max-w-[92vw] rounded-2xl bg-white p-6 shadow-xl backdrop:bg-black/35">
        <h2 className="text-xl font-semibold">Delete chat?</h2>
        <p className="my-3 font-medium break-all">{chosen?.chatTitle||chosen?.name}</p>
        <p className="text-sm text-stone-600">This permanently removes the messages, AI reviews and their bookmarks from this browser. Your scan, report and tasks are kept.</p>
        {deleteError&&<p role="alert">{deleteError}</p>}
        <div className="flex justify-end gap-3 mt-6"><button className="chip" disabled={deleting} onClick={()=>confirmDelete.current?.close()}>Cancel</button><button className="rounded-xl bg-red-700 px-4 py-2 text-white" disabled={deleting} onClick={removeChat}>{deleting?'Deleting...':'Delete'}</button></div>
      </dialog>
      <div className="cp-chats">{threads.map((t,i)=>({i,title:archives[i]?.chatTitle||cleanName(archives[i]?.name||t[0]?.text||'New chat'),pinned:!!archives[i]?.pinned}))
        .filter(({i})=>!archives[i]?.chatDeleted).sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.i-a.i)
        .map(({i,title,pinned},idx)=>{
          const active=!library&&!overview&&!settings&&!reports&&!historyPage&&id===i
          return <div key={i} className="cp-chat-row" data-active={active} style={{animationDelay:Math.min(idx*24,180)+'ms'}}>
            <button title={title} disabled={busy||archive?.loading} onClick={()=>switchTo(i)} className="cp-chat-btn"><span className="block truncate">{title}</span></button>
            {pinned&&<Pin size={12} fill="currentColor"/>}
            {archives[i]?.uid&&<button title="Chat options" aria-label={'Chat options for '+title} aria-haspopup="dialog" disabled={busy||archive?.loading} className="cp-pin" style={{opacity:1}} onClick={e=>showActions(i,e.currentTarget)}><Ellipsis size={16}/></button>}
          </div>
        })}</div>
      <footer className="cp-foot">
        <button title="Settings" aria-label="Settings" aria-current={settings?'page':undefined} className="cp-nav" onClick={()=>navigate('settings')}><Gear size={17} className="cp-gear"/><span>Settings</span></button>
      </footer>
    </aside>
    <main className="flex flex-1 min-w-0 flex-col">
      {storageError&&<p role="alert" className="p-3">Browser storage unavailable. Changes may not survive refresh.</p>}
      {overview&&<><button className="md:hidden p-3" aria-label="Menu" onClick={()=>toggle(true)}><Menu/></button><Dashboard back={()=>navigate('chat')} reset={newChat}/></>}
      {settings&&<><button className="md:hidden p-3" aria-label="Menu" onClick={()=>toggle(true)}><Menu/></button><Settings key={section} section={section}/></>}
      {library&&<><button className="md:hidden p-3" aria-label="Menu" onClick={()=>toggle(true)}><Menu/></button><Library key={library+revision} tasks={library==='tasks'} archives={archives}/></>}
      {reports&&<><button className="md:hidden p-3" aria-label="Menu" onClick={()=>toggle(true)}><Menu/></button><Reports key={revision}/></>}
      {historyPage&&<><button className="md:hidden p-3" aria-label="Menu" onClick={()=>toggle(true)}><Menu/></button><ScanHistory key={revision} onOpenScan={openScan}/></>}
      <div className={overview||settings||reports||historyPage||library?'hidden':'flex flex-col min-h-0 flex-1'}>
      <button aria-label="Chats" className="md:hidden p-3 self-start" onClick={()=>toggle(true)}><Menu/></button>
      <section className="conversation overflow-y-auto flex-1 flex flex-col px-4">
        {!archive?.result?<Review key={id} onStart={name=>save(old=>({...old,[id]:{name,loading:true}}))} onFinish={(name,result)=>{
          save(old=>({...old,[id]:{name,result,uid:crypto.randomUUID()}}))
          if(result)notify(name+' - '+(result.partial?'Incomplete scan':'Scan complete')+' | Findings: '+result.findings.length)
        }}/>:<div className="mx-auto w-full py-5"><ScanIdentity.Provider value={archive.uid??""}><ScanCard key={id+"-"+resumeKey} resume={resumeKey>0} updateSecurity={change=>save(old=>({...old,[id]:{...old[id],result:{...old[id].result!,...change}}}))} checked={archive.checked??[]} setChecked={checked=>save(old=>({...old,[id]:{...old[id],checked}}))} result={archive.result} name={archive.name} answers={archive.answers??[]} record={answer=>save(old=>old[id].chatDeleted&&!archive.chatDeleted?old:({...old,[id]:{...old[id],chatDeleted:false,answers:[...(old[id].answers??[]),answer]}}))} chat={chat}/></ScanIdentity.Provider></div>}
      </section>
      </div>
    </main>
    {(overview||library||reports||historyPage||settings||!archive?.result)&&<GlobalAI/>}
  </div>}
  </>
}
createRoot(document.getElementById('root')!).render(<Projects><App/></Projects>)
