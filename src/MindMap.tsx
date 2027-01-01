import {useRef,useState} from 'react'
import {ArrowLeft,ArrowRight,FileCode2,Minus,Plus,Maximize2} from 'lucide-react'
import type {Result} from './ScanCard'
export type Graph={edges:{source:string,target:string,line:number,kind:string}[],skipped:string[],limited:boolean}
export function MindMap({result,list,initial,choose}:{result:Result,list:string[],initial:string,choose:(file:string)=>void}){
  const graph=result.graph
  const edges=graph?.edges??[]
  const incoming=new Map<string,number>(),outgoing=new Map<string,number>()
  for(const e of edges){
    incoming.set(e.target,(incoming.get(e.target)||0)+1)
    outgoing.set(e.source,(outgoing.get(e.source)||0)+1)
  }
  const rank=(file:string)=>(incoming.has(file)?0:10000)+(outgoing.get(file)??0)
  const start=[...outgoing.keys()].sort((a,b)=>rank(b)-rank(a))[0]||list[0]
  const [trail,set]=useState<string[]>([])
  const current=trail.at(-1)||initial||start
  const [zoom,scale]=useState(1)
  const board=useRef<HTMLDivElement>(null)
  const drag=useRef<number[]|undefined>(undefined)
  function focus(file:string){
    if(file!==current)set([...trail,file])
    board.current?.scrollTo(0,0)
  }
  function node(path:string,line?:string){
    const count=result.findings.filter(f=>f.file===path).length
    return <><FileCode2 size={18}/><strong title={path}>{path.split('/').pop()}</strong>
      <small>{path.includes('/')?path.slice(0,path.lastIndexOf('/')):'Project root'}</small>
      <small>{line}{count?' · '+count+' flagged':''}</small></>
  }
  function branch(left:boolean){
    const links=edges.filter(e=>left?e.target===current:e.source===current)
    return <div className={left?'incoming':'outgoing'}>
      <h3>{left?'Used by':'References'} ({links.length})</h3>
      {!links.length&&<p>No local links detected</p>}
      {links.map(e=>{
        const path=left?e.source:e.target
        return <div className="mind-link" key={path}><ArrowRight size={17}/><button onClick={()=>focus(path)}>{node(path,e.kind+' · Line '+e.line)}</button></div>
      })}
    </div>
  }
  return <div className="mind">
    <h2 className="text-2xl font-semibold tracking-tight">Mind Map</h2>
    <p className="my-2 text-sm text-stone-600">{edges.length} local links · Arrows follow imports and HTML references. Select a file to follow its connections.</p>
    {!graph?<p>Rescan this ZIP to generate its map.</p>:<>
      {(graph.skipped.length>0||graph.limited)&&<p>Partial map · {graph.skipped.length} files may have missing links.</p>}
      <div className="flex flex-wrap gap-2 items-center my-4">
        <button className="chip icon-trigger" aria-label="Previous file" disabled={!trail.length} onClick={()=>set(trail.slice(0,-1))}><ArrowLeft size={15} className="ico-left"/></button>
        <select className="chip min-w-0 flex-1 max-w-full" aria-label="Focus file" value={current} onChange={e=>focus(e.target.value)}>
          {list.map(path=><option key={path} value={path}>{path} ({(incoming.get(path)||0)+(outgoing.get(path)||0)})</option>)}
        </select>
        <div className="inline-flex items-center gap-1 bg-white border border-[var(--line)] rounded-xl p-1">
          <button className="p-1.5 rounded-lg hover:bg-[var(--wash)] disabled:opacity-40" aria-label="Zoom out" disabled={zoom<=.5} onClick={()=>scale(zoom-.25)}><Minus size={14}/></button>
          <span className="text-xs font-semibold tabular-nums min-w-[44px] text-center">{Math.round(zoom*100)}%</span>
          <button className="p-1.5 rounded-lg hover:bg-[var(--wash)] disabled:opacity-40" aria-label="Zoom in" disabled={zoom>=2} onClick={()=>scale(zoom+.25)}><Plus size={14}/></button>
          <button className="p-1.5 rounded-lg hover:bg-[var(--wash)]" aria-label="Reset zoom" onClick={()=>scale(1)}><Maximize2 size={14}/></button>
        </div>
      </div>
      <div ref={board} className="architecture mind-board" tabIndex={0} onPointerDown={e=>{
        if(e.pointerType!=='mouse'||(e.target as Element).closest('button'))return
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current=[e.clientX+e.currentTarget.scrollLeft,e.clientY+e.currentTarget.scrollTop]
      }} onLostPointerCapture={()=>drag.current=undefined} onPointerMove={e=>{
        if(drag.current)e.currentTarget.scrollTo(drag.current[0]-e.clientX,drag.current[1]-e.clientY)
      }}>
        <div className="mind-canvas" key={current} style={{zoom}}>
          {branch(true)}
          <button className="mind-focus" onClick={()=>choose(current)}>{node(current,'Open file')}</button>
          {branch(false)}
        </div>
      </div>
      <p className="text-sm text-stone-600 mt-3">Static links only. Line numbers refer to the importing file. Aliases, external packages and runtime calls may be missing.</p>
    </>}
  </div>
}
