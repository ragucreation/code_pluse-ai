import {flushSync} from 'react-dom'
import {SaveItem} from './Marks'
import { useRef, useState } from 'react'
import { FileJson, FileDown, Globe, FileText, Loader2, Copy, Check } from 'lucide-react'
import type { Result } from './ScanCard'
import type { Answer, Message } from './conversations'
import { tech } from './Architecture'
import { exported } from './privacy'
import { cleanName } from './lib/utils'
import { CelebrationModal, type CelebrationData } from './CelebrationModal'
import reportStyle from './report.css?inline'

const AI_HEADING = 'AI commentary (non-authoritative)'
type AICommentEntry = {
  kind: 'review' | 'chat'
  label: string
  meta: string
  target?: string
  scope: string
  shared: boolean
  question?: string
  body: string
}
function clamp(text: string, max: number) {
  return text.length > max ? text.slice(0, max - 1) + '…' : text
}
function buildAICommentary(result?: Result, answers?: Answer[], messages?: Message[]): AICommentEntry[] {
  const entries: AICommentEntry[] = []
  for (const a of answers ?? []) {
    const f = a.index !== undefined ? result?.findings[a.index] : undefined
    const target = f ? `${f.file} · Line ${f.line ?? '—'} · ${f.tool} / ${f.rule}` : undefined
    const when = a.at ? new Date(a.at).toLocaleString() : ''
    entries.push({
      kind: 'review',
      label: a.label || 'AI review',
      meta: [a.provider, a.model, when].filter(Boolean).join(' · '),
      target,
      scope: a.context ? 'Source lines shared' : 'Counts & rules only',
      shared: Boolean(a.context),
      question: a.question,
      body: a.answer,
    })
  }
  const list = messages ?? []
  for (let i = 0; i < list.length; i++) {
    const m = list[i]
    if (m.role !== 'model') continue
    const prev = list[i - 1]
    entries.push({
      kind: 'chat',
      label: 'AI chat reply',
      meta: m.provider || 'AI assistant',
      scope: 'Scan findings context',
      shared: false,
      question: prev?.role === 'user' ? prev.text : undefined,
      body: m.text,
    })
  }
  return entries
}

export type Summary = { completedAt?: string, time: string, partial: boolean, scanned: number, files: number, skipped?: number, counts?: Record<string, number[]>, totals?: Record<string, number>, severity?: Record<string, number>, errors?: Record<string, string> }
type Props = { checked?:number[], scan?:string, name: string, project: string, result?: Result, summary?: Summary, answers?: Answer[], messages?: Message[] }
const tones: Record<string, string> = { Critical: '#9c1745', High: '#c33216', Error: '#c12842', Medium: '#985505', Low: '#137661', Warning: '#98600c', Info: '#185fb0', Unrated: '#535e71' }
const recommendations: Record<string, string> = {
  F401: 'Remove unused imports after checking whether importing the module has side effects.',
  F821: 'Check the spelling and scope of the undefined name. Add the missing definition or import.',
  B101: 'Use explicit validation for required runtime checks. Assertions may be disabled.',
  'no-debugger': 'Remove debugger statements before releasing the application.',
  'no-unused-vars': 'Remove unused variables or verify where their values should be used.',
  'redundant-branch': 'Compare both branches and simplify identical outcomes after testing both paths.',
  'redundant-js-branch': 'Compare the intended outcomes and remove the unnecessary branch.'
}
function findingsCount(n: number) { return n + (n === 1 ? ' finding' : ' findings') }
function row(title: string, text: string, color = '#1e3a5f') { return { title: clamp(title, 1100), text: clamp(text, 28000), color } }
type Entry = ReturnType<typeof row>
function makeTree(rows: Entry[], base = '', indent = ''): { view: React.ReactNode, flat: Entry[] } {
  const groups = new Map<string, Entry[]>()
  for (const entry of rows) {
    const path = entry.title.slice(base.length)
    const name = path.includes('/') ? path.slice(0, path.indexOf('/') + 1) : path
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(entry)
  }
  const flat: Entry[] = []
  const view = <ul className="inventory-tree">{Array.from(groups, ([name, items], i) => {
    const last = i === groups.size - 1
    const mark = indent + (last ? '\u2514\u2500 ' : '\u251c\u2500 ')
    if (!name.endsWith('/')) {
      const hasErr = /\b[1-9]\d*\s+errors?\b/i.test(items[0].text)
      flat.push(row(mark + name, items[0].text, hasErr ? '#dc2626' : '#1e293b'))
      return <li key={name}><div><span title={base + name} style={hasErr ? { color: '#dc2626', fontWeight: 700 } : undefined}>{name}</span><small style={hasErr ? { color: '#dc2626', fontWeight: 700 } : undefined}>{items[0].text}</small></div></li>
    }
    let path = base + name
    while (items[0].title.slice(path.length).includes('/')) {
      const part = items[0].title.slice(path.length).split('/')[0] + '/'
      if (!items.every(x => x.title.startsWith(path + part))) break
      path += part
    }
    const title = path.slice(base.length)
    flat.push(row(mark + title, items.length + (items.length === 1 ? ' file' : ' files'), '#1d4ed8'))
    const children = makeTree(items, path, indent + (last ? '\u00a0\u00a0\u00a0' : '\u2502\u00a0\u00a0'))
    flat.push(...children.flat)
    return <li key={name}><details open><summary>{title}</summary>{children.view}</details></li>
  })}</ul>
  return { view, flat }
}

function describe({ project, name, result: r, summary: s, answers, messages }: Props, includeAI: boolean) {
  const scan = r ?? s!
  const findings = r?.findings ?? []
  const files = r?.fileList ?? [...new Set([...findings.map(f => f.file), ...r?.excluded?.map(x => x.file) ?? []])]
  const counts = scan.counts ?? {}
  const severity: Record<string, number> = { ...s?.severity }
  const totals: Record<string, number> = { ...s?.totals }
  if (r) for (const f of findings) {
    severity[f.severity] = (severity[f.severity] ?? 0) + 1
    totals[f.tool] = (totals[f.tool] ?? 0) + 1
  }
  const date = scan.completedAt || s?.time
  const n = r ? findings.length : s?.totals ? Object.values(totals).reduce((a, b) => a + b, 0) : undefined
  const affected = new Set(findings.map(f => f.file)).size
  const secrets = totals.Gitleaks || 0
  const priority = (severity.Critical || 0) + (severity.High || 0) + (severity.Error || 0) + secrets
  const cleanFiles = r ? Math.max(0, r.scanned - new Set(findings.filter(f => f.tool === 'Ruff' || f.tool === 'ESLint').map(f => f.file)).size) : 0
  const score = r && r.scanned && !r.partial ? Math.round((100 * cleanFiles) / r.scanned) : null
  const sections: { heading: string, rows: Entry[] }[] = []
  const add = (heading: string, rows: Entry[]) => sections.push({ heading, rows })
  const levels = Object.entries(severity).filter(([, v]) => v).map(([k, v]) => v + ' ' + k.toLowerCase()).join(', ')
  const stack = [...new Set(files.flatMap(path => r ? tech(path, r) : []))]

  add('Scan summary', [
    row(scan.partial ? 'Incomplete scan' : 'Scan complete', (n === undefined ? 'Finding count unavailable' : findingsCount(n) + ' reported') + (r ? ' across ' + affected + (affected === 1 ? ' file.' : ' files.') : '. Only the saved summary is available.'), scan.partial ? '#b45309' : '#047857'),
    ...(levels ? [row('What needs attention', levels + '. ' + (severity.Critical || severity.High ? 'Review critical and high findings first. ' : '') + (secrets ? 'Verify potential secrets privately. ' : '') + 'See recommendations and line-by-line evidence below.', '#0f172a')] : []),
    row('Coverage', scan.scanned + ' of ' + scan.files + ' eligible files linted. ' + (scan.skipped ?? 'Unknown') + ' outside lint scope.', '#1d4ed8'),
    ...(stack.length ? [row('Detected technologies', stack.join(', '), '#334155')] : []),
    ...(r ? [row('Languages', Object.entries(r.languages ?? {}).map(([k, v]) => k + ' (' + v + ')').join(', ') || 'No language breakdown recorded.', '#334155')] : []),
    ...Object.entries(scan.errors ?? {}).map(([k, v]) => row(k, v, tones.Error))
  ])

  const sevRows = r || s?.severity
    ? [...new Set([...Object.keys(tones), ...Object.keys(severity)])].map(k => row(k, String(severity[k] ?? 0), tones[k] || '#535e71'))
    : [row('Unavailable', 'This scan predates severity tracking.')]
  add('Severity', sevRows)

  const advice = new Map<string, string>()
  if (scan.partial) advice.set('Restore coverage', 'Check scanner failures and rerun the incomplete checks before drawing conclusions.')
  for (const f of findings) {
    const key = f.tool + ' / ' + f.rule
    if (f.tool === 'Gitleaks') advice.set(key, 'Verify privately. If the credential is real, revoke or rotate it and remove it from source control.')
    else advice.set(key, recommendations[f.rule] || 'Review the flagged locations against the ' + f.rule + ' rule, test the affected behavior and rerun ' + f.tool + '.')
  }
  if (!advice.size) advice.set('Verification', r ? 'Keep tests and manual review in place. Static checks have limited coverage.' : 'Run a fresh scan to obtain line-level evidence and recommendations.')
  const recItems = Array.from(advice, ([k, v]) => {
    const hits = findings
      .filter(f => f.tool + ' / ' + f.rule === k)
      .sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0))
    const sevOrder = ['Critical', 'High', 'Error', 'Medium', 'Warning', 'Low', 'Info', 'Unrated']
    const isSecret = hits.some(f => f.tool === 'Gitleaks')
    const topSev = isSecret ? 'Secret' : (sevOrder.find(p => hits.some(f => f.severity === p)) || 'Info')
    const color = isSecret ? '#881337' : (tones[topSev] || '#1d4ed8')
    return {
      title: k,
      advice: v,
      color,
      locations: hits.map(f => ({ file: f.file, line: f.line ?? null })),
      count: hits.length,
    }
  })
  add('Recommendations', recItems.map(item => {
    const shown = item.locations.slice(0, 12).map(loc => '• ' + loc.file + (loc.line ? ' (line ' + loc.line + ')' : '')).join('\n')
    const extra = item.locations.length > 12 ? `\n• +${item.locations.length - 12} more locations` : ''
    return row(item.title + (item.count ? ` (${item.count})` : ''), shown ? item.advice + '\n' + shown + extra : item.advice, item.color)
  }))

  add('Scanner coverage', [...new Set([...Object.keys(counts), ...Object.keys(totals)])].map(k => {
    const t = r?.tools?.[k]
    return row(k + (t?.version ? ' ' + t.version : ''), [counts[k] ? counts[k].join('/') + ' files checked' : 'Coverage unavailable', r || s?.totals ? findingsCount(totals[k] || 0) : '', t?.rules].filter(Boolean).join(' · '))
  }))

  if (r) {
    add('File inventory', [
      ...(!r.fileList ? [row('Partial inventory', 'Only paths saved with this scan are available.')] : []),
      ...files.map(path => {
        const found = findings.filter(f => f.file === path)
        const errors = found.filter(f => f.severity === 'Error').length
        return row(path, errors + (errors === 1 ? ' error' : ' errors') + ' · ' + findingsCount(found.length) + (r.excluded?.some(x => x.file === path) ? ' · Skipped' : ''), errors > 0 ? '#dc2626' : '#1e293b')
      })
    ])
    const priorityOrder = ['Critical', 'High', 'Error', 'Medium', 'Warning', 'Low', 'Info', 'Unrated']
    const byFile = new Map<string, Result['findings']>()
    for (const f of [...findings].sort((a, b) => a.file.localeCompare(b.file) || (a.line ?? 0) - (b.line ?? 0))) {
      if (!byFile.has(f.file)) byFile.set(f.file, [])
      byFile.get(f.file)!.push(f)
    }
    add('Line-by-line findings', byFile.size ? Array.from(byFile, ([path, items]) => {
      const top = priorityOrder.find(p => items.some(f => f.severity === p))
      const text = items.map(f => 'Line ' + (f.line ?? 'unknown') + ' · ' + (f.tool === 'Gitleaks' ? 'Secret' : f.severity) + ' · ' + f.tool + ' / ' + f.rule + ' · ' + f.category + ' · Original severity ' + (f.originalSeverity ?? 'not supplied') + '\n  ' + f.message).join('\n')
      return row(path + ' (' + findingsCount(items.length) + ')', text, (top && tones[top]) || '#1e3a5f')
    }) : [row('No findings reported', 'Review the coverage and limitations below.')])
  }

  const aiEntries = includeAI ? buildAICommentary(r, answers, messages) : []
  if (includeAI) {
    const summaryOnly = !r && answers === undefined && messages === undefined
    add(AI_HEADING, aiEntries.length
      ? aiEntries.map(e => row(
          [e.label, e.scope, e.meta].filter(Boolean).join(' · '),
          [e.target ? 'Finding: ' + e.target : '', e.question ? 'Question: ' + e.question : '', e.body].filter(Boolean).join('\n'),
          '#5b21b6'
        ))
      : [row(
          summaryOnly ? 'Unavailable' : 'No AI commentary',
          summaryOnly
            ? 'AI commentary is not stored in summary-only SQLite history. Open this report from the browser used for the scan.'
            : 'No AI summaries, rule explanations, or chat replies were recorded for this scan.',
          '#5b21b6'
        )])
  }

  add('Scope and limitations', [
    row('Scan window', (r?.startedAt ? new Date(r.startedAt).toLocaleString() + ' to ' : '') + (date ? new Date(date).toLocaleString() : 'Time unavailable'), '#334155'),
    row('Interpretation', r?.limitations?.join(' ') || 'Static checks may miss issues. Unrated findings have no reported severity.', '#334155'),
  ])

  const kpis = [
    { label: 'Status', value: scan.partial ? 'Partial' : priority ? 'Review' : 'Passed', sub: score !== null ? `Score ${score}%` : 'Static checks', tone: scan.partial ? 'warn' : priority ? 'danger' : 'ok' },
    { label: 'Findings', value: n === undefined ? '—' : String(n), sub: r ? `${affected} affected files` : 'Summary total', tone: '' },
    { label: 'Priority', value: String(priority), sub: 'Crit / High / Err / Sec', tone: priority ? 'danger' : 'ok' },
    { label: 'Secrets', value: String(secrets), sub: 'Gitleaks alerts', tone: secrets ? 'secret' : 'ok' },
    { label: 'Coverage', value: `${scan.scanned}/${scan.files}`, sub: `${scan.skipped ?? 0} outside scope`, tone: '' },
  ]

  const sevTotal = Object.values(severity).reduce((a, b) => a + b, 0)
  const sevBar = Object.entries(severity).filter(([, v]) => v > 0).map(([label, count]) => ({
    label, count, color: tones[label] || '#535e71', pct: sevTotal ? (100 * count) / sevTotal : 0
  }))

  const coverageRows = [...new Set([...Object.keys(counts), ...Object.keys(totals)])].map(k => ({
    scanner: k,
    version: r?.tools?.[k]?.version || '—',
    coverage: counts[k] ? `${counts[k][0]} / ${counts[k][1]} files` : 'Unavailable',
    findings: r || s?.totals ? String(totals[k] || 0) : '—',
    rules: r?.tools?.[k]?.rules || '—',
  }))

  return {
    title: cleanName(name),
    subtitle: project + ' · ' + (date ? new Date(date).toLocaleString() : 'Archived scan'),
    sections,
    aiEntries,
    kpis,
    sevBar,
    coverageRows,
    recItems,
    evidenceLabel: includeAI ? 'Scanner evidence + separate AI commentary' : 'Scanner evidence only · Local static tools',
  }
}

export function ReportView(props: Props) {
  const [includeAI, setIncludeAI] = useState(true)
  const doc = describe(props, includeAI)
  const tree = makeTree(doc.sections.find(s => s.heading === 'File inventory')?.rows ?? [])
  const [level,setLevel]=useState('')
  const [pathFilter,setPath]=useState('')
  const [review,setReview]=useState('')
  const [order,setOrder]=useState('File name')
  const [printing,printAll]=useState(false)
  const all=props.result?.findings??[]
  type Hit=Result['findings'][number]
  const severityOf=(f:Hit)=>f.tool==='Gitleaks'?'Secret':f.severity
  const rank=(f:Hit)=>['Secret','Critical','High','Error','Medium','Warning','Low','Info','Unrated'].indexOf(severityOf(f))+1||100
  const reviewed=new Set([...(props.checked??[]),...(props.answers??[]).map(a=>a.index)])
  const statusOf=(f:Hit)=>reviewed.has(all.indexOf(f))?'Reviewed':'Unreviewed'
  const visible=all.filter(f=>printing||((!level||level===severityOf(f))&&(!pathFilter||f.file===pathFilter)&&(!review||review===statusOf(f))))
  const groupedLines = Array.from(
    visible.sort((a,b)=>(!printing&&order==='Highest severity'?rank(a)-rank(b):0)||a.file.localeCompare(b.file)||(a.line??0)-(b.line??0))
      .reduce((map, f) => {
        const list = map.get(f.file) ?? []
        list.push(f)
        map.set(f.file, list)
        return map
      }, new Map<string, Result['findings']>())
  )
  const printable = {
    title: doc.title,
    subtitle: doc.subtitle,
    evidenceLabel: doc.evidenceLabel,
    kpis: doc.kpis.map(k => ({ label: k.label, value: k.value, sub: k.sub })),
    lineTables: groupedLines.map(([file, items]) => ({
      file,
      rows: items.map(f => ({
        line: String(f.line ?? '—'),
        severity: f.tool === 'Gitleaks' ? 'Secret' : f.severity,
        color: f.tool === 'Gitleaks' ? '#881337' : (tones[f.severity] || '#475569'),
        scanner: f.tool,
        rule: f.rule,
        message: clamp(f.message, 1200),
        original: f.originalSeverity == null ? '—' : String(f.originalSeverity),
      }))
    })),
    sections: doc.sections.map(s => s.heading === 'File inventory' ? { ...s, rows: tree.flat } : s),
  }
  const summaryOnly = !props.result && props.answers === undefined && props.messages === undefined
  const content = useRef<HTMLDivElement>(null)
  const [busy, wait] = useState('')
  const [error, fail] = useState('')
  const [prCopied, setPrCopied] = useState(false)
  const [celebrate, setCelebrate] = useState<CelebrationData | null>(null)

  function copyPRSummary() {
    const r = props.result
    const findings = r?.findings ?? []
    const sevCounts: Record<string, number> = {}
    for (const f of findings) sevCounts[f.tool === 'Gitleaks' ? 'Secret' : f.severity] = (sevCounts[f.tool === 'Gitleaks' ? 'Secret' : f.severity] || 0) + 1
    const lintClean = r ? Math.max(0, r.scanned - new Set(findings.filter(f => f.tool === 'Ruff' || f.tool === 'ESLint').map(f => f.file)).size) : 0
    const score = r && r.scanned && !r.partial ? Math.round(100 * lintClean / r.scanned) : null
    const ruleMap = new Map<string, number>()
    for (const f of findings) {
      const k = `${f.tool} / ${f.rule}`
      ruleMap.set(k, (ruleMap.get(k) || 0) + 1)
    }
    const md = [
      `## CodePulse Review Summary — ${cleanName(props.name)}`,
      '',
      `**Status:** ${(r ?? props.summary)?.partial ? 'Incomplete' : (sevCounts.Secret || sevCounts.Critical || sevCounts.High || sevCounts.Error) ? 'Needs review' : 'Passed'}`,
      `**Coverage:** ${(r ?? props.summary)?.scanned ?? 0} / ${(r ?? props.summary)?.files ?? 0} files linted${score !== null ? ` · **Clean score:** ${score}%` : ''}`,
      `**Findings:** ${findings.length} total` + (Object.keys(sevCounts).length ? ' (' + Object.entries(sevCounts).map(([k, v]) => `${v} ${k}`).join(', ') + ')' : ''),
      '',
      '### Top rules',
      ...(ruleMap.size ? [...ruleMap.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `- \`${k}\` — ${n}`) : ['- No findings reported']),
      '',
      '_Generated locally by CodePulse static scanner evidence (no AI commentary included). Verify findings before merging._'
    ].join('\n')
    navigator.clipboard.writeText(md).then(() => { setPrCopied(true); setTimeout(() => setPrCopied(false), 1800) }).catch(() => fail('Could not copy PR summary.'))
  }

  async function download(format: string) {
    wait(format); fail('')
    try {
      let blob: Blob
      if (format === 'json') {
        const { previews, sourceFiles, ...data } = props.result ?? {} as Partial<Result>
        const payload: Record<string, unknown> = {
          title: doc.title,
          subtitle: doc.subtitle,
          evidenceSeparation: includeAI ? 'Scanner evidence and AI commentary are separated.' : 'Scanner evidence only (AI commentary excluded).',
          kpis: doc.kpis,
          sections: printable.sections,
          scan: props.result ? data : props.summary,
        }
        if (includeAI) {
          payload.aiCommentary = {
            authoritative: false,
            note: 'AI replies are guidance only and must be verified against scanner evidence.',
            entries: doc.aiEntries,
          }
        }
        blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
      } else if (format === 'html') {
        flushSync(()=>printAll(true))
        const html=content.current!.outerHTML
        printAll(false)
        blob = new Blob(['<!doctype html><html lang="en"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CodePulse report — ' + doc.title.replace(/</g, '&lt;') + '</title><style>' + reportStyle + 'body{background:#f1f5f9;padding:24px}</style><body>' + html + '</body></html>'], { type: 'text/html' })
      } else {
        const res = await fetch('/api/report/' + format, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(printable) })
        if (!res.ok) throw Error()
        blob = await res.blob()
      }
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = props.name.replace(/\.zip$/i, '') + '-report.' + format
      a.click(); exported('Requested'); setTimeout(() => URL.revokeObjectURL(a.href), 30000)
      setCelebrate({
        tone: 'success',
        kicker: 'Report Export Complete',
        title: `${format.toUpperCase()} report downloaded!`,
        message: `${doc.title} was exported successfully (${includeAI ? 'with separate AI commentary' : 'scanner evidence only'}).`,
        stats: [
          { label: 'Format', value: format.toUpperCase() },
          { label: 'Findings', value: doc.kpis[1]?.value ?? '—' },
          { label: 'Coverage', value: doc.kpis[4]?.value ?? '—' },
        ],
        ctaLabel: 'Done',
      })
    } catch { exported('Failed'); fail('Download failed. Check the local server and try again.') } finally { wait('') }
  }

  return <div className="report-page">
    <style>{reportStyle}</style>
    <div className="report-toolbar" role="toolbar" aria-label="Export report actions">
      <div className="rpt-tb-left">
        <strong className="report-toolbar-title">Export report</strong>
        <label className="rpt-ai-switch" data-checked={includeAI}>
          <input type="checkbox" checked={includeAI} onChange={e => setIncludeAI(e.target.checked)} />
          <span className="rpt-ai-track" aria-hidden="true"><i /></span>
          <span>Include AI commentary</span>
        </label>
      </div>

      <div className="rpt-tb-right">
        <div className="rpt-tb-util">
          <SaveItem kind="report" scan={props.scan}/>
          <button type="button" className="rpt-tb-ghost" data-done={prCopied || undefined} onClick={copyPRSummary}>
            {prCopied ? <Check size={13.5} /> : <Copy size={13.5} />}
            <span>{prCopied ? 'Copied' : 'PR Summary'}</span>
          </button>
        </div>

        <span className="rpt-tb-div" aria-hidden="true" />

        <div className="rpt-dl-group" role="group" aria-label="Download formats">
          {([
            ['json', 'JSON', FileJson],
            ['html', 'HTML', Globe],
            ['docx', 'Word', FileText]
          ] as const).map(([f, label, Icon]) => (
            <button type="button" className="rpt-dl-btn" key={f} disabled={!!busy} onClick={() => download(f)}>
              {busy === f ? <Loader2 size={13.5} className="animate-spin" /> : <Icon size={13.5} />}
              <span>{busy === f ? 'Wait…' : label}</span>
            </button>
          ))}
        </div>

        <button type="button" className="rpt-pdf-btn" disabled={!!busy} onClick={() => download('pdf')}>
          {busy === 'pdf' ? <Loader2 size={13.5} className="animate-spin" /> : <FileDown size={13.5} />}
          <span>{busy === 'pdf' ? 'Preparing…' : 'Export PDF'}</span>
        </button>
      </div>
    </div>
    {error && <p role="alert" className="mb-3">{error}</p>}

    <div className="scan-document" ref={content}>
      {/* Executive Cover Header */}
      <header className="rpt-cover">
        <div>
          <span className="rpt-eyebrow">CODEPULSE · STATIC ANALYSIS REPORT</span>
          <h1>{doc.title}</h1>
          <p>{doc.subtitle}</p>
        </div>
        <span className="evidence-tag">{doc.evidenceLabel}</span>
      </header>

      {/* Executive KPI Strip */}
      <div className="rpt-kpi-strip" role="list" aria-label="Executive metrics">
        {doc.kpis.map(k => <div key={k.label} className="rpt-kpi" data-tone={k.tone || undefined} role="listitem">
          <span>{k.label}</span>
          <strong>{k.value}</strong>
          <small>{k.sub}</small>
        </div>)}
      </div>

      {/* Numbered Report Sections */}
      {doc.sections.map(({ heading, rows }, i) => {
        const num = String(i + 1).padStart(2, '0')
        const isAI = heading === AI_HEADING
        return <section key={heading} className={'rpt-section' + (isAI ? ' ai-commentary-section' : '')} style={{ animationDelay: i * 35 + 'ms' }}>
          <div className="rpt-sec-head">
            <span className="rpt-sec-num">{num}</span>
            <h2>{heading}</h2>
          </div>

          {heading === 'Scan summary' ? (
            <>
              {rows[0] && <div className="rpt-sum-lead" data-partial={props.result?.partial ?? props.summary?.partial}>
                <i className="rpt-sum-dot"/>
                <div><b>{rows[0].title}</b><p>{rows[0].text}</p></div>
              </div>}
              {rows.length > 1 && <div className="rpt-sum-ledger">
                {rows.slice(1).map((x, j) => <div key={j} className="rpt-sum-row" data-err={x.color === tones.Error}>
                  <b>{x.title}</b><p>{x.text}</p>
                </div>)}
              </div>}
            </>
          ) : heading === 'Severity' ? (
            rows.length === 1 && rows[0].title === 'Unavailable'
              ? <p className="text-sm text-slate-500">{rows[0].text}</p>
              : (() => {
                const active = rows.filter(x => Number(x.text) > 0)
                const zeros = rows.filter(x => Number(x.text) === 0).map(x => x.title)
                const total = active.reduce((s, x) => s + Number(x.text), 0) || 1
                return <>
                  {active.length ? <div className="rpt-sev-ledger">
                    {active.map((x, j) => {
                      const pct = Math.round((100 * Number(x.text)) / total)
                      return <div key={j} className="rpt-sev-row">
                        <span className="rpt-sev-name"><i style={{ background: x.color }}/>{x.title}</span>
                        <span className="rpt-sev-meter"><span style={{ width: `${Math.max(3, pct)}%`, background: x.color }}/></span>
                        <span className="rpt-sev-num" style={{ color: x.color }}>{x.text}</span>
                        <span className="rpt-sev-pct">{pct}%</span>
                      </div>
                    })}
                  </div> : <p className="text-sm text-emerald-700 font-semibold">Zero findings reported across all severity levels.</p>}
                  {zeros.length > 0 && <p className="rpt-sev-zero"><b>None reported:</b> {zeros.join(' · ')}</p>}
                </>
              })()
          ) : heading === 'Recommendations' ? (
            <div className="rpt-rec-list">
              {doc.recItems.map((item, j) => <div key={j} className="rpt-rec-card" style={{ borderLeftColor: item.color }}>
                <div className="rpt-rec-top">
                  <i className="rpt-rec-dot" style={{ background: item.color }}/>
                  <b>{item.title}</b>
                  {item.count > 0 && <span className="rpt-rec-count" style={{ color: item.color, background: `color-mix(in srgb,${item.color} 10%,#fff)` }}>{item.count} {item.count === 1 ? 'location' : 'locations'}</span>}
                </div>
                <p className="rpt-rec-advice">{item.advice}</p>
                {item.locations.length > 0 && <div className="rpt-rec-files">
                  {item.locations.slice(0, 14).map((loc, k) => <span key={k} className="rpt-rec-chip">{loc.file}{loc.line ? <><em>:</em><em>{loc.line}</em></> : null}</span>)}
                  {item.locations.length > 14 && <span className="rpt-rec-more">+{item.locations.length - 14} more</span>}
                </div>}
              </div>)}
            </div>
          ) : heading === 'Scanner coverage' ? (
            <table className="rpt-table">
              <thead><tr><th>Scanner</th><th>Version</th><th>Coverage</th><th>Findings</th><th>Scope / Rules</th></tr></thead>
              <tbody>
                {doc.coverageRows.map((c, j) => <tr key={j}>
                  <td><b>{c.scanner}</b></td>
                  <td>{c.version}</td>
                  <td>{c.coverage}</td>
                  <td><b>{c.findings}</b></td>
                  <td>{c.rules}</td>
                </tr>)}
              </tbody>
            </table>
          ) : heading === 'File inventory' ? (
            <div className="rpt-inv-open">{tree.view}</div>
          ) : heading === 'Line-by-line findings' && props.result ? (
            <>
            {!printing&&all.length>0&&<div className="flex flex-wrap gap-2 items-center mb-4 text-sm">
              <select className="rs-select" aria-label="Finding severity" value={level} onChange={e=>setLevel(e.target.value)}><option value="">All severities</option>{Array.from(new Set(all.map(severityOf))).map(v=><option key={v}>{v}</option>)}</select>
              <select className="rs-select max-w-full" aria-label="Finding file" value={pathFilter} onChange={e=>setPath(e.target.value)}><option value="">All files</option>{Array.from(new Set(all.map(f=>f.file))).sort().map(v=><option key={v}>{v}</option>)}</select>
              <select className="rs-select" aria-label="Review status" value={review} onChange={e=>setReview(e.target.value)}><option value="">All statuses</option><option>Reviewed</option><option>Unreviewed</option></select>
              <select className="rs-select" aria-label="Sort findings" value={order} onChange={e=>setOrder(e.target.value)}><option>File name</option><option>Highest severity</option></select>
              <button className="chip" onClick={()=>{setLevel('');setPath('');setReview('');setOrder('File name')}}>Reset</button>
              <small className="w-full text-stone-500" role="status">{visible.length} of {all.length} findings. Summary and downloads include all findings.</small>
            </div>}
            {groupedLines.length ? <div className="lbl-files">
              {groupedLines.map(([path, items]) => {
                const topColor = items.some(f => f.tool === 'Gitleaks') ? '#881337' : (tones[items[0].severity] || '#0f172a')
                return <div key={path} className="lbl-file-group">
                  <div className="lbl-file-head">
                    <div className="lbl-file-head-left">
                      <i className="lbl-file-head-dot" style={{ background: topColor }}/>
                      <strong>{path}</strong>
                    </div>
                    <span>{findingsCount(items.length)}</span>
                  </div>
                  <div className="lbl-timeline">
                    {items.map((f, k) => {
                      const sev = f.tool === 'Gitleaks' ? 'Secret' : f.severity
                      const tone = f.tool === 'Gitleaks' ? '#881337' : (tones[f.severity] || '#475569')
                      return <div key={k} className="lbl-entry" style={{ borderLeftColor: tone }}>
                        <span className="lbl-ln">L{f.line ?? '—'}</span>
                        <div className="lbl-body">
                          <p className="lbl-msg">{f.message}</p>
                          <div className="lbl-sub">
                            <span>{f.tool}</span>
                            <code>{f.rule}</code>
                            <span>{f.category}</span><span>{statusOf(f)}</span>
                          </div>
                        </div>
                        <div className="lbl-right">
                          <span className="lbl-sev" style={{ color: tone, background: 'color-mix(in srgb,' + tone + ' 11%,#fff)', borderColor: 'color-mix(in srgb,' + tone + ' 30%,#fff)' }}>{sev}</span>
                          {f.originalSeverity != null && <span className="lbl-orig">orig: {f.originalSeverity}</span>}
                        </div>
                      </div>
                    })}
                  </div>
                </div>
              })}
            </div> : <p>{all.length?'No matching findings.':'No findings reported. Review the coverage and limitations below.'}</p>}
            </>
          ) : isAI ? (
            <>
              <p className="ai-disclaimer">Separate from deterministic scanner evidence above. AI replies are guidance only and must be verified against the tool findings.</p>
              {doc.aiEntries.length ? <div className="ai-entry-list">
                {doc.aiEntries.map((entry, idx) => <article key={idx} className="ai-entry-card">
                  <div className="ai-entry-head">
                    <strong>{entry.label}</strong>
                    <span className="ai-scope-pill" data-shared={entry.shared}>{entry.scope}</span>
                    <span className="ai-entry-meta">{entry.meta}</span>
                  </div>
                  {entry.target && <div className="ai-entry-target">Finding: {entry.target}</div>}
                  {entry.question && <p className="ai-entry-question"><b>Question:</b> {entry.question}</p>}
                  <div className="ai-entry-body">{entry.body}</div>
                </article>)}
              </div> : <p>{summaryOnly ? 'AI commentary is not stored in summary-only SQLite history. Open this report from the browser used for the scan.' : 'No AI summaries, rule explanations, or chat replies were recorded for this scan.'}</p>}
            </>
          ) : (
            <div className="rpt-scope-list">
              {rows.map((x, j) => <div key={j} className="rpt-scope-item"><b>{x.title}</b><p>{x.text}</p></div>)}
            </div>
          )}
        </section>
      })}

      <footer className="rpt-footer-note">
        <span>Generated locally by CodePulse · Static analysis report</span>
        <span>Raw source code and secret values are excluded from exports.</span>
      </footer>
    </div>
    <CelebrationModal data={celebrate} onClose={() => setCelebrate(null)} />
  </div>
}
