import {useAI} from './AISettings'
import {loadConversations} from './conversations'
import {useEffect,useMemo,useState} from 'react'
import {
  AlertTriangle,ArrowUpRight,Braces,ChevronDown,ChevronRight,Code2,Database,
  FileArchive,FileChartColumn,History,KeyRound,Package,RefreshCw,Search,Server,
  ShieldCheck,Sparkles,Workflow,X
} from 'lucide-react'
import './dashboard.css'
import {cleanName} from './lib/utils'

type Summary={
  project?:number
  projectName?:string
  zipName?:string
  completedAt?:string
  time:string
  partial:boolean
  scanned:number
  files:number
  skipped:number
  counts:Record<string,number[]>
  totals:Record<string,number>
  severity?:Record<string,number>
}
type ProjectRef={id:number,name:string}

const panels=[
  ['Ruff','Code Quality',Code2],
  ['ESLint','JS & React Quality',Braces],
  ['Bandit','Python Security',ShieldCheck],
  ['Semgrep','Logic Checks',Workflow],
  ['Gitleaks','Secret Detection',KeyRound],
  ['Gemini','AI Review',Sparkles]
] as const

const SEV_ORDER=['Critical','High','Error','Medium','Low','Warning','Info','Unrated'] as const
const SEV_COLORS:Record<string,string>={
  Critical:'#881337',
  High:'#c2410c',
  Error:'#dc2626',
  Medium:'#b45309',
  Low:'#0f766e',
  Warning:'#ca8a04',
  Info:'#2563eb',
  Unrated:'#64748b',
}
const TOOL_COLORS:Record<string,string>={
  Ruff:'#18181b',
  ESLint:'#2563eb',
  Bandit:'#0f766e',
  Semgrep:'#7c3aed',
  Gitleaks:'#9f1239',
  CodePulse:'#475569',
}

function stamp(row:Summary){
  return new Date((row.completedAt||row.time).replace(' ','T')).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})
}
function total(row:Summary){return Object.values(row.totals).reduce((sum,n)=>sum+n,0)}

function useCountUp(target:number,duration=540){
  const [val,setVal]=useState(0)
  useEffect(()=>{
    const still=document.documentElement.classList.contains('still')||matchMedia('(prefers-reduced-motion: reduce)').matches
    if(still||target===0){setVal(target);return}
    let raf=0
    const start=performance.now()
    const tick=(now:number)=>{
      const p=Math.min(1,(now-start)/duration)
      setVal(Math.round(target*(1-Math.pow(1-p,3))))
      if(p<1)raf=requestAnimationFrame(tick)
    }
    raf=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(raf)
  },[target,duration])
  return val
}

export default function Dashboard({back,reset}:{back:()=>void,reset:()=>void}){
  const {provider,model}=useAI()
  const [tools,setTools]=useState<Record<string,boolean>>({})
  const [rows,setRows]=useState<Summary[]>([])
  const [selected,select]=useState(0)
  const [status,setStatus]=useState('Checking')
  const [osv,setOsv]=useState('Checking')
  const [db,setDb]=useState('Checking')
  const [loading,setLoading]=useState(false)
  const [failed,setFailed]=useState(false)
  const [ready,setReady]=useState(false)

  // Interactive controls
  const [scope,setScope]=useState<'history'|'selected'>('history')
  const [activeTool,setActiveTool]=useState<string|null>(null)
  const [hoverSev,setHoverSev]=useState<string|null>(null)
  const [projSort,setProjSort]=useState<'mistakes'|'priority'|'recent'>('mistakes')
  const [expandedProj,setExpandedProj]=useState<string|null>(null)
  const [recentQuery,setRecentQuery]=useState('')
  const [recentStatus,setRecentStatus]=useState<'all'|'complete'|'incomplete'>('all')

  function refresh(){
    setLoading(true);setFailed(false);setTools({});setDb('Checking');setStatus('Checking');setReady(false)
    const get=async(path:string)=>{const res=await fetch('/api/'+path);if(!res.ok)throw Error();return res.json()}
    const loadAll=async()=>{
      const list:ProjectRef[]=[{id:0,name:'Personal'},...(await get('projects').catch(()=>[]))]
      const combined:Summary[]=[]
      for(const p of list){
        const [hist,saved]=await Promise.all([
          get('history'+(p.id?'?project_id='+p.id:'')),
          loadConversations(p.id).catch(()=>[])
        ])
        const names=new Map<string,string>()
        for(const s of saved)if(s.result.completedAt)names.set(s.result.completedAt,s.name)
        for(const r of hist as Summary[]){
          combined.push({
            ...r,
            projectName:p.name,
            zipName:cleanName((r.completedAt&&names.get(r.completedAt))||(r.project?`${p.name} · ZIP #${r.project}`:p.name))
          })
        }
      }
      combined.sort((a,b)=>Date.parse((b.completedAt||b.time).replace(' ','T'))-Date.parse((a.completedAt||a.time).replace(' ','T')))
      setRows(combined);select(0);setDb('Connected')
      requestAnimationFrame(()=>setReady(true))
    }
    Promise.all([
      get('privacy').then(p=>setOsv(p.local?'Local only':'On demand')).catch(()=>setOsv('Unknown')),
      get('tools').then(setTools).catch(()=>setFailed(true)),
      loadAll().catch(()=>{setDb('Offline');setRows([]);setReady(true)}),
      get('status').then(data=>setStatus(data.configured?'Configured':'No key')).catch(()=>setStatus('Offline'))
    ]).finally(()=>setLoading(false))
  }
  useEffect(refresh,[])

  const row=rows[selected]
  const data=useMemo(()=>scope==='history'?rows:row?[row]:[],[scope,rows,row])
  const identified=rows.filter(r=>r.project)
  const rated=rows.filter(r=>r.severity)

  const projectGroups=useMemo(()=>{
    const map=new Map<string,{key:string,label:string,workspace:string,scans:number,latest:Summary,mistakes:number,errors:number,secrets:number}>()
    for(const r of rows){
      const key=(r.projectName||'Personal')+'::'+(r.zipName||r.project||'unknown')
      const cur=map.get(key)
      const hits=total(r)
      const errs=(r.severity?.Error||0)+(r.severity?.High||0)+(r.severity?.Critical||0)
      const secs=r.totals?.Gitleaks||0
      if(!cur){
        map.set(key,{key,label:r.zipName||'Scan',workspace:r.projectName||'Personal',scans:1,latest:r,mistakes:hits,errors:errs,secrets:secs})
      }else{
        cur.scans+=1
      }
    }
    const list=[...map.values()]
    if(projSort==='priority')return list.sort((a,b)=>b.secrets-a.secrets||b.errors-a.errors||b.mistakes-a.mistakes)
    if(projSort==='recent')return list.sort((a,b)=>Date.parse((b.latest.completedAt||b.latest.time).replace(' ','T'))-Date.parse((a.latest.completedAt||a.latest.time).replace(' ','T')))
    return list.sort((a,b)=>b.mistakes-a.mistakes||b.errors-a.errors)
  },[rows,projSort])

  const maxGroupMistakes=Math.max(1,...projectGroups.map(g=>g.mistakes))
  const totalProjectsMistakes=projectGroups.reduce((s,g)=>s+g.mistakes,0)
  const projectsCount=projectGroups.length

  const bars=useMemo(()=>[...panels.slice(0,5).map(([name])=>name),...(data.some(r=>r.totals.CodePulse)?['CodePulse']:[])]
    .map(name=>({name,count:data.reduce((sum,r)=>sum+(r.totals[name]||0),0)})),[data])
  const peak=Math.max(1,...bars.map(b=>b.count))
  const totalFindings=useMemo(()=>data.reduce((sum,r)=>sum+total(r),0),[data])
  const errorCount=useMemo(()=>data.filter(r=>r.severity).reduce((sum,r)=>sum+(r.severity?.Error||0)+(r.severity?.High||0)+(r.severity?.Critical||0),0),[data])
  const qualityCount=(bars[0]?.count||0)+(bars[1]?.count||0)

  const sevItems=useMemo(()=>{
    const map:Record<string,number>={}
    for(const r of data){
      if(!r.severity)continue
      for(const [k,v] of Object.entries(r.severity))if(v>0)map[k]=(map[k]||0)+v
    }
    return SEV_ORDER.filter(k=>map[k]>0).map(k=>({label:k,count:map[k],color:SEV_COLORS[k]||'#64748b'}))
  },[data])
  const sevTotal=sevItems.reduce((s,x)=>s+x.count,0)

  // Animated count-ups
  const animZips=useCountUp(scope==='history'?(identified.length?projectsCount:0):(row?.project?1:0))
  const animScans=useCountUp(data.length)
  const animErrors=useCountUp(errorCount)
  const animQuality=useCountUp(qualityCount)

  // Latest / selected scan health ring (lint coverage ratio)
  const latestRatio=row&&row.files>0?Math.round(100*row.scanned/row.files):0
  const latestTone=!row?'#64748b':row.partial?'#d97706':latestRatio===100?'#059669':'#18181b'
  const ringR=44
  const ringC=2*Math.PI*ringR
  const ringOffset=ready&&row?ringC*(1-latestRatio/100):ringC

  // Donut geometry
  const donutR=52
  const donutC=2*Math.PI*donutR
  const donutSegments=useMemo(()=>{
    let acc=0
    return sevItems.map(item=>{
      const len=sevTotal?(item.count/sevTotal)*donutC:0
      const seg={...item,len,offset:-acc}
      acc+=len
      return seg
    })
  },[sevItems,sevTotal,donutC])
  const activeSevObj=hoverSev?sevItems.find(x=>x.label===hoverSev):undefined

  // Recent filtered list
  const recentRows=useMemo(()=>{
    const q=recentQuery.trim().toLowerCase()
    return rows.map((r,idx)=>({r,idx})).filter(({r})=>{
      if(recentStatus==='complete'&&r.partial)return false
      if(recentStatus==='incomplete'&&!r.partial)return false
      if(q&&!((r.zipName||'')+' '+(r.projectName||'')).toLowerCase().includes(q))return false
      return true
    }).slice(0,12)
  },[rows,recentQuery,recentStatus])

  const onlineScanners=Object.values(tools).filter(Boolean).length

  return <div className="ovd-scroll">
    <div className="ovd-shell">
      {/* Header */}
      <header className="ovd-header ovd-stagger" style={{animationDelay:'0ms'}}>
        <div className="ovd-title-wrap">
          <h1 className="ovd-title">Overview</h1>
          <p className="ovd-sub">All scanned projects, tool health &amp; detected mistakes across workspaces</p>
        </div>
        <div className="ovd-header-actions">
          <span className="ovd-live-pill" aria-live="polite">
            <span className="ovd-dot" data-state={loading?'Checking':failed?'Offline':onlineScanners===5?'Available':'Checking'}/>
            {loading?'Checking scanners…':failed?'Status unavailable':`${onlineScanners}/5 scanners ready`}
          </span>
          <button aria-label="Refresh checks" className="chip icon-trigger" onClick={refresh} disabled={loading}>
            <RefreshCw size={15} className={loading?'animate-spin':'ico-spin'}/>Refresh
          </button>
          <button onClick={reset} className="primary icon-trigger">
            New scan <ArrowUpRight size={15} className="ico-up-right"/>
          </button>
        </div>
      </header>

      {/* 1. Review tools */}
      <section className="ovd-sec ovd-stagger" style={{animationDelay:'40ms'}} aria-label="Review tools">
        <div className="ovd-sec-head">
          <h2>Review tools</h2>
          <span className="ovd-sec-meta">
            {activeTool?<>Highlighted: <b>{activeTool}</b> · <button className="underline" onClick={()=>setActiveTool(null)}>Clear</button></>:'Click any scanner to highlight it in analytics'}
          </span>
        </div>
        <div className="ovd-tools">
          {panels.map(([name,desc,Icon])=>{
            const ai=name==='Gemini'
            const state=ai?status:tools[name]?'Available':failed||tools[name]===false?'Unavailable':'Checking'
            const [n,all]=row?.counts[name]||[0,0]
            const hits=row?.totals[name]??0
            const pct=all?Math.round(100*n/all):0
            const isSelected=activeTool===name
            if(ai){
              return <div className="ovd-tool icon-trigger" key={name}>
                <div className="ovd-tool-top">
                  <span className="icon-badge"><Icon size={17} className="ico-sparkle"/></span>
                  <span className="ovd-state" data-state={state}><span className="ovd-dot" data-state={state}/>{state}</span>
                </div>
                <div><h3>{desc}</h3><p>{provider} · {model}</p></div>
                <div className="ovd-tool-foot">
                  <button className="ovd-tool-link" onClick={back}>Review a ZIP <ArrowUpRight size={13} className="ico-up-right"/></button>
                </div>
              </div>
            }
            return <button key={name} className="ovd-tool icon-trigger" aria-pressed={isSelected} onClick={()=>setActiveTool(isSelected?null:name)}>
              <div className="ovd-tool-top">
                <span className="icon-badge"><Icon size={17} className="ico-pop"/></span>
                <span className="ovd-state" data-state={state}><span className="ovd-dot" data-state={state}/>{state}</span>
              </div>
              <div><h3>{desc}</h3><p>{name}{name==='Bandit'?' · B101':''}</p></div>
              {all>0&&<div className="ovd-tool-bar" aria-hidden="true"><span style={{width:ready?pct+'%':'0%',background:TOOL_COLORS[name]||'#18181b'}}/></div>}
              <div className="ovd-tool-foot">
                <span>{all?`${n}/${all} files`:'No eligible files'}</span>
                <b>{all?`${hits} shown`:'—'}</b>
              </div>
            </button>
          })}
          <div className="ovd-tool icon-trigger">
            <div className="ovd-tool-top">
              <span className="icon-badge"><Package size={17} className="ico-pop"/></span>
              <span className="ovd-state">{osv}</span>
            </div>
            <div><h3>Dependency advisories</h3><p>OSV · requirements / npm</p></div>
            <div className="ovd-tool-foot"><span>Project Security tab</span><b>On demand</b></div>
          </div>
          <div className="ovd-tool icon-trigger">
            <div className="ovd-tool-top">
              <span className="icon-badge"><ShieldCheck size={17} className="ico-pop"/></span>
              <span className="ovd-state">Manual review</span>
            </div>
            <div><h3>Security checklist</h3><p>OWASP Top 10 (2025)</p></div>
            <div className="ovd-tool-foot"><span>10 categories</span><b>Guided</b></div>
          </div>
          {([['FastAPI','Local review API',Server,['Checking','Offline'].includes(status)?status:'Connected','Local server'],['SQLite','Scan history',Database,db,`${rows.length} saved scans`]] as const).map(([name,desc,Icon,state,foot])=>
            <div className="ovd-tool icon-trigger" key={name}>
              <div className="ovd-tool-top">
                <span className="icon-badge"><Icon size={17} className="ico-pop"/></span>
                <span className="ovd-state" data-state={state}><span className="ovd-dot" data-state={state}/>{state}</span>
              </div>
              <div><h3>{desc}</h3><p>{name}</p></div>
              <div className="ovd-tool-foot"><span>{foot}</span><b>Local</b></div>
            </div>
          )}
        </div>
      </section>

      {/* 2. Scan analytics */}
      <section className="ovd-sec ovd-stagger" style={{animationDelay:'80ms'}} aria-label="Scan analytics">
        <div className="ovd-sec-head">
          <h2>Scan analytics</h2>
          <div className="ovd-seg" role="group" aria-label="Analytics scope">
            <button aria-pressed={scope==='history'} onClick={()=>setScope('history')}>All saved scans</button>
            <button aria-pressed={scope==='selected'} disabled={!row} onClick={()=>setScope('selected')}>Selected scan</button>
          </div>
        </div>
        <div className="ovd-analytics">
          <div className="ovd-kpis">
            <div className="ovd-kpi">
              <div className="ovd-kpi-top"><span>Unique ZIPs</span><FileArchive size={14}/></div>
              <strong>{scope==='history'?(identified.length?animZips:'—'):(row?.project?animZips:'—')}</strong>
              <small>{identified.length}/{rows.length} identified</small>
            </div>
            <div className="ovd-kpi">
              <div className="ovd-kpi-top"><span>Scans</span><History size={14}/></div>
              <strong>{animScans}</strong>
              <small>{scope==='history'?'Across workspaces':'Current selection'}</small>
            </div>
            <div className="ovd-kpi" data-tone={errorCount>0?'danger':'ok'}>
              <div className="ovd-kpi-top"><span>Priority issues</span><AlertTriangle size={14}/></div>
              <strong>{data.some(r=>r.severity)?animErrors:'—'}</strong>
              <small>Critical, High &amp; Error</small>
            </div>
            <div className="ovd-kpi">
              <div className="ovd-kpi-top"><span>Code quality</span><Code2 size={14}/></div>
              <strong>{animQuality}</strong>
              <small>Ruff + ESLint findings</small>
            </div>
          </div>

          <div className="ovd-card ovd-donut-card">
            <div className="ovd-sec-head">
              <h3 className="text-sm font-semibold">Severity breakdown</h3>
              <span className="ovd-sec-meta">{rated.length}/{rows.length} rated</span>
            </div>
            {!sevItems.length?<p className="text-sm text-stone-500 my-auto text-center py-6">No rated severity data in this scope.</p>:
            <div className="ovd-donut-layout">
              <div className="ovd-donut-wrap">
                <svg viewBox="0 0 128 128" aria-label="Severity donut chart">
                  <circle cx="64" cy="64" r={donutR} fill="none" stroke="#f0eee9" strokeWidth="14"/>
                  {donutSegments.map(seg=>{
                    const dim=hoverSev!==null&&hoverSev!==seg.label
                    return <circle key={seg.label} cx="64" cy="64" r={donutR}
                      className="ovd-donut-seg"
                      stroke={seg.color}
                      strokeWidth={hoverSev===seg.label?18:14}
                      strokeDasharray={`${ready?Math.max(0,seg.len-2):0} ${donutC}`}
                      strokeDashoffset={seg.offset}
                      opacity={dim?0.25:1}
                      onMouseEnter={()=>setHoverSev(seg.label)}
                      onMouseLeave={()=>setHoverSev(null)}
                    />
                  })}
                </svg>
                <div className="ovd-donut-center">
                  <strong style={{color:activeSevObj?.color||'#141416'}}>{activeSevObj?activeSevObj.count:sevTotal}</strong>
                  <span>{activeSevObj?`${activeSevObj.label} (${Math.round(100*activeSevObj.count/sevTotal)}%)`:'Total'}</span>
                </div>
              </div>
              <div className="ovd-legend">
                {sevItems.map(item=><button key={item.label} data-active={hoverSev===item.label} onMouseEnter={()=>setHoverSev(item.label)} onMouseLeave={()=>setHoverSev(null)}>
                  <i style={{background:item.color}}/>
                  <span>{item.label}</span>
                  <b>{item.count}</b>
                </button>)}
              </div>
            </div>}
          </div>

          <div className="ovd-card ovd-bars-card">
            <div className="ovd-sec-head">
              <h3 className="text-sm font-semibold">{totalFindings} findings by scanner</h3>
              {activeTool&&<button className="text-xs underline text-stone-600" onClick={()=>setActiveTool(null)}>Show all</button>}
            </div>
            <div className="ovd-bar-list">
              {bars.map(({name,count})=>{
                const dim=activeTool!==null&&activeTool!==name
                const pct=peak?(100*count/peak):0
                return <button key={name} className="ovd-bar-row" data-dim={dim} data-active={activeTool===name} onClick={()=>setActiveTool(activeTool===name?null:name)}>
                  <span className="ovd-bar-name">{name}</span>
                  <span className="ovd-bar-track">
                    <span className="ovd-bar-fill" style={{width:ready?`${count?Math.max(3,pct):0}%`:'0%',background:TOOL_COLORS[name]||'#18181b'}}/>
                  </span>
                  <span className="ovd-bar-val">{count}</span>
                </button>
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Latest scan spotlight */}
      <section className="ovd-sec ovd-stagger" style={{animationDelay:'120ms'}} aria-label="Latest scan">
        <div className="ovd-sec-head">
          <h2>{selected?'Selected scan':'Latest scan'}</h2>
          {row&&<span className="ovd-sec-meta">{stamp(row)} · {row.projectName||'Personal'}</span>}
        </div>
        {!row?<div className="ovd-card text-sm text-stone-500">
          {db==='Offline'?'Scan history unavailable.':db==='Checking'?'Loading history…':'Run your first ZIP scan to inspect live metrics here.'}
        </div>:
        <div className="ovd-card ovd-latest">
          <div className="ovd-ring">
            <svg viewBox="0 0 110 110" aria-label="Lint coverage ring">
              <circle cx="55" cy="55" r={ringR} className="ovd-ring-bg"/>
              <circle cx="55" cy="55" r={ringR} className="ovd-ring-fg" stroke={latestTone} strokeDasharray={ringC} strokeDashoffset={ringOffset}/>
            </svg>
            <div className="ovd-ring-txt">
              <strong style={{color:latestTone}}>{latestRatio}%</strong>
              <span>linted</span>
            </div>
          </div>
          <div className="ovd-latest-body">
            <div className="flex flex-wrap items-center gap-2">
              <b className="text-lg tracking-tight break-all">{row.zipName||'Scan'}</b>
              <span className="ovd-state" data-state={row.partial?'Incomplete':'Complete'}>
                <span className="ovd-dot" data-state={row.partial?'Incomplete':'Complete'}/>
                {row.partial?'Incomplete':'Complete'}
              </span>
            </div>
            <div className="ovd-latest-metrics">
              <div className="ovd-lmetric"><span>Files linted</span><strong>{row.scanned} / {row.files}</strong></div>
              <div className="ovd-lmetric"><span>Outside scope</span><strong>{row.skipped}</strong></div>
              <div className="ovd-lmetric"><span>Findings shown</span><strong>{total(row)}</strong></div>
              <div className="ovd-lmetric"><span>Secrets flagged</span><strong style={{color:(row.totals?.Gitleaks||0)>0?'#881337':'#059669'}}>{row.totals?.Gitleaks||0}</strong></div>
            </div>
            <div className="ovd-sev-strip">
              {row.severity
                ?(Object.entries(row.severity).filter(([,v])=>v>0).length
                  ?Object.entries(row.severity).filter(([,v])=>v>0).map(([k,n])=><span className="ovd-sev-chip" key={k}><i style={{background:SEV_COLORS[k]||'#64748b'}}/>{k}: {n}</span>)
                  :<span className="ovd-sev-chip"><i style={{background:'#059669'}}/>Zero findings reported</span>)
                :<span className="ovd-note">Severity unavailable for this earlier scan.</span>}
            </div>
          </div>
          <div className="ovd-latest-actions">
            <button className="chip icon-trigger justify-center" onClick={()=>{location.hash='#reports'}}><FileChartColumn size={15}/>Reports</button>
            <button className="chip icon-trigger justify-center" onClick={()=>{location.hash='#history'}}><History size={15}/>Scan history</button>
          </div>
        </div>}
      </section>

      {/* 4. Scanned projects & mistakes */}
      <section className="ovd-sec ovd-stagger" style={{animationDelay:'160ms'}} aria-label="Scanned projects and mistakes">
        <div className="ovd-sec-head">
          <h2>Scanned projects &amp; mistakes <span className="ovd-sec-meta font-normal">({projectsCount} {projectsCount===1?'project':'projects'} · {totalProjectsMistakes} latest-scan mistakes)</span></h2>
          <div className="ovd-seg" role="group" aria-label="Sort projects">
            <button aria-pressed={projSort==='mistakes'} onClick={()=>setProjSort('mistakes')}>Mistakes</button>
            <button aria-pressed={projSort==='priority'} onClick={()=>setProjSort('priority')}>Priority</button>
            <button aria-pressed={projSort==='recent'} onClick={()=>setProjSort('recent')}>Recent</button>
          </div>
        </div>
        {!projectGroups.length?<div className="ovd-card text-sm text-stone-500">
          {db==='Offline'?'Scan history unavailable.':db==='Checking'?'Loading scanned projects…':'Run your first ZIP scan to compare projects and mistakes here.'}
        </div>:
        <div className="ovd-proj-grid">
          {projectGroups.map(g=>{
            const isOpen=expandedProj===g.key
            const pct=g.mistakes?Math.max(3,100*g.mistakes/maxGroupMistakes):0
            return <div key={g.key} className="ovd-proj">
              <button className="ovd-proj-btn icon-trigger" aria-expanded={isOpen} onClick={()=>setExpandedProj(isOpen?null:g.key)}>
                <div className="ovd-proj-top">
                  <span className="icon-badge"><FileArchive size={16}/></span>
                  <div className="min-w-0 flex-1">
                    <b className="text-sm block truncate">{g.label}</b>
                    <small className="text-xs text-stone-500 inline-flex items-center gap-1.5">
                      <span className="ovd-dot" data-state={g.latest.partial?'Incomplete':'Complete'}/>
                      {g.workspace} · {g.scans} {g.scans===1?'scan':'scans'} · {stamp(g.latest)}
                    </small>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                    {g.secrets>0&&<span className="ov-sev-pill" data-sev="Secret">{g.secrets} secret{g.secrets>1?'s':''}</span>}
                    {g.errors>0&&<span className="ov-sev-pill" data-sev="Error">{g.errors} priority</span>}
                    <span className="meta-pill text-xs font-semibold tabular-nums">{g.mistakes}</span>
                    <ChevronDown size={15} className={'text-stone-400 transition-transform '+(isOpen?'rotate-180':'')}/>
                  </div>
                </div>
                <div className="ovd-bar-track h-2">
                  <div className="ovd-bar-fill" style={{width:ready?`${pct}%`:'0%',background:g.secrets?'#881337':g.errors?'#dc2626':'#18181b'}}/>
                </div>
              </button>
              {isOpen&&<div className="ovd-proj-detail rise-in">
                <div className="ovd-proj-detail-grid">
                  {Object.entries(g.latest.totals).map(([tool,n])=><span key={tool} className="ovd-sev-chip"><i style={{background:TOOL_COLORS[tool]||'#18181b'}}/>{tool}: {n}</span>)}
                  <span className="ovd-sev-chip">Linted: {g.latest.scanned}/{g.latest.files}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button className="chip text-xs py-1.5 px-2.5" onClick={()=>{location.hash='#history'}}><History size={13}/>Open in Scan history</button>
                  <button className="chip text-xs py-1.5 px-2.5" onClick={()=>{location.hash='#reports'}}><FileChartColumn size={13}/>View reports</button>
                </div>
              </div>}
            </div>
          })}
        </div>}
      </section>

      {/* 5. Recent scans */}
      <section className="ovd-sec ovd-stagger" style={{animationDelay:'200ms'}} aria-label="Recent scans">
        <div className="ovd-sec-head">
          <h2>Recent scans</h2>
          <div className="ovd-recent-bar">
            <label className="ovd-search">
              <Search size={14} className="text-stone-400 shrink-0"/>
              <input value={recentQuery} onChange={e=>setRecentQuery(e.target.value)} placeholder="Search ZIP or project…"/>
              {recentQuery&&<button type="button" aria-label="Clear search" onClick={()=>setRecentQuery('')}><X size={13}/></button>}
            </label>
            <div className="ovd-seg" role="group" aria-label="Filter recent scans">
              <button aria-pressed={recentStatus==='all'} onClick={()=>setRecentStatus('all')}>All</button>
              <button aria-pressed={recentStatus==='complete'} onClick={()=>setRecentStatus('complete')}>Complete</button>
              <button aria-pressed={recentStatus==='incomplete'} onClick={()=>setRecentStatus('incomplete')}>Incomplete</button>
            </div>
          </div>
        </div>
        <div className="ovd-table">
          <div className="ovd-trow ovd-thead" aria-hidden="true">
            <span>Project / ZIP</span>
            <span className="ovd-col-hide-md">Workspace</span>
            <span className="ovd-col-hide-md">Date</span>
            <span>Status</span>
            <span className="ovd-col-hide-md">Linted</span>
            <span className="ovd-col-hide-sm">Findings</span>
            <span/>
          </div>
          {!recentRows.length?<p className="p-6 text-center text-sm text-stone-500">No matching scans.</p>:
          recentRows.map(({r,idx})=><button key={idx} className="ovd-trow icon-trigger" aria-pressed={selected===idx} onClick={e=>{
            select(idx);setScope('selected')
            e.currentTarget.closest('.ovd-scroll')?.scrollTo({top:0,behavior:'smooth'})
          }}>
            <b className="truncate font-semibold">{r.zipName||'Scan'}</b>
            <span className="ovd-col-hide-md text-stone-600 truncate">{r.projectName||'Personal'}</span>
            <span className="ovd-col-hide-md text-stone-500 tabular-nums">{stamp(r)}</span>
            <span><span className="ovd-state" data-state={r.partial?'Incomplete':'Complete'}><span className="ovd-dot" data-state={r.partial?'Incomplete':'Complete'}/>{r.partial?'Incomplete':'Complete'}</span></span>
            <span className="ovd-col-hide-md tabular-nums text-stone-600">{r.scanned}/{r.files}</span>
            <span className="ovd-col-hide-sm font-semibold tabular-nums">{total(r)}</span>
            <ChevronRight size={15} className="ico-right text-stone-400"/>
          </button>)}
        </div>
        <p className="ovd-note">Select any scan row to inspect its analytics above. Source code and detailed findings are not stored in SQLite history.</p>
      </section>
    </div>
  </div>
}
