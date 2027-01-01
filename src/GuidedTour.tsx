import {useContext,useEffect,useRef,useState} from 'react'
import {ScanIdentity} from './Marks'
import type {Result} from './ScanCard'
import type {workflow} from './workflow'
import {Play,X,ArrowLeft,ArrowRight} from 'lucide-react'

type Position={file?:string,line?:number,tool?:string,level?:string,query?:string,category?:string,bucket?:string,onlyErr?:boolean}
export function lastReview(uid:string):Position|undefined{
  try{return JSON.parse(localStorage.getItem('cp.position.'+uid)||'null')||undefined}catch{return}
}
export function remember(uid:string,position:Position){
  if(uid)try{localStorage.setItem('cp.position.'+uid,JSON.stringify(position))}catch{}
}
export function GuidedTour({flow,list,result,visit}:{flow:ReturnType<typeof workflow>,list:string[],result:Result,visit:(path:string,line:number)=>void}){
  const uid=useContext(ScanIdentity)
  const ref=useRef<HTMLDialogElement>(null)
  const [start,pick]=useState(0)
  const [cursor,go]=useState(0)
  const [notes,write]=useState<Record<number,string>>(()=>{
    try{return JSON.parse(localStorage.getItem('cp.tour.'+uid)||'{}')??{}}catch{return {}}
  })
  const [failed,warn]=useState(false)
  const steps=flow.steps.length?flow.steps:list.flatMap((path,file)=>typeof result.sourceFiles?.[path]==='string'?[{file,line:1,name:path,kind:'File overview'}]:[])
  const seen=new Set<number>()
  const order:{id:number,via:string}[]=[]
  function walk(id:number,via:string){
    if(seen.has(id)||!steps[id])return
    seen.add(id)
    order.push({id,via})
    for(const link of flow.links)if(link.a===id)walk(link.b,steps[id].name+' - '+link.kind)
  }
  walk(start,'Starting point')
  steps.forEach((_,id)=>walk(id,'Separate section'))
  const current=order[cursor]
  if(!current)return <small>Rescan for a guided tour</small>
  const step=steps[current.id],path=list[step.file]
  const lines=result.sourceFiles?.[path]?.split(/\r?\n/)
  const offset=Math.max(0,step.line-5)
  return <>
    <button className="chip" onClick={()=>ref.current?.showModal()}><Play size={14}/>Guided Code Tour</button>
    <dialog ref={ref} aria-label="Guided Code Tour" className="m-auto rounded-2xl bg-white p-5 shadow-xl backdrop:bg-black/35 w-[700px] max-w-[94vw] max-h-[90dvh] overflow-auto">
      <header className="flex justify-between items-center gap-2"><h2 className="text-xl font-semibold">Guided Code Tour</h2><button aria-label="Close tour" onClick={()=>ref.current?.close()}><X size={18}/></button></header>
      <label className="flex gap-3 items-center text-sm my-4">Start at
        <select className="chip flex-1 min-w-0" value={start} onChange={e=>{pick(+e.target.value);go(0)}}>
          {steps.map((s,i)=><option value={i} key={i}>{s.name} · {list[s.file]}:{s.line}</option>)}
        </select>
      </label>
      <progress className="w-full h-1.5 accent-teal-700" value={cursor+1} max={order.length}/>
      <section key={current.id} className="rise-in py-3">
        <small className="text-teal-800">Step {cursor+1} of {order.length} · {step.kind} · {current.via}</small>
        <h3 className="font-semibold text-lg break-all">{step.name}</h3>
        <button className="text-sm underline break-all" onClick={()=>{ref.current?.close();visit(path,step.line)}}>{path} · Line {step.line}</button>
        <pre className="my-3 p-3 text-sm rounded-xl bg-stone-950 text-stone-200 overflow-auto">{lines?.slice(offset,step.line+4).map((line,i)=><span key={i} className={'block w-max min-w-full px-2 '+(offset+i+1===step.line?'bg-teal-800 text-white':'')}><span className="opacity-70 mr-4">{offset+i+1}</span>{line}</span>)}</pre>
        <textarea className="w-full rounded-xl p-3 border border-stone-200 text-sm" aria-label="Step note" placeholder="Add a note for this step (saved locally)" maxLength={800} value={notes[current.id]??''} onChange={e=>{
          const next={...notes,[current.id]:e.target.value}
          write(next)
          try{localStorage.setItem('cp.tour.'+uid,JSON.stringify(next));warn(false)}catch{warn(true)}
        }}/>
        <small>{failed?'Note could not be saved.':'Static walkthrough · Inferred links, not runtime order.'}</small>
      </section>
      <footer className="flex justify-between"><button className="chip disabled:opacity-40" disabled={!cursor} onClick={()=>go(cursor-1)}><ArrowLeft size={14}/>Previous</button>
        <button className="primary" onClick={()=>cursor+1<order.length?go(cursor+1):(ref.current?.close(),go(0))}>{cursor+1<order.length?'Next step':'Finish tour'}<ArrowRight size={14}/></button>
      </footer>
    </dialog>
  </>
}
