import {ReportView,type Summary} from './ReportView'
import {useEffect,useState} from 'react'
import {FileChartColumn,ChevronRight,ArrowLeft,Search} from 'lucide-react'
import {loadConversations,type Answer,type Message} from './conversations'
import type {Result} from './ScanCard'
import {cleanName} from './lib/utils'

type Project={id:number,name:string}

type Row={checked?:number[],uid?:string,project:Project,title:string,date:string,data:Summary,result?:Result,answers?:Answer[],messages?:Message[]}
async function get<T>(path:string):Promise<T>{
  const r=await fetch(path)
  if(!r.ok)throw Error('Unable to load reports.')
  return r.json()
}
export async function collect(){
  const projects=[{id:0,name:'Personal'},...await get<Project[]>('/api/projects')]
  const rows:Row[]=[]
  let partial=false
  for(const project of projects){
    const saved=await loadConversations(project.id).catch(()=>{partial=true;return []})
    const summaries=await get<Summary[]>('/api/history'+(project.id?'?project_id='+project.id:'')).catch(()=>{partial=true;return []})
    const keys=new Set(saved.map(s=>s.result.completedAt).filter(Boolean))
    for(const {uid,result:r,name,created,checked,answers,messages} of saved){
      const totals:Record<string,number>={},severity:Record<string,number>={}
      for(const f of r.findings){
        totals[f.tool]=(totals[f.tool]||0)+1
        severity[f.severity]=(severity[f.severity]||0)+1
      }
      rows.push({uid,project,title:name,date:created,result:r,checked,answers,messages,data:{...r,time:created,totals,severity}})
    }
    for(const s of summaries)if(!s.completedAt||!keys.has(s.completedAt))
      rows.push({project,title:'Scan summary',date:s.completedAt||s.time,data:s})
  }
  return {projects,partial,rows:rows.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))}
}
export function Reports(){
  const [active,select]=useState<Row>()
  const [data,set]=useState<Awaited<ReturnType<typeof collect>>>()
  const [error,fail]=useState(false)
  const [detail,filter]=useState('')
  const [query,search]=useState('')
  useEffect(()=>{let active=true;collect().then(d=>{if(active)set(d)}).catch(()=>fail(true));return ()=>{active=false}},[])
  if(error||!data)return <p role="status" className="p-6">{error?'Could not load reports. Reopen Reports to retry.':'Loading reports...'}</p>
  const rows=data.rows.filter(r=>(!detail||(detail==='full'?!!r.result:!r.result))&&(r.title+' '+r.project.name).toLowerCase().includes(query.toLowerCase()))
  return <section className="overflow-auto flex-1 px-5 py-8">
    <div className="max-w-4xl mx-auto">
      {active?<><button type="button" className="cp-back mb-3" onClick={()=>select(undefined)}><ArrowLeft size={14}/><span>Back to reports</span></button><ReportView checked={active.checked} scan={active.uid} project={active.project.name} name={active.title} result={active.result} summary={active.data} answers={active.answers} messages={active.messages}/></>:<>
      <h1 className="text-3xl font-semibold tracking-tight">Reports</h1>
      <p className="text-sm text-stone-600 my-2">Saved scans across projects. Detailed findings are available in the browser used for the scan.</p>
      {data.partial&&<p role="alert">Some report history could not be loaded.</p>}
      <div className="flex flex-wrap gap-3 my-6 items-center pb-4 border-b border-[var(--line)]">
        <label className="rs-search flex-1 min-w-[200px]"><Search size={15} className="text-stone-400 shrink-0"/><input type="search" className="outline-none bg-transparent w-full font-normal text-sm" placeholder="Search ZIP or project…" value={query} onChange={e=>search(e.target.value)}/></label>
        <select className="rs-select" aria-label="Report detail" value={detail} onChange={e=>filter(e.target.value)}>
          <option value="">All reports</option>
          <option value="full">Detailed reports</option>
          <option value="summary">Summary only</option>
        </select>
        <span className="text-xs text-stone-500 tabular-nums">{rows.length} {rows.length===1?'report':'reports'}</span>
      </div>
      {!rows.length&&<p className="text-stone-500 py-8 text-center text-sm">No matching reports.</p>}
      <div className="divide-y divide-[var(--line)]">
      {rows.map(({project:p,date,title,data:s},i)=><button key={p.id+date+i} onClick={e=>{select(rows[i]);e.currentTarget.closest("section")?.scrollTo(0,0)}} className="list-row icon-trigger block w-full text-left py-4 px-2">
        <span className="cursor-pointer flex items-center gap-3.5"><span className="icon-badge"><FileChartColumn size={18} className="ico-pop"/></span><span className="flex-1 min-w-0"><b className="block truncate text-[15px]">{cleanName(title)}</b><small className="text-stone-500">{p.name} · {new Date(date).toLocaleString()}</small></span>
          <span className="text-sm text-right shrink-0 flex items-center gap-3"><span className="text-xs text-stone-500 tabular-nums hidden sm:inline">{s.totals?Object.values(s.totals).reduce((a,b)=>a+b,0)+' findings':'Summary'}</span><span className="badge" data-state={s.partial?'Checking':'Available'}><span className="status-dot" data-state={s.partial?'Checking':'Available'}/>{s.partial?'Incomplete':'Complete'}</span></span><ChevronRight size={16} className="ico-right text-stone-400"/></span>
      </button>)}
      </div>
      </>}
    </div>
  </section>
}
