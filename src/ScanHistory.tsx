import {lastReview} from './GuidedTour'
import {useEffect,useMemo,useState} from 'react'
import {ArrowLeft,ChevronRight,FileArchive,History,RefreshCw,Search} from 'lucide-react'
import {collect} from './Reports'
import {ReportView} from './ReportView'
import {cleanName} from './lib/utils'

type HistoryRow=Awaited<ReturnType<typeof collect>>['rows'][number]

function findingTotal(row:HistoryRow){
  if(row.result)return row.result.findings.length
  if(row.data.totals)return Object.values(row.data.totals).reduce((a,b)=>a+b,0)
  return 0
}

function severityCount(row:HistoryRow,levels:string[]){
  if(row.result)return row.result.findings.filter(f=>levels.includes(f.severity)).length
  const sev=row.data.severity
  if(!sev)return 0
  return levels.reduce((sum,k)=>sum+(sev[k]||0),0)
}

function secretCount(row:HistoryRow){
  if(row.result)return row.result.findings.filter(f=>f.tool==='Gitleaks').length
  return row.data.totals?.Gitleaks||0
}

export function ScanHistory({onOpenScan}:{onOpenScan:(project:{id:number,name:string},uid:string)=>void}){
  const [data,setData]=useState<Awaited<ReturnType<typeof collect>>>()
  const [error,setError]=useState(false)
  const [loading,setLoading]=useState(false)
  const [query,setQuery]=useState('')
  const [findingFilter,setFindingFilter]=useState('')
  const [status,setStatus]=useState('')
  const [from,start]=useState('')
  const [to,end]=useState('')
  const [order,sort]=useState('Newest')
  const [summaryRow,setSummaryRow]=useState<HistoryRow>()

  function load(){
    setLoading(true);setError(false)
    collect()
      .then(setData)
      .catch(()=>setError(true))
      .finally(()=>setLoading(false))
  }
  useEffect(load,[])

  const rows=useMemo(()=>{
    const q=query.trim().toLowerCase()
    return (data?.rows??[]).filter(r=>{
      const stamp=Date.parse(r.date)
      if((from||to)&&!Number.isFinite(stamp))return false
      if(from&&stamp<new Date(from+'T00:00:00').getTime())return false
      if(to&&stamp>new Date(to+'T23:59:59.999').getTime())return false
      if(findingFilter==='some'&&!findingTotal(r))return false
      if(findingFilter==='none'&&(!(r.result||r.data.totals)||findingTotal(r)>0))return false
      if(findingFilter==='priority'&&!severityCount(r,['Critical','High','Error']))return false
      if(findingFilter==='secret'&&!secretCount(r))return false
      if(status==='complete'&&r.data.partial)return false
      if(status==='incomplete'&&!r.data.partial)return false
      if(q&&!(r.title+' '+r.project.name).toLowerCase().includes(q))return false
      return true
    }).sort((a,b)=>order==='Most findings'?findingTotal(b)-findingTotal(a):order==='File name'?a.title.localeCompare(b.title):(Date.parse(b.date)-Date.parse(a.date))*(order==='Oldest'?-1:1))
  },[data,findingFilter,status,query,from,to,order])

  const totals=useMemo(()=>{
    const list=data?.rows??[]
    return {
      count:list.length,
      complete:list.filter(r=>!r.data.partial).length,
      incomplete:list.filter(r=>r.data.partial).length,
      findings:list.reduce((sum,r)=>sum+findingTotal(r),0),
    }
  },[data])

  function openRow(row:HistoryRow){
    if(row.uid){
      onOpenScan(row.project,row.uid)
    }else{
      setSummaryRow(row)
    }
  }

  if(summaryRow){
    return <section className="overflow-auto flex-1 px-5 py-8 rise-in">
      <div className="max-w-4xl mx-auto">
        <button type="button" className="cp-back mb-3" onClick={()=>setSummaryRow(undefined)}>
          <ArrowLeft size={14}/><span>Back to scan history</span>
        </button>
        <p className="text-xs text-stone-500 mb-3">Summary-only record from SQLite. Full interactive findings are available in the browser used for the original scan.</p>
        <ReportView project={summaryRow.project.name} name={summaryRow.title} summary={summaryRow.data}/>
      </div>
    </section>
  }

  return <section className="overflow-auto flex-1 px-5 py-8 rise-in">
    <div className="max-w-4xl mx-auto">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2.5 text-3xl font-semibold tracking-tight"><History size={26}/>Scan history</h1>
          <p className="text-sm text-stone-600 mt-1.5">All scanned projects across workspaces (SQLite summaries + saved browser scans). Click any scan to open it.</p>
        </div>
        <button className="chip icon-trigger" aria-label="Refresh scan history" disabled={loading} onClick={load}>
          <RefreshCw size={15} className={loading?'animate-spin':'ico-spin'}/>Refresh
        </button>
      </div>

      {error&&<p role="alert" className="mt-4 text-sm text-red-700">Could not load scan history. Click Refresh to retry.</p>}
      {data?.partial&&<p role="alert" className="mt-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">Some history entries could not be loaded.</p>}

      {data&&<div className="rs-kpi-strip my-5">
        <div className="rs-kpi-mini"><span>Total scans</span><strong className="tabular-nums">{totals.count}</strong></div>
        <div className="rs-kpi-mini" data-tone="ok"><span>Complete</span><strong className="tabular-nums">{totals.complete}</strong></div>
        <div className="rs-kpi-mini"><span>Incomplete</span><strong className="tabular-nums">{totals.incomplete}</strong></div>
        <div className="rs-kpi-mini"><span>Total findings</span><strong className="tabular-nums">{totals.findings}</strong></div>
      </div>}

      <div className="flex flex-wrap gap-3 mb-4 items-center pb-4 border-b border-[var(--line)]">
        <label className="rs-search flex-1 min-w-[200px]">
          <Search size={15} className="text-stone-400 shrink-0"/>
          <input type="search" className="outline-none bg-transparent w-full font-normal text-sm" placeholder="Search ZIP or project…" value={query} onChange={e=>setQuery(e.target.value)}/>
        </label>
        <select className="rs-select" aria-label="Filter scans by findings" value={findingFilter} onChange={e=>setFindingFilter(e.target.value)}>
          <option value="">All findings</option>
          <option value="some">Has findings</option>
          <option value="priority">Critical, High or Error</option>
          <option value="secret">Secret alerts</option>
          <option value="none">No findings reported</option>
        </select>
        <select className="rs-select" aria-label="Filter by status" value={status} onChange={e=>setStatus(e.target.value)}>
          <option value="">All statuses</option>
          <option value="complete">Complete</option>
          <option value="incomplete">Incomplete</option>
        </select>
        <label className="text-xs">From <input type="date" className="chip" value={from} max={to} onChange={e=>start(e.target.value)}/></label>
        <label className="text-xs">To <input type="date" className="chip" value={to} min={from} onChange={e=>end(e.target.value)}/></label>
        <select aria-label="Sort scans" className="rs-select" value={order} onChange={e=>sort(e.target.value)}>{['Newest','Oldest','Most findings','File name'].map(x=><option key={x}>{x}</option>)}</select>
        <button className="chip" onClick={()=>{start('');end('');setQuery('');setFindingFilter('');setStatus('');sort('Newest')}}>Reset</button>
        {from&&to&&from>to&&<small role="alert">From must be on or before To.</small>}
        <span className="text-xs text-stone-500 tabular-nums">{rows.length} {rows.length===1?'scan':'scans'}</span>
      </div>

      {!data&&!error?<p role="status" className="py-8 text-sm text-stone-500">Loading scan history…</p>:
        !rows.length?<p className="py-10 text-center text-sm text-stone-500">{data?.rows.length?'No matching scans.':'No scans recorded yet. Upload a ZIP in a new chat to start.'}</p>:
        <div className="divide-y divide-[var(--line)]">
          {rows.map((row,i)=>{
            const pos=row.uid&&lastReview(row.uid)
            const total=findingTotal(row)
            const priority=severityCount(row,['Critical','High','Error'])
            const secrets=secretCount(row)
            const when=new Date(row.date.replace(' ','T')).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'})
            return <button key={row.project.id+'-'+row.date+'-'+i} onClick={()=>openRow(row)} className="list-row icon-trigger block w-full text-left py-4 px-2">
              <span className="cursor-pointer flex items-center gap-3.5">
                <span className="icon-badge"><FileArchive size={18} className="ico-pop"/></span>
                <span className="flex-1 min-w-0">
                  <b className="block truncate text-[15px]">{cleanName(row.title)}</b>
                  <small className="text-stone-500 block truncate">
                    {row.project.name} · {when} · {row.data.scanned}/{row.data.files} files linted
                  </small>
                  {pos&&<span className="block text-xs text-teal-800 truncate mt-1">Continue Review · {pos.file?pos.file+(pos.line?' · L'+pos.line:''):'Filtered results'}</span>}
                </span>
                <span className="flex items-center gap-2 shrink-0 flex-wrap justify-end">
                  {secrets>0&&<span className="ov-sev-pill" data-sev="Secret">{secrets} secret{secrets>1?'s':''}</span>}
                  {priority>0&&<span className="ov-sev-pill" data-sev="Error">{priority} priority</span>}
                  <span className="meta-pill text-xs tabular-nums hidden sm:inline">{total} {total===1?'finding':'findings'}</span>
                  <span className="badge" data-state={row.data.partial?'Checking':'Available'}>
                    <span className="status-dot" data-state={row.data.partial?'Checking':'Available'}/>
                    {row.data.partial?'Incomplete':'Complete'}
                  </span>
                </span>
                <ChevronRight size={16} className="ico-right text-stone-400 shrink-0"/>
              </span>
            </button>
          })}
        </div>}
      <p className="text-xs text-stone-500 mt-6">Storage: local SQLite summaries (up to 100 per workspace) paired with saved browser scans. PostgreSQL is not required for local single-user mode.</p>
    </div>
  </section>
}
