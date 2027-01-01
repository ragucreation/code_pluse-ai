import {useEffect,useMemo,useState} from 'react'
import {
  AlertTriangle,ArrowRight,ArrowUpRight,CheckCircle2,ClipboardCheck,FileChartColumn,
  FileCode2,Grid3x3,KeyRound,Layers,LayoutList,Package,ShieldAlert,ShieldCheck,Sparkles
} from 'lucide-react'
import type {Result} from './ScanCard'
import {area} from './Architecture'
import {cleanName} from './lib/utils'
import './project-overview.css'

type FilterJump={tool?:string,level?:string,query?:string}
type Props={
  gate:string
  onSecurity:(part:'osv'|'owasp')=>void
  name:string
  result:Result
  reviewedCount:number
  onResult:(f?:FilterJump)=>void
  onReport:()=>void
  onFlow:()=>void
  onMind:(file?:string)=>void
  onFile:(path:string)=>void
  onAI:(action:string)=>void
}

const SEV_ORDER=['Critical','High','Error','Medium','Low','Warning','Info','Unrated'] as const
const SEV_COLORS:Record<string,string>={
  Critical:'#881337',
  High:'#c2410c',
  Error:'#dc2626',
  Medium:'#d97706',
  Low:'#0d9488',
  Warning:'#ca8a04',
  Info:'#2563eb',
  Unrated:'#64748b',
}
const LANG_COLORS=['#0f172a','#2563eb','#059669','#d97706','#7c3aed','#0891b2','#64748b']
const RULE_HINTS:Record<string,string>={
  F401:'Unused import — remove after verifying side effects.',
  F821:'Name used before definition or import.',
  'no-debugger':'Debugger statement left in production code.',
  'no-unused-vars':'Declared variable is never referenced.',
  B101:'Assertions can be stripped with python -O.',
  'github-pat':'Possible exposed GitHub token — verify privately.',
  'redundant-branch':'Both branches return the exact same value.',
  'redundant-js-branch':'Both branches return the exact same value.',
}

function gradeFor(score:number,partial:boolean,secrets:number){
  if(partial)return {letter:'—',color:'#64748b',label:'Partial scan'}
  if(secrets>0)return {letter:'D',color:'#881337',label:'Secret flagged'}
  if(score>=90)return {letter:'A',color:'#047857',label:'Excellent'}
  if(score>=75)return {letter:'B',color:'#0f766e',label:'Healthy'}
  if(score>=55)return {letter:'C',color:'#b45309',label:'Needs attention'}
  if(score>=35)return {letter:'D',color:'#c2410c',label:'Action required'}
  return {letter:'E',color:'#b91c1c',label:'Critical'}
}

function useCountUp(target:number,duration=520){
  const [val,set]=useState(0)
  useEffect(()=>{
    const still=document.documentElement.classList.contains('still')||matchMedia('(prefers-reduced-motion: reduce)').matches
    if(still||target===0){set(target);return}
    let raf=0
    const start=performance.now()
    const tick=(now:number)=>{
      const p=Math.min(1,(now-start)/duration)
      set(Math.round(target*(1-Math.pow(1-p,3))))
      if(p<1)raf=requestAnimationFrame(tick)
    }
    raf=requestAnimationFrame(tick)
    return ()=>cancelAnimationFrame(raf)
  },[target,duration])
  return val
}

function sevRank(sev:string,tool:string){
  if(tool==='Gitleaks')return 0
  const idx=SEV_ORDER.indexOf(sev as typeof SEV_ORDER[number])
  return idx<0?9:idx+1
}

function moveSpot(e:React.MouseEvent<HTMLElement>){
  const rect=e.currentTarget.getBoundingClientRect()
  e.currentTarget.style.setProperty('--mx',`${e.clientX-rect.left}px`)
  e.currentTarget.style.setProperty('--my',`${e.clientY-rect.top}px`)
}

export function ProjectOverview({gate,onSecurity,name,result:r,reviewedCount,onResult,onReport,onFlow,onMind,onFile,onAI}:Props){
  const [ready,setReady]=useState(false)
  const [tab,setTab]=useState<'priority'|'hotspots'|'rules'>('priority')
  const [category,setCategory]=useState('All')
  const [hoverSev,setHoverSev]=useState<string|null>(null)
  const [hoverCell,setHoverCell]=useState<{path:string,count:number,top:string,color:string}|null>(null)
  const [hoverLang,setHoverLang]=useState<string|null>(null)
  useEffect(()=>{const id=requestAnimationFrame(()=>setReady(true));return ()=>cancelAnimationFrame(id)},[])

  const files=useMemo(()=>r.fileList??[...new Set([...r.findings.map(f=>f.file),...(r.excluded??[]).map(x=>x.file)])],[r])
  const scannableFiles=useMemo(()=>{
    const excl=new Set((r.excluded??[]).map(x=>x.file))
    return files.filter(p=>!excl.has(p))
  },[files,r.excluded])

  const categories=useMemo(()=>['All',...new Set(r.findings.map(f=>f.category))],[r.findings])
  const filtered=useMemo(()=>category==='All'?r.findings:r.findings.filter(f=>f.category===category),[r.findings,category])

  const lintFindings=useMemo(()=>r.findings.filter(f=>f.tool==='Ruff'||f.tool==='ESLint'),[r.findings])
  const cleanFiles=Math.max(0,r.scanned-new Set(lintFindings.map(f=>f.file)).size)
  const score=!r.partial&&r.scanned>0?Math.round((100*cleanFiles)/r.scanned):0
  const secretsCount=r.findings.filter(f=>f.tool==='Gitleaks').length
  const priorityCount=r.findings.filter(f=>['Critical','High','Error'].includes(f.severity)||f.tool==='Gitleaks').length
  const nonSecretPriority=Math.max(0,priorityCount-secretsCount)
  const advisoryCount=r.findings.filter(f=>['Medium','Low','Warning','Info','Unrated'].includes(f.severity)&&f.tool!=='Gitleaks').length
  const affectedFiles=useMemo(()=>new Set(r.findings.map(f=>f.file)).size,[r.findings])
  const grade=gradeFor(score,r.partial,secretsCount)
  const gateState=gate==='Passed'?'Available':gate==='Incomplete'||gate==='Checking'?'Checking':'Offline'

  const animScore=useCountUp(score)
  const animTotal=useCountUp(r.findings.length)
  const animPriority=useCountUp(priorityCount)
  const animSecrets=useCountUp(secretsCount)
  const animClean=useCountUp(cleanFiles)

  // OSV & OWASP live telemetry
  const inv=r.inventory
  const pkgTotal=inv?.packages.length??0
  const osvChecked=r.osv?.length??0
  const osvMatches=(r.osv??[]).filter(x=>x.ids.length>0).length
  const osvPct=pkgTotal?Math.round((100*osvChecked)/pkgTotal):0
  const owaspDone=r.owasp?.length??0
  const owaspIssues=Array.from({length:10},(_,i)=>r.assessments?.[i]?.state==='Issue found')

  // Attention tone for header accent rule
  const attentionTone=r.partial?'warn':secretsCount>0?'secret':nonSecretPriority>0?'danger':'ok'

  // Risk Map (LEFT column)
  const mapCells=useMemo(()=>{
    const byFile=new Map<string,{count:number,best:number,top:string}>()
    for(const f of r.findings){
      const label=f.tool==='Gitleaks'?'Secret':f.severity
      const rk=sevRank(f.severity,f.tool)
      const cur=byFile.get(f.file)
      if(!cur)byFile.set(f.file,{count:1,best:rk,top:label})
      else{cur.count+=1;if(rk<cur.best){cur.best=rk;cur.top=label}}
    }
    return [...new Set([...scannableFiles,...byFile.keys()])]
      .sort((a,b)=>(byFile.get(a)?.best??99)-(byFile.get(b)?.best??99)||a.localeCompare(b))
      .slice(0,120)
      .map(path=>{
        const info=byFile.get(path)
        if(!info)return {path,count:0,top:'Clean',color:'#10b981'}
        return {path,count:info.count,top:info.top,color:info.top==='Secret'?'#881337':SEV_COLORS[info.top]||'#64748b'}
      })
  },[scannableFiles,r.findings])

  // Severity Mix (BELOW Risk Map on LEFT column)
  const sevList=useMemo(()=>{
    const map:Record<string,number>={}
    for(const f of r.findings){
      const k=f.tool==='Gitleaks'?'Secret':f.severity
      map[k]=(map[k]||0)+1
    }
    const order=['Secret',...SEV_ORDER]
    return order.filter(k=>(map[k]||0)>0).map(k=>({
      label:k,count:map[k],
      color:k==='Secret'?'#881337':SEV_COLORS[k]||'#64748b',
      pct:r.findings.length?Math.round(100*map[k]/r.findings.length):0,
    }))
  },[r.findings])

  // Files by Risk (RIGHT column, directly beside Risk Map!)
  const riskFiles=useMemo(()=>{
    const map=new Map<string,{path:string,count:number,best:number,top:string,bySev:Record<string,number>}>()
    for(const f of r.findings){
      const label=f.tool==='Gitleaks'?'Secret':f.severity
      const rk=sevRank(f.severity,f.tool)
      const cur=map.get(f.file)??{path:f.file,count:0,best:rk,top:label,bySev:{}}
      cur.count+=1
      cur.bySev[label]=(cur.bySev[label]||0)+1
      if(rk<cur.best){cur.best=rk;cur.top=label}
      map.set(f.file,cur)
    }
    return [...map.values()].sort((a,b)=>a.best-b.best||b.count-a.count).slice(0,9)
  },[r.findings])
  const maxRisk=Math.max(1,...riskFiles.map(x=>x.count))

  // Actionable Findings Table
  const priorityRows=useMemo(()=>{
    const map=new Map<string,{tool:string,rule:string,sev:string,files:Set<string>,lines:number[],count:number,msg:string}>()
    for(const f of filtered){
      if(!(['Critical','High','Error'].includes(f.severity)||f.tool==='Gitleaks'))continue
      const k=f.tool+'::'+f.rule
      const cur=map.get(k)??{tool:f.tool,rule:f.rule,sev:f.tool==='Gitleaks'?'Secret':f.severity,files:new Set<string>(),lines:[],count:0,msg:RULE_HINTS[f.rule]||f.message}
      cur.files.add(f.file);if(f.line)cur.lines.push(f.line);cur.count+=1
      map.set(k,cur)
    }
    const ord:Record<string,number>={Secret:0,Critical:1,High:2,Error:3}
    return [...map.values()].sort((a,b)=>(ord[a.sev]??9)-(ord[b.sev]??9)||b.count-a.count).slice(0,8)
  },[filtered])

  const hotspotRows=useMemo(()=>{
    const map=new Map<string,{path:string,count:number,best:number,top:string,tools:Set<string>}>()
    for(const f of filtered){
      const label=f.tool==='Gitleaks'?'Secret':f.severity
      const rk=sevRank(f.severity,f.tool)
      const cur=map.get(f.file)??{path:f.file,count:0,best:rk,top:label,tools:new Set<string>()}
      cur.count+=1;cur.tools.add(f.tool);if(rk<cur.best){cur.best=rk;cur.top=label}
      map.set(f.file,cur)
    }
    return [...map.values()].sort((a,b)=>a.best-b.best||b.count-a.count).slice(0,8)
  },[filtered])

  const ruleRows=useMemo(()=>{
    const map=new Map<string,{tool:string,rule:string,sev:string,files:Set<string>,count:number}>()
    for(const f of filtered){
      const k=f.tool+'::'+f.rule
      const cur=map.get(k)??{tool:f.tool,rule:f.rule,sev:f.tool==='Gitleaks'?'Secret':f.severity,files:new Set<string>(),count:0}
      cur.files.add(f.file);cur.count+=1;map.set(k,cur)
    }
    return [...map.values()].sort((a,b)=>b.count-a.count).slice(0,8)
  },[filtered])

  const toolRows=useMemo(()=>Object.entries(r.counts).map(([tool,[checked,eligible]])=>({
    tool,checked,eligible,
    hits:r.findings.filter(f=>f.tool===tool).length,
    error:r.errors?.[tool],
  })),[r])
  const maxToolHits=Math.max(1,...toolRows.map(t=>t.hits))
  const langs=useMemo(()=>Object.entries(r.languages||{}).sort((a,b)=>b[1]-a[1]),[r.languages])
  const langTotal=Math.max(1,langs.reduce((s,[,n])=>s+n,0))
  const techTags=useMemo(()=>{
    const set=new Set<string>()
    for(const tags of Object.values(r.technologies??{}))for(const t of tags)set.add(t)
    return [...set].sort().slice(0,10)
  },[r.technologies])
  const areaList=useMemo(()=>{
    const map=new Map<string,{files:number,findings:number}>()
    for(const path of files){const a=area(path,r);const cur=map.get(a)??{files:0,findings:0};cur.files+=1;map.set(a,cur)}
    for(const f of r.findings){const a=area(f.file,r);const cur=map.get(a)??{files:0,findings:0};cur.findings+=1;map.set(a,cur)}
    return [...map.entries()].sort((a,b)=>b[1].findings-a[1].findings||b[1].files-a[1].files).slice(0,4)
  },[files,r])
  const depNotices=useMemo(()=>(r.dependencies??[]).reduce((s,d)=>s+d.total,0),[r.dependencies])

  const ringR=16,ringC=2*Math.PI*ringR
  const ringOff=ready&&!r.partial&&r.scanned>0?ringC*(1-score/100):ringC

  return <div className="po-canvas">
    {/* Open Swiss / Editorial Minimalist Header */}
    <header className="po-head po-in" style={{animationDelay:'0ms'}}>
      <div className="po-head-top">
        <div className="po-head-left">
          <div className="po-eyebrow">
            <span>Project Overview</span>
            {r.completedAt&&<><span>·</span><span>{new Date(r.completedAt).toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'})}</span></>}
          </div>
          <h2 className="po-title truncate">{cleanName(name)}</h2>
        </div>

        {/* Top-right Editorial Status Cluster — NO pills */}
        <div className="po-status-cluster" aria-label="Project health and gate status">
          <div className="po-status-item">
            <span>Health Grade</span>
            <strong style={{color:grade.color}}><b>{grade.letter}</b>{grade.label}</strong>
          </div>
          <span className="po-status-div" aria-hidden="true"/>
          <div className="po-status-item" data-state={gateState}>
            <span>Quality Gate</span>
            <strong><i className="po-status-dot"/>{gate}</strong>
          </div>
        </div>
      </div>

      <div className="po-head-bar">
        <div className="po-attention" data-tone={attentionTone}>
          {r.partial?<span className="po-att-stat"><b>Partial</b> scan coverage — review failed scanners first</span>:
            !r.findings.length?<span className="po-att-stat"><b>0</b> findings — spotless run across {r.scanned} linted files</span>:<>
              {secretsCount>0&&<><span className="po-att-stat"><b style={{color:'#881337'}}>{secretsCount}</b> possible {secretsCount===1?'secret':'secrets'}</span><span className="po-att-sep" aria-hidden="true"/></>}
              <span className="po-att-stat"><b style={{color:nonSecretPriority?'#b91c1c':'#047857'}}>{nonSecretPriority}</b> priority {nonSecretPriority===1?'issue':'issues'}</span>
              <span className="po-att-sep" aria-hidden="true"/>
              <span className="po-att-stat"><b>{affectedFiles}</b> {affectedFiles===1?'file':'files'} need attention</span>
            </>}
          <span className="po-att-meta">{r.scanned}/{r.files} linted &nbsp;/&nbsp; {r.skipped} skipped &nbsp;/&nbsp; {files.length} files &nbsp;/&nbsp; {reviewedCount} AI reviewed</span>
        </div>

        <div className="po-head-actions">
          <button className="chip icon-trigger text-sm" onClick={()=>onAI('AI summary')}><Sparkles size={14} className="ico-sparkle"/>AI Summary</button>
          <button className="chip icon-trigger text-sm" onClick={onReport}><FileChartColumn size={14}/>Report</button>
          <button className="primary icon-trigger text-sm" onClick={()=>onResult()}><LayoutList size={14}/>Review findings <ArrowRight size={14} className="ico-right"/></button>
        </div>
      </div>
    </header>

    {r.partial&&<div role="alert" className="text-sm po-in">
      {Object.entries(r.errors||{}).map(([tool,reason])=><p key={tool}><b>{tool}</b> · {reason}</p>)}
    </div>}

    {/* Tier 1: Unified Metric Band with live tonal animations */}
    <section className="po-band po-in" style={{animationDelay:'40ms'}} aria-label="Key scan metrics">
      <button className="po-metric" data-tone="health" onClick={()=>onResult({level:'Clean'})}>
        <span className="po-metric-bg" aria-hidden="true"/>
        <span className="po-metric-label">Health score</span>
        <div className="po-metric-val">
          <strong style={{color:grade.color}}>{r.partial||!r.scanned?'—':animScore+'%'}</strong>
          <svg viewBox="0 0 42 42" className="po-micro-ring" aria-hidden="true">
            <circle cx="21" cy="21" r={ringR} stroke="#e2e8f0"/>
            <circle cx="21" cy="21" r={ringR} className="po-micro-fg" stroke={grade.color} strokeDasharray={ringC} strokeDashoffset={ringOff}/>
          </svg>
        </div>
        <small>{grade.label} · {cleanFiles}/{r.scanned} clean</small>
      </button>
      <button className="po-metric" onClick={()=>onResult()}>
        <span className="po-metric-label">Total findings<LayoutList size={13}/></span>
        <strong>{animTotal}</strong>
        <small>{affectedFiles} {affectedFiles===1?'file':'files'} impacted</small>
      </button>
      <button className="po-metric" data-tone={priorityCount>0?'danger':'ok'} onClick={()=>onResult({level:'Priority'})}>
        <span className="po-metric-bg" aria-hidden="true"/>
        <span className="po-metric-label">Priority issues<ShieldAlert size={13}/></span>
        <strong>{animPriority}</strong>
        <small>{priorityCount?'Critical, High & Error':'No urgent issues'}</small>
      </button>
      <button className="po-metric" data-tone={secretsCount>0?'secret':'ok'} onClick={()=>onResult({tool:'Gitleaks'})}>
        <span className="po-metric-bg" aria-hidden="true"/>
        <span className="po-metric-label">Secrets<KeyRound size={13}/></span>
        <strong>{animSecrets}</strong>
        <small>{secretsCount?'Verify privately first':'None detected'}</small>
      </button>
      <button className="po-metric" data-tone="ok" onClick={()=>onResult({level:'Clean'})}>
        <span className="po-metric-bg" aria-hidden="true"/>
        <span className="po-metric-label">Clean files<CheckCircle2 size={13}/></span>
        <strong>{r.partial?'—':animClean}</strong>
        <small>of {r.scanned} linted files</small>
      </button>
    </section>

    {/* Prominent High-Visibility OSV Advisories & OWASP Top 10 Panels */}
    <section className="po-sec-grid po-in" style={{animationDelay:'80ms'}} aria-label="Security checks">
      <button className="po-sec-card icon-trigger" data-kind="osv" data-alert={osvMatches>0} onClick={()=>onSecurity('osv')}>
        <div className="po-sec-top">
          <span className="po-sec-ico"><Package size={20} className="ico-pop"/></span>
          <div className="min-w-0">
            <span className="po-sec-title">OSV Dependency Advisories</span>
            <span className="po-sec-sub">
              {!inv?'Rescan this ZIP to extract exact package versions.':inv.blocked?'Blocked until secret scanning completes.':pkgTotal?`${pkgTotal} exact versions found in manifests (${r.dependencies?.length||0} files)`:'No supported package manifests detected.'}
            </span>
          </div>
          <span className="po-sec-pill">
            {osvMatches>0?`${osvMatches} vulnerable`:osvChecked>0?`${osvChecked} checked`:pkgTotal?`${pkgTotal} ready`:'0 pkgs'}
          </span>
        </div>
        <div className="po-sec-bar">
          <i style={{width:ready?`${pkgTotal?(osvChecked?osvPct:100):0}%`:'0%',background:osvMatches>0?'#dc2626':osvChecked>0?'#059669':'#93c5fd'}}/>
        </div>
        <div className="po-sec-foot">
          <span>{osvMatches>0?'Review affected versions & upgrade':osvChecked>0?'No matches does not guarantee safety':depNotices?`${depNotices} local manifest notices`:'Checks run on demand via api.osv.dev'}</span>
          <strong>Open OSV <ArrowRight size={13} className="ico-right"/></strong>
        </div>
      </button>

      <button className="po-sec-card icon-trigger" data-kind="owasp" data-alert={owaspIssues.some(Boolean)} onClick={()=>onSecurity('owasp')}>
        <div className="po-sec-top">
          <span className="po-sec-ico"><ClipboardCheck size={20} className="ico-pop"/></span>
          <div className="min-w-0">
            <span className="po-sec-title">OWASP Top 10 (2025) Checklist</span>
            <span className="po-sec-sub">Manual security review across access control, crypto, injection &amp; config.</span>
          </div>
          <span className="po-sec-pill">{owaspDone} / 10</span>
        </div>
        <div className="po-sec-meter" aria-label={`${owaspDone} of 10 OWASP categories reviewed`}>
          {Array.from({length:10},(_,i)=>{
            const st=r.assessments?.[i]?.state
            return <span key={i} data-on={ready&&Boolean(st&&st!=='Not reviewed')} data-issue={st==='Issue found'} title={`A${String(i+1).padStart(2,'0')}: ${st||'Not reviewed'}`}/>
          })}
        </div>
        <div className="po-sec-foot">
          <span>{owaspIssues.filter(Boolean).length?`${owaspIssues.filter(Boolean).length} marked Issue found`:owaspDone===10?'All 10 categories assessed':`${10-owaspDone} categories remaining to review`}</span>
          <strong>Open OWASP <ArrowRight size={13} className="ico-right"/></strong>
        </div>
      </button>
    </section>

    {/* Main 2-Column Layout: LEFT = Risk Map + Severity Mix (below), RIGHT = Files by Risk + Start Here */}
    <section className="po-main-grid po-in" style={{animationDelay:'120ms'}}>
      {/* LEFT COLUMN */}
      <div className="po-col">
        <div className="po-fx-card po-map-card" onMouseMove={moveSpot}>
          <div className="po-section-head">
            <h3><Grid3x3 size={15}/>Risk map</h3>
            <span className="po-meta-note">{mapCells.length} files shown</span>
          </div>
          <p className="po-section-desc">Each square is one file colored by its highest finding severity. Hover to inspect or click to open source code.</p>
          <div className="po-map-legend">
            <span><i style={{background:'#10b981'}}/>Clean</span>
            <span><i style={{background:'#2563eb'}}/>Info</span>
            <span><i style={{background:'#d97706'}}/>Med/Warn</span>
            <span><i style={{background:'#dc2626'}}/>Error</span>
            <span><i style={{background:'#881337'}}/>Secret</span>
          </div>
          {!mapCells.length?<p className="text-sm text-slate-500 py-4">No file inventory available. Rescan this ZIP to populate the risk map.</p>:
          <div className="po-map-grid" role="list" aria-label="File risk map">
            {mapCells.map((c,i)=><button
              key={c.path}
              type="button"
              className="po-map-cell"
              data-dim={hoverSev!==null&&c.top!==hoverSev}
              style={{background:c.color,opacity:c.count===0?0.78:1,animationDelay:Math.min(i*8,300)+'ms'}}
              aria-label={`${c.path}: ${c.count} findings (${c.top})`}
              onMouseEnter={()=>setHoverCell(c)}
              onMouseLeave={()=>setHoverCell(null)}
              onClick={()=>onFile(c.path)}
            />)}
          </div>}
          <div className="po-map-foot">
            {hoverCell?<>
              <b title={hoverCell.path}>{hoverCell.path}</b>
              <span style={{color:hoverCell.color,fontWeight:700}} className="shrink-0">{hoverCell.top} · {hoverCell.count} {hoverCell.count===1?'finding':'findings'}</span>
            </>:<span className="text-slate-500">Hover any square to see file name &amp; severity · Click to open code</span>}
          </div>
        </div>

        {/* Severity Mix — directly BELOW Risk Map */}
        <div className="po-fx-card" onMouseMove={moveSpot}>
          <div className="po-section-head">
            <h3><ShieldCheck size={15}/>Severity mix</h3>
            <span className="po-meta-note">{r.findings.length} total findings</span>
          </div>
          <p className="po-section-desc">Hover any severity to highlight matching files in the Risk map above. Click to filter findings.</p>
          {!sevList.length?<p className="text-sm text-emerald-700 inline-flex items-center gap-2 py-3"><CheckCircle2 size={16}/>Zero severity findings reported.</p>:<>
            <div className="po-sev-bar">
              {sevList.map((s,i)=><button key={s.label} type="button" className="po-sev-seg"
                style={{width:ready?`${Math.max(2,100*s.count/r.findings.length)}%`:'0%',background:s.color,opacity:hoverSev&&hoverSev!==s.label?0.25:1,transitionDelay:i*40+'ms'}}
                title={`${s.label}: ${s.count} (${s.pct}%)`}
                onMouseEnter={()=>setHoverSev(s.label)} onMouseLeave={()=>setHoverSev(null)}
                onClick={()=>onResult(s.label==='Secret'?{tool:'Gitleaks'}:{level:s.label})}/>)}
            </div>
            <div className="po-sev-rows">
              {sevList.map(s=><button key={s.label} className="po-sev-row" data-active={hoverSev===s.label}
                onMouseEnter={()=>setHoverSev(s.label)} onMouseLeave={()=>setHoverSev(null)}
                onClick={()=>onResult(s.label==='Secret'?{tool:'Gitleaks'}:{level:s.label})}>
                <i className="po-dot" style={{background:s.color}}/>
                <span className="text-[13px] font-semibold text-slate-900">{s.label}</span>
                <span className="po-risk-track"><span className="po-risk-seg" style={{width:ready?`${Math.max(2,s.pct)}%`:'0%',background:s.color}}/></span>
                <b className="text-[13px] text-right tabular-nums text-slate-900">{s.count}</b>
                <small className="text-xs text-right tabular-nums text-slate-500">{s.pct}%</small>
              </button>)}
            </div>
          </>}
        </div>
      </div>

      {/* RIGHT COLUMN */}
      <div className="po-col">
        {/* Files by Risk — directly RIGHT of Risk Map */}
        <div className="po-fx-card po-risk-card" onMouseMove={moveSpot}>
          <div className="po-section-head">
            <h3><FileCode2 size={15}/>Files by risk</h3>
            <span className="po-meta-note">Top {riskFiles.length} affected</span>
          </div>
          <p className="po-section-desc">Files ranked by highest severity and finding count. Click any file to inspect its code.</p>
          {!riskFiles.length?<p className="text-sm text-emerald-700 inline-flex items-center gap-2 py-6"><CheckCircle2 size={16}/>Every scanned file is clean.</p>:
          <div className="po-risk-list">
            {riskFiles.map((item,i)=><button key={item.path} className="po-risk-row" onClick={()=>onFile(item.path)}>
              <span className="po-risk-file" title={item.path}>{item.path}</span>
              <span className="po-risk-track">
                {Object.entries(item.bySev).map(([sev,n])=><span key={sev} className="po-risk-seg" style={{
                  width:ready?`${Math.max(5,(100*n)/maxRisk)}%`:'0%',
                  background:sev==='Secret'?'#881337':SEV_COLORS[sev]||'#64748b',
                  transitionDelay:i*40+'ms',
                }}/>)}
              </span>
              <span className="po-risk-sev" style={{color:item.top==='Secret'?'#881337':SEV_COLORS[item.top]||'#64748b'}}>{item.top}</span>
              <span className="po-risk-count">{item.count}</span>
            </button>)}
          </div>}
        </div>

        {/* Start Here Triage */}
        <div className="po-fx-card" onMouseMove={moveSpot}>
          <div className="po-section-head">
            <h3><AlertTriangle size={15} className={priorityCount?'text-red-600':'text-slate-500'}/>Start here</h3>
            <span className="po-meta-note">Recommended order</span>
          </div>
          <div className="po-triage">
            <button className="po-trow" data-urgent={secretsCount>0} onClick={()=>onResult({tool:'Gitleaks'})}>
              <span className="po-tnum">01</span>
              <span className="min-w-0 flex-1"><b>Verify secrets privately</b><small>{secretsCount?'Possible exposed tokens — never paste into AI':'No possible secrets flagged'}</small></span>
              <span className="po-tcount">{secretsCount}</span>
            </button>
            <button className="po-trow" data-urgent={nonSecretPriority>0} onClick={()=>onResult({level:'Errors'})}>
              <span className="po-tnum">02</span>
              <span className="min-w-0 flex-1"><b>Resolve priority errors</b><small>{nonSecretPriority?'Critical, High & Error rules to fix first':'No priority errors remaining'}</small></span>
              <span className="po-tcount">{nonSecretPriority}</span>
            </button>
            <button className="po-trow" data-urgent={false} onClick={()=>onResult({level:'Advisories'})}>
              <span className="po-tnum">03</span>
              <span className="min-w-0 flex-1"><b>Review advisories</b><small>Medium, Low, Warning &amp; Info suggestions</small></span>
              <span className="po-tcount">{advisoryCount}</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    {/* Actionable Findings Table */}
    <section className="po-fx-card po-in" style={{animationDelay:'160ms'}} onMouseMove={moveSpot} aria-label="Actionable findings">
      <div className="po-section-head">
        <div className="po-seg" role="group" aria-label="Table view">
          <button aria-pressed={tab==='priority'} onClick={()=>setTab('priority')}>Priority ({priorityRows.length})</button>
          <button aria-pressed={tab==='hotspots'} onClick={()=>setTab('hotspots')}>Hotspots ({hotspotRows.length})</button>
          <button aria-pressed={tab==='rules'} onClick={()=>setTab('rules')}>Top rules ({ruleRows.length})</button>
        </div>
        <select className="po-select" aria-label="Filter by category" value={category} onChange={e=>setCategory(e.target.value)}>
          {categories.map(c=><option key={c} value={c}>{c==='All'?'All categories':c}</option>)}
        </select>
      </div>

      {tab==='priority'&&(!priorityRows.length
        ?<p className="text-sm text-emerald-700 inline-flex items-center gap-2 py-4"><CheckCircle2 size={16}/>No critical, high, error, or secret findings in this filter.</p>
        :<div key="t-p" className="po-table po-in">
          {priorityRows.map(g=>{
            const sample=[...g.files][0]
            const loc=g.files.size===1?`${sample}${g.lines[0]?':'+g.lines[0]:''}`:`${sample} +${g.files.size-1} more`
            const color=g.sev==='Secret'?'#881337':SEV_COLORS[g.sev]||'#64748b'
            return <button key={g.tool+g.rule} className="po-row" onClick={()=>onResult({tool:g.tool,query:g.rule})}>
              <span className="po-badge"><i className="po-dot" style={{background:color}}/>{g.sev}</span>
              <span className="min-w-0">
                <span className="po-row-title block">{g.tool} / {g.rule}</span>
                <span className="po-row-sub block">{g.msg}</span>
              </span>
              <span className="po-row-loc" title={loc}>{loc}</span>
              <span className="po-row-num">{g.count}</span>
              <ArrowRight size={14} className="po-row-arrow"/>
            </button>
          })}
        </div>)}

      {tab==='hotspots'&&(!hotspotRows.length
        ?<p className="text-sm text-slate-500 py-4">Every file is clean in this filter.</p>
        :<div key="t-h" className="po-table po-in">
          {hotspotRows.map(h=>{
            const color=h.top==='Secret'?'#881337':SEV_COLORS[h.top]||'#64748b'
            return <button key={h.path} className="po-row" onClick={()=>onFile(h.path)}>
              <span className="po-badge"><i className="po-dot" style={{background:color}}/>{h.top}</span>
              <span className="po-row-loc font-semibold text-slate-900" title={h.path}>{h.path}</span>
              <span className="po-row-sub">{[...h.tools].join(', ')}</span>
              <span className="po-row-num">{h.count}</span>
              <ArrowRight size={14} className="po-row-arrow"/>
            </button>
          })}
        </div>)}

      {tab==='rules'&&(!ruleRows.length
        ?<p className="text-sm text-slate-500 py-4">No rules triggered in this filter.</p>
        :<div key="t-r" className="po-table po-in">
          {ruleRows.map(x=>{
            const color=x.sev==='Secret'?'#881337':SEV_COLORS[x.sev]||'#64748b'
            return <button key={x.tool+x.rule} className="po-row" onClick={()=>onResult({tool:x.tool,query:x.rule})}>
              <span className="po-badge"><i className="po-dot" style={{background:color}}/>{x.sev}</span>
              <span className="po-row-title">{x.tool} / {x.rule}</span>
              <span className="po-row-sub">{x.files.size} {x.files.size===1?'file':'files'}</span>
              <span className="po-row-num">{x.count}</span>
              <ArrowRight size={14} className="po-row-arrow"/>
            </button>
          })}
        </div>)}
    </section>

    {/* Footer 3-Column Clear Cards */}
    <footer className="po-footer po-in" style={{animationDelay:'200ms'}}>
      <div className="po-fx-card">
        <div className="po-section-head">
          <h3>Scanners</h3>
          <span className="po-meta-note">{toolRows.filter(t=>!t.error).length}/{toolRows.length} healthy</span>
        </div>
        <div>
          {toolRows.map((t,i)=><button key={t.tool} className="po-fline" onClick={()=>onResult({tool:t.tool})}>
            <b>{t.tool}</b>
            <span className="po-risk-track"><span className="po-risk-seg" style={{width:ready?`${t.hits?Math.max(4,100*t.hits/maxToolHits):0}%`:'0%',background:t.error?'#d97706':'#0f172a',transitionDelay:i*40+'ms'}}/></span>
            <span>{t.checked}/{t.eligible} · <b>{t.hits}</b></span>
          </button>)}
        </div>
      </div>

      <div className="po-fx-card">
        <div className="po-section-head">
          <h3>Languages &amp; stack</h3>
          <span className="po-meta-note">{hoverLang?`${hoverLang} · ${r.languages[hoverLang]}`:`${langTotal} files`}</span>
        </div>
        {techTags.length>0&&<div className="po-tags">{techTags.map(t=><span key={t} className="po-tag">{t}</span>)}</div>}
        {langs.length>0&&<>
          <div className="po-lang-bar">
            {langs.map(([lang,n],i)=><div key={lang} className="po-lang-seg"
              style={{width:ready?`${Math.max(2,100*n/langTotal)}%`:'0%',background:LANG_COLORS[i%LANG_COLORS.length],opacity:hoverLang&&hoverLang!==lang?0.25:1}}
              onMouseEnter={()=>setHoverLang(lang)} onMouseLeave={()=>setHoverLang(null)}/>)}
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-1.5 text-xs mt-2">
            {langs.map(([lang,n],i)=><span key={lang} className="inline-flex items-center gap-1.5 cursor-default"
              onMouseEnter={()=>setHoverLang(lang)} onMouseLeave={()=>setHoverLang(null)}>
              <i className="po-dot" style={{background:LANG_COLORS[i%LANG_COLORS.length]}}/>
              <span className="text-slate-800 font-semibold">{lang}</span>
              <span className="text-slate-500 tabular-nums">{Math.round(100*n/langTotal)}%</span>
            </span>)}
          </div>
        </>}
      </div>

      <div className="po-fx-card">
        <div className="po-section-head">
          <h3><Layers size={14}/>Structure</h3>
          <span className="po-meta-note">{areaList.length} sections</span>
        </div>
        <div>
          {areaList.map(([label,info])=><button key={label} className="po-sline" onClick={onFlow}>
            <b>{label}</b>
            <span>{info.files} files · {info.findings} hits</span>
          </button>)}
          <button className="po-sline" onClick={()=>onMind()}>
            <b>Data Flow graph</b>
            <span className="inline-flex items-center gap-1">{r.graph?.edges?.length||0} links <ArrowUpRight size={12}/></span>
          </button>
        </div>
      </div>
    </footer>
  </div>
}
