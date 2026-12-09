import type { EntryRow } from './types'
import { MODULES } from './modules'

/**
 * 示例数据：首次打开时播种，之后浏览器里的改动优先，重置才会回到这份。
 *
 * 这里只保留各模块三种状态（草稿 / 待确认 / 已确认）的最小样例行，
 * 避免大段重复占位文本进入控制点生产页的首次脚本传输；
 * 19-S 重叠点归属核对场景由 `src/data/attribution-scenario.ts`
 * （归属核对面板按需加载）或外部核验注入的 localStorage 夹具提供。
 */

const STATUS_PATTERN: Array<{ status: EntryRow['status']; pending: boolean; abnormal: boolean }> = [
  { status: '草稿', pending: true, abnormal: false },
  { status: '待确认', pending: true, abnormal: true },
  { status: '已确认', pending: false, abnormal: false },
]

const CODE_PREFIX: Record<string, string> = {
  zone: 'ZONE',
  control: 'CONT',
  leveling: 'LEVE',
  traverse: 'TRAV',
  detail: 'DETA',
  sketch: 'SKET',
  gnss: 'GNSS',
  photo: 'PHOT',
  instrument: 'INST',
  monument: 'MONU',
  transform: 'TRAN',
  boundary: 'BOUN',
  review: 'REVI',
  report: 'REPO',
  archive: 'ARCH',
  calc: 'CALC',
  metadata: 'META',
  handover: 'HAND',
}

function sampleValue(field: string, index: number, key: string): string {
  if (field === '登记编号') return `${CODE_PREFIX[key] ?? key.toUpperCase()}-${String(index + 1).padStart(4, '0')}`
  if (field === '负责人') return `经办${index + 1}`
  if (field.includes('日期')) return `2026-09-0${index + 1}`
  if (field === '生效版本') return `V1.${index}`
  if (field.includes('坐标') || field.startsWith('X') || field.startsWith('Y')) return String(381000 + index * 120)
  if (/数量|精度|角度|水平角|高差|距离|参数|天数/.test(field)) return String((index + 1) * 10)
  return `样例${index + 1}`
}

function compactRows(key: string): EntryRow[] {
  const meta = MODULES.find((item) => item.key === key)
  const fields = meta?.fields ?? []
  return STATUS_PATTERN.map((pattern, index) => {
    const row: EntryRow = {
      id: index + 1,
      status: pattern.status,
      pending: pattern.pending,
      abnormal: pattern.abnormal,
    }
    for (const field of fields) {
      row[field] = sampleValue(field, index, key)
    }
    return row
  })
}

export const SEED_ROWS: Record<string, EntryRow[]> = Object.fromEntries(
  MODULES.map((module) => [module.key, compactRows(module.key)]),
)
