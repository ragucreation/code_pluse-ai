import {useEffect,useState} from 'react'
import {Bookmark,CheckCircle2,ListChecks,PartyPopper,Trash2,ArrowLeft} from 'lucide-react'
import {loadConversations,type Attachment} from './conversations'
import {changeMark,useMarks} from './Marks'
import {ReportView} from './ReportView'
import {CelebrationModal,type CelebrationData} from './CelebrationModal'
import {cleanName} from './lib/utils'

type Scan=Awaited<ReturnType<typeof loadConversations>>[number]&{projectName:string}
export function Library({tasks,archives}:{tasks:boolean,archives:Record<number,Attachment>}){
  const marks=useMarks()
  const [scans,set]=useState<Scan[]>()
  const [partial,warn]=useState(false)
  const [query,search]=useState('')
  const [filter,pick]=useState('All')
  const [report,open]=useState<Scan>()
  const [celebrate,setCelebrate]=useState<CelebrationData|null>(null)
  const taskMarks=marks.filter(m=>m.kind==='task')
  const tasksDone=taskMarks.filter(m=>m.done).length
  const allTasksDone=tasks&&taskMarks.length>0&&tasksDone===taskMarks.length
  function toggleTask(m:typeof marks[number]){
    const nextDone=!m.done
    changeMark({...m,done:nextDone})
    if(nextDone&&tasksDone+1===taskMarks.length&&taskMarks.length>0){
      setCelebrate({
        tone:'grand',
        kicker:'My Tasks Complete',
        title:'Successfully checklist is all!',
        message:`Every task (${taskMarks.length}/${taskMarks.length}) across your projects is now marked done.`,
        stats:[
          {label:'Completed',value:taskMarks.length},
          {label:'Open',value:0},
          {label:'Status',value:'All done'},
        ],
        ctaLabel:'Celebrate & continue',
      })
    }
  }
  useEffect(()=>{
    let active=true
    async function collect(){
      const res=await fetch('/api/projects')
      if(!res.ok)throw Error()
      const projects=[{id:0,name:'Personal'},...await res.json()]
      const all:Scan[]=[]
      for(const p of projects){
        try{
          const rows=await loadConversations(p.id)
          for(const r of rows)all.push({...r,projectName:p.name})
        }catch{if(active)warn(true)}
      }
      if(active)set(all)
    }
    collect().catch(()=>{if(active){warn(true);set([])}})
    return ()=>{active=false}
  },[])
  const Icon=tasks?ListChecks:Bookmark
  const title=tasks?'My Tasks':'Bookmarks'
  if(report)return <section className="flex-1 overflow-auto p-5"><button type="button" className="cp-back mb-3" onClick={()=>open(undefined)}><ArrowLeft size={14}/><span>Back to bookmarks</span></button><ReportView checked={report.checked} scan={report.uid} project={report.projectName} name={report.name} result={report.result} answers={report.answers} messages={report.messages}/></section>
  const entries=marks.flatMap(m=>{
    if((m.kind==='task')!==tasks)return []
    const scan=scans?.find(s=>s.uid===m.uid)
    if(!scan)return []
    const r=scan.result
    const f=m.kind==='task'?r.findings[Number(m.id)]:undefined
    const answer=m.kind==='answer'?scan.answers.find(x=>x.at===m.id):undefined
    const chat=m.kind==='chat'?scan.messages[Number(m.id)]:undefined
    const file=m.kind==='file'?r.fileList?.[Number(m.id)]:f?.file
    const label=f?f.rule+' / '+f.file+' / Line '+(f.line??'—'):file||answer?.label|| (chat?'AI reply':'Scan report')
    const kind=tasks?(m.done?'Done':'Open'):file?'Files':m.kind==='report'?'Reports':'AI replies'
    const text=answer?.answer||chat?.text||''
    if(filter!=='All'&&filter!==kind||![label,scan.name,scan.projectName,m.assignee,text].join(' ').toLowerCase().includes(query.trim().toLowerCase()))return []
    const source=file?(Object.values(archives).find(a=>a.uid===m.uid)?.result?.sourceFiles?.[file]??r.sourceFiles?.[file]):undefined
    return [<div key={JSON.stringify([m.uid,m.kind,m.id])} className="flex items-start gap-3 py-5 border-b border-black/10">
      {tasks&&<input type="checkbox" aria-label={'Complete '+label} className="mt-1 size-5 accent-black" checked={m.done} onChange={()=>toggleTask(m)}/>}
      <div className="flex-1 min-w-0 break-words">
        <small>{scan.projectName} / {cleanName(scan.name)} · {new Date(scan.created).toLocaleString()}</small>
        {tasks&&<label className="flex items-center gap-2 text-xs my-2">Assigned to<input className="chip min-w-0" maxLength={80} placeholder="Unassigned" defaultValue={m.assignee??''} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}} onBlur={e=>{const assignee=e.target.value.trim();if(assignee!==(m.assignee??''))changeMark({...m,assignee})}}/></label>}
        {m.kind==='report'?<button className="block font-semibold underline" onClick={()=>open(scan)}>Open report</button>:<details>
          <summary className={'font-semibold cursor-pointer '+(m.done?'line-through':'')}>{label}</summary>
          {text&&<p className="mt-3 whitespace-pre-wrap">{text}</p>}
          {file&&r.findings.filter(x=>f?x===f:x.file===file).map((x,i)=><p key={i} className="my-2">{x.tool} · {x.severity} · Line {x.line} · {x.tool==='Gitleaks'?'Possible secret (hidden)':x.message}</p>)}
          {file&&(typeof source==='string'?<pre className="max-h-72 overflow-auto bg-black/5 p-3 rounded-xl">{source}</pre>:<small>Source unavailable. Rescan to view eligible code.</small>)}
        </details>}
      </div>
      <button className="chip" aria-label={tasks?'Remove task':'Remove bookmark'} onClick={()=>changeMark(m,true)}><Trash2 size={15}/></button>
    </div>]
  })
  return <section className="flex-1 overflow-auto px-5 py-9"><div className="max-w-3xl mx-auto">
    <h1 className="flex gap-3 items-center text-3xl font-semibold"><Icon/>{title}</h1>
    <p className="my-3 text-stone-600">{tasks?'Track findings across projects. Assignments are saved in this browser only. No notifications are sent.':'Files, reports and AI replies from saved scans in this browser.'}</p>
    {allTasksDone&&<div className="cel-inline-banner mb-3" role="status">
      <div className="cel-inline-left">
        <CheckCircle2 size={20} className="text-emerald-600 shrink-0"/>
        <div>
          <b>Successfully checklist is all!</b>
          <small>All {taskMarks.length} tasks across your projects are marked complete.</small>
        </div>
      </div>
      <button type="button" className="cel-replay" onClick={()=>setCelebrate({
        tone:'grand',
        kicker:'My Tasks Complete',
        title:'Successfully checklist is all!',
        message:`Every task (${taskMarks.length}/${taskMarks.length}) across your projects is now marked done.`,
        stats:[{label:'Completed',value:taskMarks.length},{label:'Open',value:0},{label:'Status',value:'All done'}],
        ctaLabel:'Awesome, continue',
      })}><PartyPopper size={14}/>Celebrate</button>
    </div>}
    <div className="flex gap-3 flex-wrap py-3"><input className="chip flex-1 min-w-0" type="search" aria-label={'Search '+title} placeholder="Search projects or saved items" value={query} onChange={e=>search(e.target.value)}/>
    <select className="chip" aria-label="Filter saved items" value={filter} onChange={e=>pick(e.target.value)}>{(tasks?['All','Open','Done']:['All','Files','Reports','AI replies']).map(x=><option key={x}>{x}</option>)}</select></div>
    {partial&&<p role="alert">Some saved scans could not be loaded.</p>}
    {!scans?'Loading…':entries.length?entries:<p className="py-9">{query||filter!=='All'?'No matches.':tasks?'Open a finding in Result and select Add to My Tasks.':'Select Bookmark on a file, report or AI reply.'}</p>}
  </div><CelebrationModal data={celebrate} onClose={()=>setCelebrate(null)}/></section>
}
