/**
 * 控制点归属核对领域逻辑
 *
 * 三条不可破坏的业务不变量：
 * 1. 归属结论以控制点登记坐标 + 全部「有效矩形」几何核对为准，不按登记排序首匹配；
 * 2. 同一个重叠点只允许一份有效负责的外业交接、一张接办作业回执（事务内复查锁）；
 * 3. 已合法分派/已完成的点位（如吴工已领的 19-A）及其回执原样保留，
 *    重新办理重叠点只追加新的交接与回执，不改写历史所属。
 */
import { listRows } from '@/data/local-store'
import {
  getAttributionCase,
  projectClaimToEntries,
  projectHandoverToEntries,
  projectReceiptToEntries,
  saveAttributionCase,
} from '@/data/attribution-store'
import type {
  AcceptResult,
  ActorOption,
  AttributionCase,
  AttributionConclusion,
  ClaimPermission,
  HandoverRecord,
  PointClaim,
  PointRegistration,
  Rect,
  WorkReceipt,
} from '@/data/attribution-model'

/* ------------------------------------------------------------------ */
/* 几何                                                                */
/* ------------------------------------------------------------------ */

export function rectContains(rect: Rect, point: { x: number; y: number }, tolerance = 0): boolean {
  return (
    point.x >= rect.xmin - tolerance &&
    point.x <= rect.xmax + tolerance &&
    point.y >= rect.ymin - tolerance &&
    point.y <= rect.ymax + tolerance
  )
}

export function rectIntersection(a: Rect, b: Rect): Rect | null {
  const r: Rect = {
    xmin: Math.max(a.xmin, b.xmin),
    ymin: Math.max(a.ymin, b.ymin),
    xmax: Math.min(a.xmax, b.xmax),
    ymax: Math.min(a.ymax, b.ymax),
  }
  return r.xmax >= r.xmin && r.ymax >= r.ymin ? r : null
}

export function rectLabel(rect: Rect): string {
  const f = (n: number) => Math.round(n).toLocaleString('en-US')
  return `X ${f(rect.xmin)}–${f(rect.xmax)}，Y ${f(rect.ymin)}–${f(rect.ymax)}`
}

/* ------------------------------------------------------------------ */
/* 案例查询                                                            */
/* ------------------------------------------------------------------ */

function cloneCase(caseData: AttributionCase): AttributionCase {
  return JSON.parse(JSON.stringify(caseData)) as AttributionCase
}

export function coordinatesFor(caseData: AttributionCase, pointNo: string): { x: number; y: number } | null {
  if (caseData.point.pointNo === pointNo) return { x: caseData.point.x, y: caseData.point.y }
  const row = listRows('control').find((r) => String(r['点号']) === pointNo)
  if (!row) return null
  const x = Number.parseFloat(String(row['X坐标']))
  const y = Number.parseFloat(String(row['Y坐标']))
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null
}

export function pointRegistrationFor(caseData: AttributionCase, pointNo: string): PointRegistration | null {
  if (caseData.point.pointNo === pointNo) return caseData.point
  const row = listRows('control').find((r) => String(r['点号']) === pointNo)
  if (!row) return null
  const x = Number.parseFloat(String(row['X坐标']))
  const y = Number.parseFloat(String(row['Y坐标']))
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null
  return {
    pointNo,
    registerNo: String(row['登记编号'] ?? `CONT-${pointNo}`),
    x,
    y,
    status: String(row.status ?? '已确认'),
    controlRowId: Number(row.id) || undefined,
  }
}

export function latestValidHandover(caseData: AttributionCase, pointNo: string): HandoverRecord | null {
  const valid = caseData.handovers
    .filter((h) => h.pointNo === pointNo && h.status === '有效')
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))
  return valid[0] ?? null
}

export function buildActorOptions(caseData: AttributionCase): ActorOption[] {
  const options: ActorOption[] = []
  for (const zone of caseData.zones) {
    options.push({
      id: zone.manager,
      name: zone.manager,
      zoneName: zone.zoneName,
      certNo: zone.certNo,
      qualificationValid: zone.qualificationValid,
      role: `${zone.shortName}测区经办`,
    })
  }
  for (const dispatch of caseData.dispatches) {
    const exists = options.some((o) => o.name === dispatch.handler && o.zoneName === dispatch.zoneName)
    if (!exists) {
      options.push({
        id: dispatch.handler,
        name: dispatch.handler,
        zoneName: dispatch.zoneName,
        certNo: '',
        qualificationValid: true,
        role: `${dispatch.zoneName}派工经办`,
      })
    }
  }
  return options
}

export function findActorOption(caseData: AttributionCase, actorId: string): ActorOption | null {
  const options = buildActorOptions(caseData)
  return options.find((o) => o.id === actorId || o.name === actorId) ?? null
}

/** 旧生产页面的归属结论：按测区登记顺序做「坐标范围包含点号前缀」的首匹配 */
export function legacyFirstMatch(caseData: AttributionCase, pointNo: string): AttributionConclusion['legacy'] {
  const token = pointNo.slice(0, 2)
  for (const zone of caseData.zones) {
    const hit = zone.rangeText.includes(token) || zone.matchTokens.some((t) => t === token || zone.rangeText.includes(t))
    if (hit) {
      return {
        zoneName: zone.zoneName,
        shortName: zone.shortName,
        basis: `按测区登记顺序首匹配：「${zone.rangeText}」包含点号前缀「${token}」，且${zone.shortName}排在第 ${zone.order + 1} 位`,
      }
    }
  }
  return null
}

function signedCoveringDispatch(caseData: AttributionCase, zoneName: string, pointNo: string) {
  return caseData.dispatches.find(
    (d) => d.zoneName === zoneName && d.signStatus === '已签认' && d.pointNos.includes(pointNo),
  ) ?? null
}

/** 归属结论：几何重叠核对 + 冲突判定 + 裁决建议 */
export function resolveAttribution(caseData: AttributionCase, pointNo: string = caseData.point.pointNo): AttributionConclusion {
  const coordinate = coordinatesFor(caseData, pointNo)
  const covering = coordinate ? caseData.zones.filter((z) => rectContains(z.rect, coordinate)) : []
  const overlap = covering.length >= 2
  const coveredBySignedDispatch = covering.filter((z) => signedCoveringDispatch(caseData, z.zoneName, pointNo))
  const conflict = overlap && coveredBySignedDispatch.length >= 2
  const legacy = legacyFirstMatch(caseData, pointNo)
  const activeHandover = latestValidHandover(caseData, pointNo)

  let recommendation: AttributionConclusion['recommendation'] = null
  if (covering.length > 0) {
    const candidates = covering
      .map((zone) => {
        const dispatch = signedCoveringDispatch(caseData, zone.zoneName, pointNo)
        const sameLineClaim = dispatch
          ? caseData.claims.find((c) => c.handler === zone.manager && c.lineId === dispatch.lineId) ?? null
          : null
        return { zone, dispatch, sameLineClaim }
      })
      .filter((c) => c.dispatch && c.zone.qualificationValid)
    candidates.sort((a, b) => {
      const lineScore = Number(!!b.sameLineClaim) - Number(!!a.sameLineClaim)
      if (lineScore !== 0) return lineScore
      const effectiveScore = Number(b.zone.boundaryStatus === '生效中') - Number(a.zone.boundaryStatus === '生效中')
      if (effectiveScore !== 0) return effectiveScore
      return a.zone.order - b.zone.order
    })
    const winner = candidates[0]
    if (winner?.dispatch) {
      const reasons: string[] = []
      if (winner.sameLineClaim) {
        reasons.push(`${winner.zone.manager}已在同一测线 ${winner.dispatch.lineId} 合法领取点 ${winner.sameLineClaim.pointNo}`)
      }
      reasons.push(`派工 ${winner.dispatch.id} 已签认且覆盖 ${pointNo}`)
      reasons.push('接办后由其延续完整测线；另一测区只保留已分派点')
      recommendation = {
        actor: winner.zone.manager,
        zoneName: winner.zone.zoneName,
        certNo: winner.zone.certNo,
        lineId: winner.dispatch.lineId,
        reason: reasons.join('；'),
        scopeDecision: '完整走测线',
      }
    }
  }

  const rule =
    '以控制点登记坐标核对全部有效矩形，不按登记排序首匹配；' +
    '矩形重叠时再核对各测区已签认且仍覆盖该点的正式派工与经办资格；' +
    '同一测线已有合法领取点的经办优先延续完整测线；' +
    '同一重叠点只保留一份有效负责的外业交接与一张接办作业回执，历史完成点位的原所属与回执不变。'

  return {
    pointNo,
    found: !!pointRegistrationFor(caseData, pointNo),
    coordinate,
    covering,
    overlap,
    conflict,
    legacy,
    legacyText: legacy ? `控制点 ${pointNo} 归属测区 ${legacy.shortName}` : `控制点 ${pointNo} 未按旧规则匹配到测区`,
    rule,
    recommendation,
    activeHandover,
  }
}

/** 从归属结论查询某经办的领用权限与可办理作业范围（两区均可查阅） */
export function queryClaimPermission(
  caseData: AttributionCase,
  pointNo: string,
  actorId: string,
): ClaimPermission | null {
  const actor = findActorOption(caseData, actorId)
  if (!actor) return null
  const zone =
    caseData.zones.find((z) => z.zoneName === actor.zoneName) ??
    caseData.zones.find((z) => z.manager === actor.name) ??
    null
  const dispatch =
    caseData.dispatches.find((d) => d.zoneName === actor.zoneName && d.signStatus === '已签认' && d.pointNos.includes(pointNo)) ??
    caseData.dispatches.find((d) => d.handler === actor.name && d.signStatus === '已签认' && d.pointNos.includes(pointNo)) ??
    null
  const existing = latestValidHandover(caseData, pointNo)
  const sameLineClaims = caseData.claims.filter((c) => c.handler === actor.name && (!dispatch || c.lineId === dispatch.lineId))

  const reasons: string[] = []
  let blockCode: ClaimPermission['blockCode'] = null
  let canClaim = true

  const qualified = actor.qualificationValid && (zone ? zone.qualificationValid : true)
  if (!qualified) {
    canClaim = false
    blockCode = 'NO_QUALIFICATION'
    reasons.push(`${actor.name} 的${actor.role}资格已失效，不能办理接办`)
  } else {
    reasons.push(`经办资格有效（${actor.certNo || '资格证待登记'}，${actor.zoneName}）`)
  }

  if (!dispatch) {
    canClaim = false
    if (!blockCode) blockCode = 'NO_SIGNED_DISPATCH'
    reasons.push(`未查到 ${actor.zoneName} 已签认且仍覆盖 ${pointNo} 的正式派工`)
  } else {
    reasons.push(`正式派工 ${dispatch.id} 已签认（${dispatch.signedAt || '日期未登记'}），覆盖 ${pointNo}，对应 ${dispatch.lineName}（${dispatch.lineId}）`)
  }

  if (existing) {
    if (existing.acceptor === actor.name) {
      canClaim = false
      blockCode = 'ALREADY_ACCEPTED'
      reasons.push(`${pointNo} 已由 ${existing.acceptor} 接办（交接 ${existing.id}，回执 ${existing.receiptNo}），同一经办不重复签发回执`)
    } else {
      canClaim = false
      blockCode = 'EXCLUSIVE_HANDOVER'
      reasons.push(`${pointNo} 已有唯一有效外业交接：${existing.acceptor}（${existing.zoneName}，${existing.id}）；${actor.name} 仅可共享查阅，不能再取得该点回执`)
    }
  } else if (canClaim) {
    reasons.push('当前无该点的有效负责交接，资格与派工齐备，可提交唯一接办')
  }

  const dispatchedPoints = dispatch?.pointNos ?? []
  const claimedPoints = sameLineClaims.map((c) => c.pointNo)
  const lineId = dispatch?.lineId ?? ''
  const lineName = dispatch?.lineName ?? ''
  const awardPoints = [...new Set([...claimedPoints, ...dispatchedPoints])]
  const awardedText = dispatch
    ? `${actor.zoneName} · ${lineName}（${lineId}）作业范围：${awardPoints.join(' → ')}；本次接领重叠点 ${pointNo} 后按当前可核实矩形继续，衔接外围控制线 ${dispatch.controlLineId}`
    : `${actor.zoneName}：暂无可核对的派工作业范围`

  const otherZone = caseData.zones.find((z) => z.zoneName !== actor.zoneName) ?? null
  const otherDispatch = otherZone
    ? caseData.dispatches.find((d) => d.zoneName === otherZone.zoneName && d.signStatus === '已签认') ?? null
    : null
  const retainedPoints = (otherDispatch?.pointNos ?? []).filter((p) => p !== pointNo)
  const retainedText = otherDispatch
    ? `${otherDispatch.zoneName}（经办 ${otherDispatch.handler}）只保留已分派点：${retainedPoints.length ? retainedPoints.join('、') : '无'}；不再取得 ${pointNo} 的作业回执`
    : '另一测区仅保留其已合法分派的点位'

  return {
    actor,
    canView: true,
    canClaim,
    reasons,
    blockCode,
    scope: {
      lineId,
      lineName,
      dispatchedPoints,
      claimedPoints,
      awardedText,
      retainedText,
    },
  }
}

/* ------------------------------------------------------------------ */
/* 接办事务（核心不变量）                                               */
/* ------------------------------------------------------------------ */

export interface AcceptInput {
  pointNo: string
  actorId: string
  /** 测试/固定时间用 */
  now?: string
}

function dayStamp(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

function pointToken(pointNo: string): string {
  return pointNo.replace(/[^A-Za-z0-9]/g, '')
}

/**
 * 在案例草稿上执行接办事务（不触达存储，便于单测）。
 * 成功时向案例追加唯一交接/回执/领取记录并返回结果；失败时不修改案例。
 */
export function commitAcceptance(caseData: AttributionCase, input: AcceptInput): AcceptResult {
  const pointNo = input.pointNo
  const registration = pointRegistrationFor(caseData, pointNo)
  if (!registration) {
    return { ok: false, code: 'POINT_NOT_FOUND', message: `控制点登记中找不到 ${pointNo}，不能办理接办` }
  }
  const actor = findActorOption(caseData, input.actorId)
  if (!actor) {
    return { ok: false, code: 'ACTOR_NOT_FOUND', message: `未找到经办 ${input.actorId} 的资格信息` }
  }

  // 复查唯一有效交接（事务内锁）：同经办幂等返回，异经办拒绝
  const existing = latestValidHandover(caseData, pointNo)
  if (existing) {
    if (existing.acceptor === actor.name) {
      const receipt = caseData.receipts.find((r) => r.receiptNo === existing.receiptNo)
      return {
        ok: true,
        code: 'ALREADY_ACCEPTED',
        message: `${pointNo} 已由 ${existing.acceptor} 接办（交接 ${existing.id}），作业回执 ${existing.receiptNo} 已存在，本次不重复签发`,
        handover: existing,
        receipt,
      }
    }
    return {
      ok: false,
      code: 'EXCLUSIVE_HANDOVER_EXISTS',
      message: `${pointNo} 已有唯一有效外业交接：${existing.acceptor}（${existing.zoneName}，${existing.id}）。${actor.name} 不能同时取得该点作业回执`,
      handover: existing,
    }
  }

  const permission = queryClaimPermission(caseData, pointNo, actor.id)
  if (!permission || !permission.canClaim) {
    return { ok: false, code: 'NO_CLAIM_PERMISSION', message: permission?.reasons.join('；') ?? '没有领用权限' }
  }

  const zone = caseData.zones.find((z) => z.zoneName === actor.zoneName) ??
    caseData.zones.find((z) => z.manager === actor.name)
  const dispatch = caseData.dispatches.find(
    (d) => d.zoneName === actor.zoneName && d.signStatus === '已签认' && d.pointNos.includes(pointNo),
  )
  if (!zone || !dispatch) {
    return { ok: false, code: 'NO_CLAIM_PERMISSION', message: '归属矩形或签认派工核对失败，不能办理接办' }
  }

  const nowIso = input.now ?? new Date().toISOString()
  const date = new Date(nowIso)
  const day = dayStamp(Number.isNaN(date.getTime()) ? new Date() : date)
  const seq = String(caseData.handovers.filter((h) => h.pointNo === pointNo).length + 1).padStart(2, '0')
  const token = pointToken(pointNo)
  const handoverId = `HAND-${token}-${day}-${seq}`
  const receiptNo = `RCPT-${token}-${day}-${seq}`

  const sameLineClaim = caseData.claims.find(
    (c) => c.handler === actor.name && c.lineId === dispatch.lineId && c.pointNo !== pointNo,
  )
  const scopeDecision: HandoverRecord['scopeDecision'] = sameLineClaim ? '完整走测线' : '重叠点接办'

  const otherZone = caseData.zones.find((z) => z.zoneName !== zone.zoneName) ?? null
  const otherDispatch = otherZone
    ? caseData.dispatches.find((d) => d.zoneName === otherZone.zoneName && d.signStatus === '已签认') ?? null
    : null
  const loserRetainedPoints = (otherDispatch?.pointNos ?? []).filter((p) => p !== pointNo)

  const materials = [
    `${zone.boundaryVersion}（有效矩形：${rectLabel(zone.rect)}）`,
    `正式派工 ${dispatch.id}（${dispatch.signStatus}，${dispatch.signedAt || '日期未登记'} 签认，覆盖 ${pointNo}）`,
    `外围控制线 ${dispatch.controlLineId}`,
    '现场路线图册：北岭步道（北坡 / 山脊 / 东谷三段）',
  ]
  const scopeSummary = [
    `所领范围：${zone.zoneName} ${dispatch.lineName}（${dispatch.lineId}），派工覆盖 ${dispatch.pointNos.join('、')}`,
    `本次接领重叠点 ${pointNo}（登记坐标 X=${registration.x}，Y=${registration.y}，位于${zone.shortName}有效矩形）`,
    scopeDecision === '完整走测线' && sameLineClaim
      ? `凭同测线已合法领取的点 ${sameLineClaim.pointNo} 延续，由${actor.name}完整走 ${dispatch.lineId} 测线`
      : '按当前可核实矩形与派工范围作业',
    `衔接外围控制线 ${dispatch.controlLineId}`,
  ].join('；')

  const handover: HandoverRecord = {
    id: handoverId,
    pointNo,
    fromParty: `${zone.zoneName}派工交出方（${dispatch.id}）`,
    acceptor: actor.name,
    certNo: actor.certNo || zone.certNo,
    zoneName: zone.zoneName,
    lineId: dispatch.lineId,
    lineName: dispatch.lineName,
    scopeSummary,
    materials,
    pointRegistration: registration,
    boundaryVersion: zone.boundaryVersion,
    dispatchIds: [dispatch.id],
    receiptNo,
    status: '有效',
    createdAt: nowIso,
    scopeDecision,
    loserRetainedPoints,
  }
  const receipt: WorkReceipt = {
    receiptNo,
    pointNo,
    zoneName: zone.zoneName,
    handler: actor.name,
    handoverId,
    status: '已签发',
    issuedAt: nowIso,
    attributionVersion: zone.boundaryVersion,
    scopeSummary,
    kind: '接办回执',
  }
  const claim: PointClaim = {
    id: `CLM-${token}-${day}-${seq}`,
    pointNo,
    zoneName: zone.zoneName,
    lineId: dispatch.lineId,
    handler: actor.name,
    dispatchId: dispatch.id,
    claimedAt: nowIso,
    status: '已接办',
    receiptNo,
    note: `重叠点接办，关联外业交接 ${handoverId}`,
  }

  caseData.handovers.push(handover)
  caseData.receipts.push(receipt)
  caseData.claims.push(claim)

  return {
    ok: true,
    code: 'ACCEPTED',
    message: `接办成功：${actor.name}（${zone.zoneName}）取得 ${pointNo} 的唯一有效外业交接 ${handoverId} 与作业回执 ${receiptNo}；${
      scopeDecision === '完整走测线' ? `将继续完整走 ${dispatch.lineName}` : '按核对范围作业'
    }。另一测区仅保留已分派点。`,
    handover,
    receipt,
  }
}

/** UI / 浏览器控制台使用的持久化接办入口 */
export function acceptPointHandover(input: AcceptInput): AcceptResult {
  const current = getAttributionCase(input.pointNo)
  const draft = cloneCase(current)
  const result = commitAcceptance(draft, input)
  if (result.ok && result.code === 'ACCEPTED') {
    saveAttributionCase(draft)
    if (result.handover) projectHandoverToEntries(result.handover)
    if (result.receipt) projectReceiptToEntries(result.receipt)
    const newClaim = draft.claims[draft.claims.length - 1]
    if (newClaim) projectClaimToEntries(newClaim)
  }
  return result
}

/** 浏览器调试/外部脚本可调用的只读 + 办理 API（挂在 window 上，便于链路核验） */
export function installAttributionDebugApi(): void {
  if (typeof window === 'undefined') return
  const api = {
    case: (pointNo = '19-S') => getAttributionCase(pointNo),
    conclusion: (pointNo = '19-S') => resolveAttribution(getAttributionCase(pointNo), pointNo),
    permission: (pointNo = '19-S', actorId = '吴工') =>
      queryClaimPermission(getAttributionCase(pointNo), pointNo, actorId),
    accept: (pointNo = '19-S', actorId = '吴工') => acceptPointHandover({ pointNo, actorId }),
  }
  ;(window as unknown as { __surveyAttribution?: typeof api }).__surveyAttribution = api
}
