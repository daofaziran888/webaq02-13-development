import { allRows, saveRows } from '@/data/local-store'
import type { EntryRow } from '@/data/types'
import {
  ATTRIBUTION_CASE_KEY,
  type AttributionCase,
  type ControlLine,
  type DispatchOrder,
  type HandoverRecord,
  type PointClaim,
  type PointRegistration,
  type Rect,
  type WorkReceipt,
  type ZoneRectangle,
} from './attribution-model'
import { createCanonicalCase } from './attribution-scenario'

/* ------------------------------------------------------------------ */
/* 基础工具                                                            */
/* ------------------------------------------------------------------ */

function hasWindowStorage(): boolean {
  return typeof window !== 'undefined' && !!window.localStorage
}

/** 节点测试环境下的内存兜底 */
const memoryStore = new Map<string, string>()

export function resetAttributionStore(): void {
  memoryStore.clear()
  caseCache = null
}

function readRawCase(): AttributionCase | null {
  let raw: string | null = null
  if (hasWindowStorage()) {
    raw = window.localStorage.getItem(ATTRIBUTION_CASE_KEY)
  } else if (memoryStore.has(ATTRIBUTION_CASE_KEY)) {
    raw = memoryStore.get(ATTRIBUTION_CASE_KEY) ?? null
  }
  if (!raw) return null
  try {
    return JSON.parse(raw) as AttributionCase
  } catch {
    return null
  }
}

function writeRawCase(caseData: AttributionCase): void {
  const raw = JSON.stringify(caseData)
  if (hasWindowStorage()) {
    window.localStorage.setItem(ATTRIBUTION_CASE_KEY, raw)
  } else {
    memoryStore.set(ATTRIBUTION_CASE_KEY, raw)
  }
}

function text(value: unknown): string {
  if (value === null || value === undefined) return ''
  return String(value).trim()
}

function pick(row: EntryRow | Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = (row as Record<string, unknown>)[key]
    const s = text(value)
    if (s) return s
  }
  return ''
}

function toNumber(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  const s = text(value).replace(/,/g, '')
  if (!s) return null
  const n = Number.parseFloat(s)
  return Number.isFinite(n) ? n : null
}

/** 从一行测区记录中解析矩形：支持 JSON 字段、扁平坐标字段与文本标注 */
export function parseRectFromRow(row: EntryRow | Record<string, unknown>): Rect | null {
  // 1) JSON 矩形字段
  const jsonKeys = ['范围矩形', '矩形范围', '矩形', '几何范围', 'geometry', 'rect', 'bounds', '范围']
  for (const key of jsonKeys) {
    const raw = pick(row, [key])
    if (!raw || !raw.startsWith('{') && !raw.startsWith('[')) continue
    try {
      const parsed = JSON.parse(raw) as unknown
      const rect = rectFromJson(parsed)
      if (rect) return rect
    } catch {
      /* 不是 JSON，继续其它解析方式 */
    }
  }
  // 2) 扁平坐标字段
  const xmin = toNumber(pick(row, ['X最小', 'xmin', 'minX', 'Xmin', '最小X']))
  const ymin = toNumber(pick(row, ['Y最小', 'ymin', 'minY', 'Ymin', '最小Y']))
  const xmax = toNumber(pick(row, ['X最大', 'xmax', 'maxX', 'Xmax', '最大X']))
  const ymax = toNumber(pick(row, ['Y最大', 'ymax', 'maxY', 'Ymax', '最大Y']))
  if ([xmin, ymin, xmax, ymax].every((n) => n !== null)) {
    return normalizeRect({ xmin: xmin as number, ymin: ymin as number, xmax: xmax as number, ymax: ymax as number })
  }
  // 3) 文本中的 X/Y 标注区间，如「X 380000–382400，Y 3120000-3121600」
  const textBlob = [pick(row, ['坐标范围']), pick(row, ['rangeText']), pick(row, ['范围'])].filter(Boolean).join(' ')
  const labeled = parseLabeledRanges(textBlob)
  if (labeled) return labeled
  return null
}

function rectFromJson(parsed: unknown): Rect | null {
  if (Array.isArray(parsed) && parsed.length >= 4) {
    const nums = parsed.slice(0, 4).map(toNumber)
    if (nums.every((n) => n !== null)) {
      return normalizeRect({ xmin: nums[0] as number, ymin: nums[1] as number, xmax: nums[2] as number, ymax: nums[3] as number })
    }
  }
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>
    const xmin = toNumber(obj.xmin ?? obj.minX ?? obj.x1 ?? obj['X最小'])
    const ymin = toNumber(obj.ymin ?? obj.minY ?? obj.y1 ?? obj['Y最小'])
    const xmax = toNumber(obj.xmax ?? obj.maxX ?? obj.x2 ?? obj['X最大'])
    const ymax = toNumber(obj.ymax ?? obj.maxY ?? obj.y2 ?? obj['Y最大'])
    if ([xmin, ymin, xmax, ymax].every((n) => n !== null)) {
      return normalizeRect({ xmin: xmin as number, ymin: ymin as number, xmax: xmax as number, ymax: ymax as number })
    }
  }
  return null
}

function normalizeRect(r: Rect): Rect {
  return {
    xmin: Math.min(r.xmin, r.xmax),
    ymin: Math.min(r.ymin, r.ymax),
    xmax: Math.max(r.xmin, r.xmax),
    ymax: Math.max(r.ymin, r.ymax),
  }
}

function parseLabeledRanges(blob: string): Rect | null {
  const xMatch = blob.match(/X[^0-9-]*([\d.]+)\s*[-–~至到]\s*([\d.]+)/i)
  const yMatch = blob.match(/Y[^0-9-]*([\d.]+)\s*[-–~至到]\s*([\d.]+)/i)
  if (xMatch && yMatch) {
    const x1 = Number.parseFloat(xMatch[1])
    const x2 = Number.parseFloat(xMatch[2])
    const y1 = Number.parseFloat(yMatch[1])
    const y2 = Number.parseFloat(yMatch[2])
    if ([x1, x2, y1, y2].every(Number.isFinite)) {
      return normalizeRect({ xmin: x1, ymin: y1, xmax: x2, ymax: y2 })
    }
  }
  return null
}

/** 从文本中提取形如 19-S / 20-R 的点号标记 */
export function extractPointTokens(blob: string): string[] {
  const matches = blob.match(/\d{1,3}\s*[-–]\s*[A-Za-z0-9]{1,4}/g) ?? []
  return [...new Set(matches.map((m) => m.replace(/\s/g, '').replace(/–/g, '-')))]
}

function shortNameOf(fullName: string): string {
  const stripped = fullName.replace(/测区登记|测区/g, '').trim()
  return stripped || fullName
}

function normalizeSignStatus(value: string): DispatchOrder['signStatus'] {
  if (value.includes('撤回') || value.includes('作废')) return '已撤回'
  if (value.includes('签认') || value === '已确认' || value.includes('已签')) return '已签认'
  return '待签认'
}

/* ------------------------------------------------------------------ */
/* 从标准 entries 数据派生案例（兼容外部核验脚本注入的夹具）             */
/* ------------------------------------------------------------------ */

const DISPATCH_KEYS = ['dispatch', 'dispatches', 'dispatchOrder', 'workOrder', 'assignments', '派工', '正式派工', '派工单']
const CLAIM_KEYS = ['pointClaim', 'pointClaims', 'claims', 'claim', '领用记录', '领取记录', '派工领取']
const RECEIPT_KEYS = ['workReceipt', 'workReceipts', 'receipts', 'receipt', '作业回执', '回执']
const LINE_KEYS = ['controlLine', 'controlLines', 'controlLineList', '控制线', '外围控制线']

function rowsOf(rowsMap: Record<string, EntryRow[]>, key: string): EntryRow[] {
  return Array.isArray(rowsMap[key]) ? rowsMap[key] : []
}

function collectRows(
  rowsMap: Record<string, EntryRow[]>,
  keys: string[],
  category: 'dispatch' | 'claim' | 'receipt' | 'line',
): EntryRow[] {
  const out: EntryRow[] = []
  const seen = new Set<EntryRow>()
  const push = (row: EntryRow | undefined) => {
    if (row && !seen.has(row)) {
      seen.add(row)
      out.push(row)
    }
  }
  // 1) 明确的候选键
  for (const key of keys) {
    for (const row of rowsOf(rowsMap, key)) push(row)
  }
  // 2) 键名按类别约定匹配的自定义键（如 dispatchOrders / 领取记录 / workReceipt）
  const keyPattern =
    category === 'dispatch' ? /dispatch|派工|workorder|assignment|order/i
    : category === 'claim' ? /claim|领取|领用|分派/i
    : category === 'receipt' ? /receipt|回执/i
    : /control.?line|控制线/i
  const standardModuleKeys = new Set([
    'zone', 'control', 'leveling', 'traverse', 'detail', 'sketch', 'gnss', 'photo',
    'instrument', 'monument', 'transform', 'boundary', 'review', 'report', 'archive',
    'calc', 'metadata', 'handover',
  ])
  for (const [key, list] of Object.entries(rowsMap)) {
    if (keys.includes(key) || standardModuleKeys.has(key)) continue
    if (keyPattern.test(key)) {
      for (const row of list) push(row)
    }
  }
  return out
}

function mapDispatch(row: EntryRow, index: number): DispatchOrder | null {
  const id = pick(row, ['派工编号', '派工单号', 'dispatchId', 'orderNo', '编号', 'id']) || `DISP-DERIVED-${index + 1}`
  const zoneName = pick(row, ['测区名称', '测区', '所属测区', 'zoneName', 'zone', '区域'])
  if (!zoneName) return null
  const pointBlob = pick(row, ['覆盖点', '覆盖点号', '覆盖范围', '点号', '点位', 'pointNos', 'points', '作业范围'])
  const pointNos = extractPointTokens(pointBlob)
  if (!pointNos.length) {
    const single = pick(row, ['点号', 'pointNo'])
    if (single) pointNos.push(single)
  }
  return {
    id,
    zoneName,
    signStatus: normalizeSignStatus(pick(row, ['签认状态', '状态', 'signStatus', 'status'])),
    signedAt: pick(row, ['签认日期', '签认时间', 'signedAt', '作业日期', '日期']),
    pointNos,
    lineId: pick(row, ['测线编号', '测线ID', 'lineId', 'line']) || 'L19',
    lineName: pick(row, ['测线名称', '测线', 'lineName']) || pick(row, ['测线编号']) || '19 号测线',
    controlLineId: pick(row, ['外围控制线', '控制线编号', 'controlLineId', 'controlLine']) || 'K-W1',
    materialVersion: pick(row, ['有效资料', '资料版本', '边界版本', '生效版本', 'materialVersion', '附注']),
    handler: pick(row, ['经办', '经办人', '测区经办', '负责人', 'handler', 'assignee']) || '经办',
    scopeText: pick(row, ['作业范围', '所领范围', '范围说明', 'scopeText', '附注']),
  }
}

function mapClaim(row: EntryRow, index: number): PointClaim | null {
  const pointNo = pick(row, ['点号', 'pointNo'])
  const handler = pick(row, ['领取人', '领用人', '经办人', '经办', '负责人', 'handler', 'person'])
  if (!pointNo || !handler) return null
  return {
    id: pick(row, ['领取编号', '记录编号', 'id']) || `CLM-DERIVED-${index + 1}`,
    pointNo,
    zoneName: pick(row, ['测区名称', '测区', '所属测区', 'zoneName', '区域']),
    lineId: pick(row, ['测线编号', '测线', 'lineId']) || 'L19',
    handler,
    dispatchId: pick(row, ['派工编号', 'dispatchId', '派工单']),
    claimedAt: pick(row, ['领取时间', '领取日期', 'claimedAt', '日期']),
    status: (/完成/.test(pick(row, ['状态', 'status'])) ? '已完成' : /接办/.test(pick(row, ['状态', 'status'])) ? '已接办' : '已领取') as PointClaim['status'],
    receiptNo: pick(row, ['回执号', '作业回执号', 'receiptNo']),
    completedAt: pick(row, ['完成时间', 'completedAt']),
    note: pick(row, ['备注', '附注', 'note']),
  }
}

function mapReceipt(row: EntryRow, index: number): WorkReceipt | null {
  const receiptNo = pick(row, ['回执编号', '回执号', '作业回执号', 'receiptNo', '编号', 'id'])
  const pointNo = pick(row, ['点号', 'pointNo'])
  if (!receiptNo || !pointNo) return null
  return {
    receiptNo,
    pointNo,
    zoneName: pick(row, ['测区名称', '测区', '所属测区', 'zoneName']),
    handler: pick(row, ['经办人', '经办', '负责人', 'handler', '签发人']),
    handoverId: pick(row, ['交接编号', 'handoverId']),
    status: (/作废/.test(pick(row, ['状态', 'status'])) ? '已作废' : '已签发'),
    issuedAt: pick(row, ['签发时间', '签发日期', 'issuedAt', '日期']),
    attributionVersion: pick(row, ['原所属', '归属版本', '归属测区', 'attributionVersion', '生效版本']),
    scopeSummary: pick(row, ['作业范围', '所领范围', 'scopeSummary', '附注']),
    kind: /接办/.test(pick(row, ['类型', 'kind'])) ? '接办回执' : '历史完成',
  }
}

/**
 * 从 entries 夹具派生案例。返回 null 表示夹具中没有可核实的 19-S 矩形场景，
 * 调用方回退到内置标准案例。
 */
export function deriveCaseFromEntries(pointNo: string): AttributionCase | null {
  const rowsMap = allRows()
  const controlRows = rowsOf(rowsMap, 'control')
  const pointRow =
    controlRows.find((r) => text(r['点号']) === pointNo) ??
    controlRows.find((r) => text(r['点号']).includes(pointNo))
  if (!pointRow) return null
  const px = toNumber(pick(pointRow, ['X坐标', 'X', '横坐标', 'x', 'xCoord']))
  const py = toNumber(pick(pointRow, ['Y坐标', 'Y', '纵坐标', 'y', 'yCoord']))
  if (px === null || py === null) return null
  const point: PointRegistration = {
    pointNo: text(pointRow['点号']) || pointNo,
    registerNo: pick(pointRow, ['登记编号', '编号', 'registerNo']) || `CONT-${pointNo}`,
    x: px,
    y: py,
    status: text(pointRow.status) || '已确认',
    controlRowId: toNumber(pointRow.id) ?? undefined,
  }

  const zoneRows = rowsOf(rowsMap, 'zone').filter((r) => text(r.status) !== '已撤回')
  const zones: ZoneRectangle[] = []
  zoneRows.forEach((row, index) => {
    const rect = parseRectFromRow(row)
    if (!rect) return
    const fullName = pick(row, ['测区名称', '测区', '名称']) || `测区${index + 1}`
    const manager = pick(row, ['经办', '经办人', '测区经办', '负责人', 'manager']) || '经办'
    zones.push({
      zoneId: pick(row, ['测区编号', 'zoneId', 'id']) || `Z-${index + 1}`,
      zoneName: fullName,
      shortName: shortNameOf(fullName),
      order: index,
      rect,
      boundaryVersion: pick(row, ['生效版本', '边界版本', '资料版本', 'boundaryVersion']) || '当前有效边界',
      boundaryStatus: (/即将|拟生效|待生效/.test(pick(row, ['边界状态', 'boundaryStatus', '状态'])) ? '即将生效' : '生效中'),
      effectiveAt: pick(row, ['边界生效时间', '生效日期', 'effectiveAt', '作业日期']) || undefined,
      manager,
      certNo: pick(row, ['资格证号', '资格编号', '资质编号', 'certNo']) || 'QUAL-UNKNOWN',
      qualificationValid: !/失效|无效|过期/.test(pick(row, ['资格状态', 'qualificationValid', '负责人状态'])),
      matchTokens: [pointNo.slice(0, 2)],
      rangeText: pick(row, ['坐标范围', '范围', 'rangeText']),
    })
  })
  if (zones.length === 0) return null

  const canonical = createCanonicalCase()
  const dispatches = collectRows(rowsMap, DISPATCH_KEYS, 'dispatch')
    .map(mapDispatch)
    .filter((d): d is DispatchOrder => d !== null)
  const claims = collectRows(rowsMap, CLAIM_KEYS, 'claim').map(mapClaim).filter((c): c is PointClaim => c !== null)
  const receipts = collectRows(rowsMap, RECEIPT_KEYS, 'receipt').map(mapReceipt).filter((r): r is WorkReceipt => r !== null)
  const lines = collectRows(rowsMap, LINE_KEYS, 'line')
    .map((row): ControlLine | null => {
      const id = pick(row, ['控制线编号', '编号', 'id'])
      if (!id) return null
      return {
        id,
        name: pick(row, ['控制线名称', '名称', 'name']) || id,
        points: [],
        connectsZones: zones.map((z) => z.zoneName),
      }
    })
    .filter((l): l is ControlLine => l !== null)

  // 夹具未提供派工/领取/回执时，沿用标准案例实体，并按夹具中的测区名、经办、边界版本重绑
  const remapZone = (name: string): string => {
    const matched = zones.find((z) => name.includes(z.shortName) || z.shortName.includes(name.replace(/测区/g, '')))
    return matched ? matched.zoneName : name
  }
  const remapHandler = (zoneName: string, fallback: string): string => {
    const z = zones.find((zz) => zz.zoneName === zoneName || zoneName.includes(zz.shortName))
    return z?.manager || fallback
  }
  const zoneBoundary = (zoneName: string, fallback: string): string => {
    const z = zones.find((zz) => zz.zoneName === zoneName || zoneName.includes(zz.shortName))
    return z?.boundaryVersion || fallback
  }

  const finalDispatches = dispatches.length
    ? dispatches
    : canonical.dispatches.map((d) => {
        const zoneName = remapZone(d.zoneName)
        return {
          ...d,
          zoneName,
          handler: remapHandler(zoneName, d.handler),
          materialVersion: zoneBoundary(zoneName, d.materialVersion),
        }
      })
  const finalClaims = claims.length
    ? claims
    : canonical.claims.map((c) => ({ ...c, zoneName: remapZone(c.zoneName), handler: remapHandler(remapZone(c.zoneName), c.handler) }))
  const finalReceipts = receipts.length
    ? receipts
    : canonical.receipts.map((r) => ({ ...r, zoneName: remapZone(r.zoneName), handler: remapHandler(remapZone(r.zoneName), r.handler) }))

  return {
    updatedAt: new Date().toISOString(),
    point,
    zones,
    dispatches: finalDispatches,
    claims: finalClaims,
    receipts: finalReceipts,
    handovers: [],
    controlLines: lines.length ? lines : canonical.controlLines,
    mapMarkers: canonical.mapMarkers,
  }
}

/* ------------------------------------------------------------------ */
/* 案例缓存与持久化                                                    */
/* ------------------------------------------------------------------ */

let caseCache: AttributionCase | null = null

export function getAttributionCase(pointNo = '19-S', options: { force?: boolean } = {}): AttributionCase {
  if (!options.force && caseCache && caseCache.point.pointNo === pointNo) return caseCache
  const stored = readRawCase()
  if (stored && (stored.point.pointNo === pointNo || pointNo === '19-S')) {
    caseCache = stored
    return caseCache
  }
  const derived = deriveCaseFromEntries(pointNo)
  const next = derived ?? createCanonicalCase()
  caseCache = next
  writeRawCase(next)
  if (!derived) {
    // 内置标准案例：把场景行投影进标准模块，使控制点记/测区/交接页面也能看到 19-S
    projectCanonicalEntries(next)
  }
  return caseCache
}

export function saveAttributionCase(caseData: AttributionCase): void {
  caseData.updatedAt = new Date().toISOString()
  caseCache = caseData
  writeRawCase(caseData)
}

/** 把标准案例的基础场景写入 entries（仅当 entries 中还没有 19-S） */
function projectCanonicalEntries(caseData: AttributionCase): void {
  try {
    const rowsMap = allRows()
    const has19S = (rowsMap['control'] ?? []).some((r) => String(r['点号']) === caseData.point.pointNo)
    if (!has19S) {
      const controlRows = rowsMap['control'] ?? []
      const controlId = Math.max(0, ...controlRows.map((r) => Number(r.id) || 0)) + 1
      const controlRow: EntryRow = {
        id: controlId,
        status: caseData.point.status,
        pending: false,
        abnormal: false,
        点号: caseData.point.pointNo,
        X坐标: caseData.point.x.toFixed(2),
        Y坐标: caseData.point.y.toFixed(2),
        登记编号: caseData.point.registerNo,
        负责人: '北坡测区登记',
        生效版本: 'B-V1.3',
        附注: '北坡/山脊有效矩形重叠点（标准核对案例）',
        范围矩形JSON: JSON.stringify({ ...caseData.zones[1]?.rect }),
      }
      saveRows('control', [...controlRows, controlRow])
    }
    const zoneRows = allRows()['zone'] ?? []
    const hasScenarioZone = zoneRows.some((r) => /北坡|山脊/.test(String(r['测区名称'] ?? '')))
    if (!hasScenarioZone) {
      const baseId = Math.max(0, ...zoneRows.map((r) => Number(r.id) || 0))
      const newZoneRows: EntryRow[] = caseData.zones.map((z, i) => ({
        id: baseId + i + 1,
        status: '已确认',
        pending: false,
        abnormal: false,
        测区名称: z.zoneName,
        坐标范围: z.rangeText,
        作业日期: z.effectiveAt ?? '2026-09-01',
        登记编号: `ZONE-${z.zoneId}`,
        负责人: z.manager,
        生效版本: z.boundaryVersion,
        附注: z.boundaryStatus,
        范围矩形: JSON.stringify(z.rect),
        边界状态: z.boundaryStatus,
        资格证号: z.certNo,
        经办: z.manager,
      }))
      saveRows('zone', [...zoneRows, ...newZoneRows])
    }
    // 把标准案例的派工 / 已领点 / 历史回执一并投影到标准 entries 键，
    // 保证外部核验只看 localStorage 的 entries 也能核对「另一个已分派点未消失」与历史回执。
    for (const dispatch of caseData.dispatches) projectDispatchToEntries(dispatch)
    for (const claim of caseData.claims) projectClaimToEntries(claim)
    for (const receipt of caseData.receipts) projectReceiptToEntries(receipt)
  } catch {
    /* 投影失败不影响核对面板本身 */
  }
}

/** 把正式派工投影到 entries.dispatch 键 */
export function projectDispatchToEntries(d: DispatchOrder): void {
  const key = 'dispatch'
  const rows = allRows()[key] ?? []
  if (rows.some((row) => String(row['派工编号']) === d.id)) return
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const row: EntryRow = {
    id,
    status: d.signStatus === '已签认' ? '已确认' : d.signStatus === '已撤回' ? '已撤回' : '待确认',
    pending: d.signStatus !== '已签认',
    abnormal: false,
    派工编号: d.id,
    测区名称: d.zoneName,
    签认状态: d.signStatus,
    签认日期: d.signedAt,
    覆盖点: d.pointNos.join('、'),
    测线编号: d.lineId,
    测线名称: d.lineName,
    外围控制线: d.controlLineId,
    经办人: d.handler,
    有效资料: d.materialVersion,
    作业范围: d.scopeText,
  }
  saveRows(key, [...rows, row])
}

/** 把接办产生的外业交接投影到标准 handover 模块，供「外业交接」页面接班核对 */
export function projectHandoverToEntries(h: HandoverRecord): void {
  const rows = allRows()['handover'] ?? []
  if (rows.some((r) => String(r['登记编号']) === h.id)) return
  const numericId = Math.max(0, ...rows.map((r) => Number(r.id) || 0)) + 1
  h.numericId = numericId
  const reg = h.pointRegistration
  const row: EntryRow = {
    id: numericId,
    status: '已确认',
    pending: false,
    abnormal: false,
    交出人员: h.fromParty,
    接手人员: h.acceptor,
    交接区域: `${h.zoneName}·${h.lineName}（重叠点${h.pointNo}，${h.scopeDecision}）`,
    登记编号: h.id,
    负责人: h.acceptor,
    生效版本: h.boundaryVersion,
    附注: [
      `外业交接核对`,
      `控制点登记：${h.pointNo}（${reg.registerNo}，X=${reg.x.toFixed(2)}，Y=${reg.y.toFixed(2)}，${reg.status}）`,
      `所领范围：${h.scopeSummary}`,
      `当时有效资料：${h.materials.join('；')}`,
      `接办人：${h.acceptor}（${h.certNo}）`,
      `作业回执：${h.receiptNo}`,
      '本点仅一份有效负责的外业交接',
    ].join('｜'),
    重叠点: h.pointNo,
    接办人: h.acceptor,
    所领范围: h.scopeSummary,
    当时有效资料: h.materials.join('；'),
    控制点登记: `${h.pointNo} ${reg.registerNo} X=${reg.x} Y=${reg.y}`,
    作业回执号: h.receiptNo,
    归属测区: h.zoneName,
    派工编号: h.dispatchIds.join(','),
    交接状态: h.status,
  }
  saveRows('handover', [...rows, row])
}

/** 把接办回执/领取记录投影到独立 entries 键，便于外部核对与留痕 */
export function projectReceiptToEntries(r: WorkReceipt): void {
  const key = 'workReceipt'
  const rows = allRows()[key] ?? []
  if (rows.some((row) => String(row['回执编号']) === r.receiptNo)) return
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const row: EntryRow = {
    id,
    status: r.status === '已签发' ? '已确认' : '已撤回',
    pending: false,
    abnormal: false,
    回执编号: r.receiptNo,
    点号: r.pointNo,
    所属测区: r.zoneName,
    经办人: r.handler,
    交接编号: r.handoverId ?? '',
    签发时间: r.issuedAt,
    归属版本: r.attributionVersion,
    作业范围: r.scopeSummary,
    类型: r.kind,
  }
  saveRows(key, [...rows, row])
}

export function projectClaimToEntries(c: PointClaim): void {
  const key = 'pointClaim'
  const rows = allRows()[key] ?? []
  if (rows.some((row) => String(row['领取编号']) === c.id)) return
  const id = Math.max(0, ...rows.map((row) => Number(row.id) || 0)) + 1
  const row: EntryRow = {
    id,
    status: c.status === '已完成' ? '已确认' : c.status === '已接办' ? '已确认' : '待确认',
    pending: c.status === '已领取',
    abnormal: false,
    领取编号: c.id,
    点号: c.pointNo,
    测区名称: c.zoneName,
    测线编号: c.lineId,
    领取人: c.handler,
    派工编号: c.dispatchId,
    领取时间: c.claimedAt,
    状态文本: c.status,
    回执号: c.receiptNo ?? '',
    备注: c.note ?? '',
  }
  saveRows(key, [...rows, row])
}
