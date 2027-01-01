import {useEffect,useState} from 'react'
import type {Result} from './ScanCard'
import type {GatePolicy} from './SettingsPages'

export function useQualityGate(r:Result){
  const [policy,set]=useState<GatePolicy>()
  const [failed,fail]=useState(false)
  useEffect(()=>{
    let request=0
    async function refresh(){
      const n=++request
      try{
        const res=await fetch('/api/quality-gate')
        if(!res.ok)throw Error()
        const data=await res.json()
        if(n===request){set(data);fail(false)}
      }catch{if(n===request){set(undefined);fail(true)}}
    }
    void refresh()
    window.addEventListener('gate-saved',refresh)
    window.addEventListener('focus',refresh)
    return ()=>{request++;window.removeEventListener('gate-saved',refresh);window.removeEventListener('focus',refresh)}
  },[])
  const count=(s:string)=>r.findings.filter(f=>f.severity===s).length
  const dirty=new Set(r.findings.filter(f=>['Ruff','ESLint'].includes(f.tool)).map(f=>f.file))
  const score=r.scanned?Math.round(100*Math.max(0,r.scanned-dirty.size)/r.scanned):0
  const blocked=policy&&((policy.blockOnSecrets&&r.findings.some(f=>f.tool==='Gitleaks'))||
    count('Critical')>policy.maxCritical||count('High')>policy.maxHigh||
    count('Error')>policy.maxErrors||score<policy.minScore)
  return {policy,gate:r.partial?'Incomplete':failed?'Unavailable':!policy?'Checking':blocked?'Needs review':'Passed'}
}
