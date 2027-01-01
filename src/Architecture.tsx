import {useMemo,useRef,useState} from 'react'
import {ArrowLeft,Database,Maximize2,Minus,Monitor,Plus,Server} from 'lucide-react'
import type {Result} from './ScanCard'
import {cleanName} from './lib/utils'
import './architecture.css'

const languages:Record<string,string>={
  js:'JavaScript',mjs:'JavaScript',cjs:'JavaScript',jsx:'JavaScript / JSX',
  ts:'TypeScript',tsx:'TypeScript / TSX',html:'HTML',htm:'HTML',css:'CSS',
  scss:'SCSS',sass:'CSS',less:'CSS',vue:'Vue',svelte:'Svelte',astro:'Astro',
  py:'Python',java:'Java',php:'PHP',cs:'C#',go:'Go',rb:'Ruby',rs:'Rust',
  kt:'Kotlin',scala:'Scala',sql:'SQL',sqlite:'SQLite',sqlite3:'SQLite',
  prisma:'Prisma',json:'JSON',yaml:'YAML',yml:'YAML',toml:'TOML',md:'Markdown',mdx:'MDX',sh:'Shell'
}

export function tech(path:string,r:Result){
  return [languages[path.toLowerCase().split('.').pop()!],...(r.technologies?.[path]??[])].filter(Boolean)
}

const RE_ASSET=/\.(ico|svg|png|jpe?g|gif|webp|avif|bmp|tiff?|woff2?|ttf|otf|eot|mp4|webm|mov|mp3|wav|ogg|cur|icns|pdf)$/
const RE_UI_EXT=/\.(jsx|tsx|css|scss|sass|less|styl|html?|vue|svelte|astro|mdx|webmanifest)$/
const RE_BACKEND_EXT=/\.(py|go|php|rb|java|cs|rs|c|cpp|kt|scala|ex|exs|erl|pl)$/
const RE_DB_EXT=/\.(sql|sqlite3?|db|prisma|ddl|dml|rdb)$/
const RE_DATA_EXT=/\.(csv|tsv|xml|ndjson|jsonl|parquet)$/
const RE_DEP_FILE=/(^|\/)(requirements[^/]*\.txt|package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|pyproject\.toml|pipfile(\.lock)?|cargo\.(toml|lock)|go\.(mod|sum)|pom\.xml|build\.gradle(\.kts)?|gemfile(\.lock)?|composer\.(json|lock))$/
const RE_BUILD_FILE=/(^|\/)(scripts?|build|dist|\.github)(\/|$)|(^|\/)(dockerfile[^/]*|docker-compose[^/]*|makefile|procfile|rakefile|gulpfile[^/]*|gruntfile[^/]*)$|\.(sh|ps1|bat|cmd)$/
const RE_CONFIG_FILE=/(^|\/)(config|settings|\.env[^/]*)([./]|$)|\.config\.|(^|\/)(tsconfig|jsconfig|eslint|prettier|postcss|tailwind|next|vite|webpack|rollup|babel|vitest|jest|biome|turbo|vercel|netlify|firebase|nodemon|nest-cli|playwright|cypress)[^/]*\.(json|js|mjs|cjs|ts|yaml|yml)$|(^|\/)\.(gitignore|gitattributes|dockerignore|editorconfig|npmrc|nvmrc|browserslistrc|eslintrc|prettierrc|babelrc|stylelintrc|htaccess)[^/]*$|\.(toml|ini|yaml|yml|env|conf|cfg)$/
const RE_DOC_FILE=/(^|\/)(docs?|readme|license|changelog|contributing|security)([./_-]|$)|\.(md|rst|txt)$/
const RE_TEST_FILE=/(^|\/)(__tests__|tests?|spec|test_[^/]+)(\/|$)|\.(test|spec)\.|_test\.py$/
const RE_UI_TEST=/\.(test|spec)\.(jsx|tsx)$|(^|\/)(cypress|playwright|e2e|storybook)(\/|$)/
const RE_DB_DIR=/(^|\/)(database|db|migrations?|prisma|drizzle|seeds?|sql|sqlite|mongo)([./_-]|$)|(^|\/)(schema|database|db)\.(ts|js|mjs|cjs|py|json)$|\.schema\.(ts|js|py)$/
const RE_DATA_DIR=/(^|\/)(data|db|database|seeds?|fixtures?|mocks?|collections?)(\/|$)/
const RE_UI_JSON=/(^|\/)(manifest|components|theme|tokens|navigation)\.json$|(^|\/)(public|static|locales?|i18n|resources|content|frontend|client|ui|web|components?|pages?|views?|layouts?)(\/|$)/
const RE_BACKEND_DIR=/(^|\/)(api|backend|back-end|server|controllers?|routes?|middlewares?|services?|workers?|jobs?|cli)(\/|$)|(^|\/)(app|pages)\/api(\/|$)|(^|\/)(route|middleware|server)\.(ts|js|mjs|cjs)$/
const RE_FRONTEND_DIR=/(^|\/)(frontend|front-end|client|ui|web|public|static|assets|images?|img|icons?|fonts?|media|components?|pages?|views?|layouts?|hooks?|styles?|themes?|contexts?|resources?|content|locales?|i18n|app)(\/|$)/
const FRONTEND_TECHS=new Set(['React','Vue','Angular','Next.js','Svelte','Tailwind CSS'])
const BACKEND_TECHS=new Set(['Express','Node.js','Fastify','NestJS','Koa','Flask','FastAPI','Django','SQLAlchemy'])
const DB_TECHS=new Set(['PostgreSQL','MySQL','SQLite','MongoDB','Prisma','SQLAlchemy'])

export type Layer='Frontend'|'Backend'|'Database'

export function area(path:string,r:Result):Layer{
  const p=path.toLowerCase()
  const tags=tech(path,r)

  // 1. Explicit Database & structured data files
  if(RE_DB_EXT.test(p)||RE_DB_DIR.test(p))return 'Database'
  if(RE_DATA_EXT.test(p)&&!RE_DEP_FILE.test(p)&&!RE_CONFIG_FILE.test(p))return 'Database'
  if(p.endsWith('.json')&&!RE_DEP_FILE.test(p)&&!RE_CONFIG_FILE.test(p)){
    if(RE_DATA_DIR.test(p))return 'Database'
    if(RE_UI_JSON.test(p))return 'Frontend'
    if(RE_BACKEND_DIR.test(p))return 'Backend'
    return 'Database'
  }

  // 2. Dependencies, Build/Scripts, Config & Server languages -> Backend
  if(RE_DEP_FILE.test(p)||RE_BUILD_FILE.test(p)||RE_CONFIG_FILE.test(p))return 'Backend'
  if(RE_BACKEND_EXT.test(p)||RE_BACKEND_DIR.test(p))return 'Backend'
  if(tags.some(t=>BACKEND_TECHS.has(t)))return 'Backend'

  // 3. Assets (incl. favicon.ico), UI files, Frontend tests & Frontend folders -> Frontend
  if(RE_ASSET.test(p)||RE_UI_EXT.test(p)||RE_UI_TEST.test(p))return 'Frontend'
  if(tags.some(t=>FRONTEND_TECHS.has(t)))return 'Frontend'
  if(RE_FRONTEND_DIR.test(p))return 'Frontend'

  // 4. Docs, backend/generic tests, standalone TS/JS & dotfiles -> Backend
  if(RE_DOC_FILE.test(p)||RE_TEST_FILE.test(p))return 'Backend'
  return 'Backend'
}

const RAW_META_TAGS=new Set(['JSON','YAML','TOML','Markdown','MDX','Shell'])
const CHILD_COLORS:Record<string,string>={
  HTML:'#ea580c',CSS:'#0284c7',SCSS:'#0284c7',Astro:'#f97316','Tailwind CSS':'#0891b2',
  JavaScript:'#ca8a04','JavaScript / JSX':'#ca8a04',React:'#0284c7','Next.js':'#171717',
  TypeScript:'#2563eb','TypeScript / TSX':'#2563eb',Vue:'#059669',Svelte:'#ea580c',Angular:'#dc2626',
  'Assets & Icons':'#db2777','Content / MDX':'#7c3aed','UI Data / JSON':'#0d9488',
  Python:'#0f766e',FastAPI:'#059669',Django:'#047857',Flask:'#334155',
  'Node.js':'#15803d',Express:'#171717',Fastify:'#171717',NestJS:'#dc2626',Koa:'#334155',
  Java:'#c2410c',PHP:'#6366f1',Go:'#0284c7',Ruby:'#dc2626',Rust:'#b45309','C#':'#7c3aed',
  Kotlin:'#7c3aed',Scala:'#dc2626',
  Config:'#475569','Build & Scripts':'#b45309',Dependencies:'#0f766e',Documentation:'#64748b',Tests:'#059669',
  PostgreSQL:'#2563eb',MySQL:'#0284c7',SQLite:'#4f46e5',MongoDB:'#059669',Prisma:'#171717',
  SQL:'#6d28d9',SQLAlchemy:'#b91c1c','Data / JSON':'#0284c7',
}

type ChildItem={label:string,count:number,findings:number,color:string}

function roleTags(path:string,layer:Layer):string[]{
  const p=path.toLowerCase()
  if(layer==='Frontend'){
    if(RE_ASSET.test(p))return ['Assets & Icons']
    if(p.endsWith('.mdx'))return ['Content / MDX']
    if(p.endsWith('.json')||p.endsWith('.webmanifest'))return ['UI Data / JSON']
    if(RE_UI_TEST.test(p))return ['Tests']
    return []
  }
  if(layer==='Database'){
    if(p.endsWith('.json')||RE_DATA_EXT.test(p))return ['Data / JSON']
    return []
  }
  if(RE_DEP_FILE.test(p))return ['Dependencies']
  if(RE_BUILD_FILE.test(p))return ['Build & Scripts']
  if(RE_CONFIG_FILE.test(p)||p.startsWith('.')||p.includes('/.'))return ['Config']
  if(RE_TEST_FILE.test(p))return ['Tests']
  if(RE_DOC_FILE.test(p))return ['Documentation']
  return []
}

function collectChildren(files:string[],result:Result,layer:Layer,allowed?:Set<string>,allFiles=false):ChildItem[]{
  const map=new Map<string,{files:Set<string>,findings:number}>()
  const pool=allFiles?Object.keys(result.technologies??{}):files
  for(const path of pool){
    const baseTags=allFiles?(result.technologies?.[path]??[]):tech(path,result).filter(t=>!RAW_META_TAGS.has(t))
    const tags=allFiles?baseTags:[...new Set([...baseTags,...roleTags(path,layer)])]
    for(const tag of tags){
      if(allowed&&!allowed.has(tag))continue
      if(!allFiles&&layer!=='Database'&&DB_TECHS.has(tag))continue
      const cur=map.get(tag)??{files:new Set<string>(),findings:0}
      cur.files.add(path)
      map.set(tag,cur)
    }
  }
  for(const f of result.findings){
    for(const entry of map.values()){
      if(entry.files.has(f.file))entry.findings+=1
    }
  }
  return [...map.entries()]
    .map(([label,info])=>({label,count:info.files.size,findings:info.findings,color:CHILD_COLORS[label]||'#475569'}))
    .sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label))
}

export function Architecture({list,result,name,active,onSelect,back}:{list:string[],result:Result,name:string,active?:string,onSelect:(group:string)=>void,back:()=>void}){
  const [zoom,scale]=useState(1)
  const drag=useRef<{x:number,y:number}|undefined>(undefined)
  const board=useRef<HTMLDivElement>(null)

  const icons:Record<Layer,typeof Monitor>={Frontend:Monitor,Backend:Server,Database}

  const branches=useMemo(()=>{
    const groups:Record<Layer,string[]>={Frontend:[],Backend:[],Database:[]}
    for(const path of list){
      groups[area(path,result)].push(path)
    }
    const core:Layer[]=['Frontend','Backend','Database']
    return core.map(key=>{
      const files=groups[key]
      const items=result.findings.filter(f=>files.includes(f.file))
      const stats=[...new Set(items.map(f=>f.severity))].map(s=>items.filter(f=>f.severity===s).length+' '+s)
      let children:ChildItem[]=[]
      if(key==='Frontend')children=collectChildren(files,result,'Frontend')
      else if(key==='Backend')children=collectChildren(files,result,'Backend')
      else{
        const fromFiles=collectChildren(files,result,'Database')
        const fromImports=collectChildren(files,result,'Database',DB_TECHS,true)
        const merged=new Map<string,ChildItem>()
        for(const c of [...fromFiles,...fromImports])merged.set(c.label,c)
        children=[...merged.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label))
      }
      return {key,files,items,stats,children,Icon:icons[key]}
    })
  },[list,result])

  const title=cleanName(name)

  return <div className="tf-wrap rise-in">
    <div className="tf-head">
      <div>
        <h2>Project flowchart</h2>
        <p className="tf-sub">Every file mapped into Frontend, Backend, or Database with connected languages, assets, configs &amp; data.</p>
      </div>
    </div>
    {(!result.fileList||result.partial)&&<p role="alert" className="text-xs">Partial results. Scan again for complete coverage.</p>}

    <div className="tf-bar">
      <button type="button" className="cp-back cp-back-flush mr-auto" onClick={back}><ArrowLeft size={14}/><span>Back to result</span></button>
      <div className="tf-zoom">
        <button aria-label="Zoom out" disabled={zoom<=0.5} onClick={()=>scale(Math.max(0.5,zoom-0.15))}><Minus size={15}/></button>
        <span>{Math.round(zoom*100)}%</span>
        <button aria-label="Zoom in" disabled={zoom>=1.75} onClick={()=>scale(Math.min(1.75,zoom+0.15))}><Plus size={15}/></button>
        <button aria-label="Reset view" onClick={()=>{scale(1);board.current?.scrollTo({left:0,top:0,behavior:'smooth'})}}><Maximize2 size={14}/></button>
      </div>
    </div>

    <div ref={board} className="tf-board" tabIndex={0} aria-label="Project flowchart" onPointerDown={e=>{
      if(e.pointerType!=='mouse'||(e.target as Element).closest('button'))return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current={x:e.clientX+e.currentTarget.scrollLeft,y:e.clientY+e.currentTarget.scrollTop}
    }} onLostPointerCapture={()=>drag.current=undefined} onPointerMove={e=>{
      if(drag.current)e.currentTarget.scrollTo(drag.current.x-e.clientX,drag.current.y-e.clientY)
    }}>
      <div className="tf-tree" style={{zoom}}>
        {/* Level 0: Project Root */}
        <div className="tf-root">
          <strong title={title}>{title}</strong>
          <small>{list.length} files</small>
        </div>

        {/* Stem from Root */}
        <div className="tf-stem" aria-hidden="true"/>

        {/* Level 1: Frontend / Backend / Database / Support */}
        <div className="tf-branches">
          {branches.map((b,idx)=>{
            const Icon=b.Icon
            const empty=b.files.length===0&&b.children.length===0
            return <div className="tf-branch" key={b.key}>
              <button
                type="button"
                className="tf-layer-card"
                aria-pressed={active===b.key}
                data-warn={b.items.length>0}
                data-empty={empty}
                style={{animationDelay:idx*55+'ms'}}
                onClick={()=>onSelect(b.key)}
              >
                <Icon size={20}/>
                <strong>{b.key}</strong>
                <span className="tf-meta">{b.files.length} {b.files.length===1?'file':'files'} · {b.items.length} {b.items.length===1?'finding':'findings'}</span>
                <small>{b.stats.join(' / ')||(empty?'No files detected':'No findings reported')}</small>
              </button>

              {/* Level 2: Connected Languages / Frameworks / DB Engines */}
              {b.children.length>0&&<>
                <div className="tf-stem" aria-hidden="true"/>
                <div className="tf-branches">
                  {b.children.map((child,ci)=><div className="tf-branch" key={child.label}>
                    <button
                      type="button"
                      className="tf-leaf"
                      style={{animationDelay:(idx*55+ci*40+80)+'ms'}}
                      onClick={()=>onSelect(b.key)}
                    >
                      <i className="tf-leaf-dot" style={{background:child.color}}/>
                      <span>
                        <b>{child.label}</b>
                        <small>{child.count} {child.count===1?'file':'files'}</small>
                      </span>
                      {child.findings>0&&<span className="tf-leaf-warn">{child.findings}</span>}
                    </button>
                  </div>)}
                </div>
              </>}
            </div>
          })}
        </div>
      </div>
    </div>
  </div>
}
