import {useMemo,useState} from 'react'
import type {Result} from './ScanCard'
import {workflow} from './workflow'

type Props={list:string[],result:Result,onFile:(path:string)=>void}

function arrowColor(kind:string){
  const k=kind.toLowerCase()
  if(k.includes('http'))return '#6366f1'
  if(k.startsWith('performs'))return '#059669'
  if(k.startsWith('binds')||k.startsWith('triggers'))return '#d97706'
  return '#334155'
}

export function SequenceDiagram({list,result,onFile}:Props){
  const [hoverRow,setHoverRow]=useState<number|null>(null)
  const data=useMemo(()=>{
    const flow=workflow(list,result)
    const edges=flow.links.slice(0,24)
    const participantIds:number[]=[]
    for(const l of edges){
      for(const stepIdx of [l.a,l.b]){
        const fileId=flow.steps[stepIdx].file
        if(!participantIds.includes(fileId)&&participantIds.length<7)participantIds.push(fileId)
      }
    }
    const fallbackEdges=!participantIds.length?(result.graph?.edges??[]).slice(0,18):[]
    if(!participantIds.length&&fallbackEdges.length){
      const names:string[]=[]
      for(const e of fallbackEdges){
        if(!names.includes(e.source)&&names.length<7)names.push(e.source)
        if(!names.includes(e.target)&&names.length<7)names.push(e.target)
      }
      const arrows=fallbackEdges
        .filter(e=>names.includes(e.source)&&names.includes(e.target))
        .map(e=>({from:names.indexOf(e.source),to:names.indexOf(e.target),label:`${e.kind} (L${e.line})`,kind:e.kind,dashed:false}))
      return {participants:names,arrows,mode:'imports' as const}
    }
    const participants=participantIds.map(id=>list[id])
    const arrows=edges
      .map(l=>{
        const from=participantIds.indexOf(flow.steps[l.a].file)
        const to=participantIds.indexOf(flow.steps[l.b].file)
        if(from<0||to<0)return null
        const targetName=flow.steps[l.b].name
        return {from,to,label:`${l.kind}: ${targetName} (L${l.line})`.slice(0,34),kind:l.kind,dashed:l.kind==='HTTP match'}
      })
      .filter((x):x is NonNullable<typeof x>=>Boolean(x))
    return {participants,arrows,mode:'workflow' as const}
  },[list,result])

  if(!data.participants.length||!data.arrows.length){
    return <div className="seq-card text-center py-10 text-sm text-stone-500">
      No call or import interactions detected to render a sequence diagram.
    </div>
  }

  const colW=182,rowH=50,topPad=78,sidePad=44
  const width=Math.max(580,sidePad*2+data.participants.length*colW)
  const height=topPad+data.arrows.length*rowH+48
  const centerX=(idx:number)=>sidePad+idx*colW+colW/2
  const markerColors=['#334155','#6366f1','#059669','#d97706']

  return <div className="seq-card">
    <div className="seq-head">
      <div>
        <h3>Sequence diagram ({data.mode==='workflow'?'static calls & HTTP':'local imports'})</h3>
        <p>Click any participant header to open that file. Hover a step to highlight the flow. Dashed arrows indicate matched HTTP routes.</p>
      </div>
      <span className="meta-pill text-xs tabular-nums">{data.participants.length} files · {data.arrows.length} steps</span>
    </div>
    <div className="seq-board">
      <svg width={width} height={height} role="img" aria-label="Sequence diagram of static code interactions">
        <defs>
          {markerColors.map(col=><marker key={col} id={'seq-arr-'+col.slice(1)} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto">
            <path d="M0 0.8L7 4L0 7.2Z" fill={col}/>
          </marker>)}
        </defs>

        {/* Lifelines */}
        {data.participants.map((path,i)=>{
          const x=centerX(i)
          const hi=hoverRow!==null&&(data.arrows[hoverRow].from===i||data.arrows[hoverRow].to===i)
          return <line key={'l-'+path} x1={x} y1={54} x2={x} y2={height-22} stroke={hi?'#171717':'#cbd5e1'} strokeWidth={hi?2:1.4} strokeDasharray="4 5"/>
        })}

        {/* Participant headers */}
        {data.participants.map((path,i)=>{
          const x=centerX(i)
          const base=path.split('/').pop()||path
          const label=base.length>19?base.slice(0,18)+'…':base
          const hi=hoverRow!==null&&(data.arrows[hoverRow].from===i||data.arrows[hoverRow].to===i)
          return <g key={'h-'+path} style={{cursor:'pointer',transition:'opacity .18s ease'}} opacity={hoverRow!==null&&!hi?.42:1} onClick={()=>onFile(path)}>
            <title>{path}</title>
            <rect x={x-76} y={12} width={152} height={40} rx={12} fill={hi?'#2563eb':'#171717'}/>
            <text x={x} y={36} textAnchor="middle" fill="#fff" fontSize="12" fontWeight="650" fontFamily="system-ui, sans-serif">{label}</text>
          </g>
        })}

        {/* Sequence arrows */}
        {data.arrows.map((a,idx)=>{
          const y=topPad+idx*rowH+18
          const x1=centerX(a.from),x2=centerX(a.to)
          const col=arrowColor(a.kind)
          const hi=hoverRow===idx
          const dim=hoverRow!==null&&!hi
          const d=a.from===a.to
            ?`M ${x1} ${y-8} H ${x1+42} V ${y+14} H ${x1+4}`
            :`M ${x1} ${y} H ${x2>x1?x2-5:x2+5}`
          const mid=a.from===a.to?x1+48:(x1+x2)/2
          const pillW=Math.min(240,a.label.length*6.3+18)
          return <g key={idx} opacity={dim?.22:1} style={{cursor:'pointer',transition:'opacity .18s ease'}} onMouseEnter={()=>setHoverRow(idx)} onMouseLeave={()=>setHoverRow(null)}>
            <rect x={10} y={y-22} width={width-20} height={38} rx={10} fill={hi?'rgba(37,99,235,.06)':'transparent'}/>
            <path d={d} fill="none" stroke={col} strokeOpacity={hi?1:.45} strokeWidth={hi?2.3:1.6} strokeDasharray={a.dashed?'6 4':undefined} markerEnd={`url(#seq-arr-${col.slice(1)})`}/>
            <path className="seq-arrow-line" d={d} fill="none" stroke={col} strokeOpacity={hi?1:.65} strokeWidth={hi?2.2:1.4} strokeDasharray="5 12"/>
            {hi&&<circle r="3.4" fill={col}><animateMotion dur="1.1s" repeatCount="indefinite" path={d}/></circle>}
            {a.from===a.to
              ?<text x={mid} y={y+7} fill="#0f172a" fontSize="11" fontWeight="600" fontFamily="system-ui, sans-serif">{a.label}</text>
              :<>
                <rect x={mid-pillW/2} y={y-19} width={pillW} height={17} rx={8} fill="#fff" stroke={hi?col:'#e2e8f0'} strokeWidth={hi?1.2:1}/>
                <text x={mid} y={y-7} textAnchor="middle" fill="#0f172a" fontSize="10.8" fontWeight="600" fontFamily="system-ui, sans-serif">{a.label}</text>
              </>}
          </g>
        })}
      </svg>
    </div>
  </div>
}
