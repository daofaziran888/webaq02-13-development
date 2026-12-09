// @ts-nocheck
/**
 * 控制点 19-S 重叠归属核对 —— 领域不变量测试
 * 覆盖：矩形几何 / 排序首匹配缺陷复现 / 归属结论 / 领用权限 /
 *       唯一接办事务 / 幂等与排他 / 历史点与回执保留 / entries 投影 / 夹具派生。
 */
import { describe, it, expect, beforeEach } from 'vitest'
import { createCanonicalCase } from '../data/attribution-scenario'
import { resetAttributionStore, getAttributionCase } from '../data/attribution-store'
import { saveRows, listRows } from '../data/local-store'
import {
  rectContains,
  rectIntersection,
  resolveAttribution,
  queryClaimPermission,
  commitAcceptance,
  acceptPointHandover,
} from '../domain/attribution'

const clone = (value) => JSON.parse(JSON.stringify(value))

describe('几何：有效矩形与重叠区', () => {
  const c = createCanonicalCase()
  it('19-S 坐标同时落在北坡与山脊矩形内', () => {
    const p = { x: c.point.x, y: c.point.y }
    expect(rectContains(c.zones[0].rect, p)).toBe(true) // 山脊（登记顺序第一）
    expect(rectContains(c.zones[1].rect, p)).toBe(true) // 北坡
  })
  it('两矩形交集包含 19-S', () => {
    const overlap = rectIntersection(c.zones[0].rect, c.zones[1].rect)
    expect(overlap).not.toBeNull()
    expect(rectContains(overlap, { x: 381800, y: 3121200 })).toBe(true)
  })
  it('矩形外的点不被包含', () => {
    expect(rectContains(c.zones[1].rect, { x: 390000, y: 3121200 })).toBe(false)
  })
})

describe('归属结论：复现排序首匹配并给出冲突裁决', () => {
  const c = createCanonicalCase()
  const conclusion = resolveAttribution(c, '19-S')

  it('识别为两个有效矩形重叠且存在派工冲突', () => {
    expect(conclusion.overlap).toBe(true)
    expect(conclusion.conflict).toBe(true)
    expect(conclusion.covering.map((z) => z.shortName).sort()).toEqual(['北坡', '山脊'])
  })

  it('旧逻辑按登记顺序首匹配得到山脊（缺陷复现）', () => {
    expect(conclusion.legacy).not.toBeNull()
    expect(conclusion.legacy.shortName).toBe('山脊')
    expect(conclusion.legacyText).toContain('归属测区 山脊')
  })

  it('裁决建议指向同测线已领点的吴工（北坡）完整走 L19', () => {
    expect(conclusion.recommendation).not.toBeNull()
    expect(conclusion.recommendation.actor).toBe('吴工')
    expect(conclusion.recommendation.zoneName).toBe('北坡测区')
    expect(conclusion.recommendation.lineId).toBe('L19')
    expect(conclusion.recommendation.scopeDecision).toBe('完整走测线')
  })
})

describe('领用权限与作业范围查询', () => {
  const c = createCanonicalCase()

  it('吴工具备权限：资格有效 + 北坡已签派工覆盖 19-S + 同测线已领 19-A', () => {
    const p = queryClaimPermission(c, '19-S', '吴工')
    expect(p).not.toBeNull()
    expect(p.canView).toBe(true)
    expect(p.canClaim).toBe(true)
    expect(p.blockCode).toBeNull()
    expect(p.reasons.join('；')).toContain('DISP-BP-2026-091')
    expect(p.scope.claimedPoints).toContain('19-A')
    expect(p.scope.awardedText).toContain('L19')
    expect(p.scope.retainedText).toContain('20-R')
  })

  it('山脊郑工在办理前也有资格与派工（两区共享查阅）', () => {
    const p = queryClaimPermission(c, '19-S', '郑工')
    expect(p.canView).toBe(true)
    expect(p.canClaim).toBe(true)
    expect(p.scope.dispatchedPoints).toEqual(expect.arrayContaining(['19-S', '20-R', '20-T']))
  })

  it('未知经办返回 null', () => {
    expect(queryClaimPermission(c, '19-S', '不存在的人')).toBeNull()
  })
})

describe('接办事务：唯一交接与回执不变量', () => {
  beforeEach(() => resetAttributionStore())

  it('吴工首次接办成功，生成唯一交接/回执，范围裁决为完整走测线', () => {
    const draft = clone(createCanonicalCase())
    const r = commitAcceptance(draft, { pointNo: '19-S', actorId: '吴工', now: '2026-12-09T10:00:00+08:00' })
    expect(r.ok).toBe(true)
    expect(r.code).toBe('ACCEPTED')
    expect(r.handover.id).toBe('HAND-19S-20261209-01')
    expect(r.receipt.receiptNo).toBe('RCPT-19S-20261209-01')
    expect(r.handover.acceptor).toBe('吴工')
    expect(r.handover.scopeDecision).toBe('完整走测线')
    expect(r.handover.loserRetainedPoints).toEqual(expect.arrayContaining(['20-R', '20-T']))
    expect(r.handover.loserRetainedPoints).not.toContain('19-S')

    const validH = draft.handovers.filter((h) => h.pointNo === '19-S' && h.status === '有效')
    const newR = draft.receipts.filter((r) => r.pointNo === '19-S' && r.kind === '接办回执')
    expect(validH).toHaveLength(1)
    expect(newR).toHaveLength(1)

    // 吴工已领的 19-A 与两条历史回执原样保留
    expect(draft.claims.some((c) => c.pointNo === '19-A' && c.handler === '吴工')).toBe(true)
    expect(draft.receipts.map((r) => r.receiptNo)).toEqual(
      expect.arrayContaining(['RCPT-19A-20261206-01', 'RCPT-20R-20261128-02', 'RCPT-19S-20261209-01']),
    )
    // 新增的 19-S 领取记录
    expect(draft.claims.some((c) => c.pointNo === '19-S' && c.status === '已接办')).toBe(true)
  })

  it('郑工随后提交被排他锁拒绝，不产生第二份交接/回执', () => {
    const draft = clone(createCanonicalCase())
    commitAcceptance(draft, { pointNo: '19-S', actorId: '吴工', now: '2026-12-09T10:00:00+08:00' })
    const r2 = commitAcceptance(draft, { pointNo: '19-S', actorId: '郑工', now: '2026-12-09T10:05:00+08:00' })
    expect(r2.ok).toBe(false)
    expect(r2.code).toBe('EXCLUSIVE_HANDOVER_EXISTS')
    expect(r2.message).toContain('吴工')
    expect(draft.handovers.filter((h) => h.pointNo === '19-S')).toHaveLength(1)
    expect(draft.receipts.filter((r) => r.pointNo === '19-S' && r.kind === '接办回执')).toHaveLength(1)
  })

  it('同一经办重复提交幂等，不重复签发', () => {
    const draft = clone(createCanonicalCase())
    commitAcceptance(draft, { pointNo: '19-S', actorId: '吴工', now: '2026-12-09T10:00:00+08:00' })
    const r3 = commitAcceptance(draft, { pointNo: '19-S', actorId: '吴工', now: '2026-12-09T11:00:00+08:00' })
    expect(r3.ok).toBe(true)
    expect(r3.code).toBe('ALREADY_ACCEPTED')
    expect(draft.handovers.filter((h) => h.pointNo === '19-S')).toHaveLength(1)
    expect(draft.receipts.filter((r) => r.receiptNo.startsWith('RCPT-19S'))).toHaveLength(1)
  })

  it('找不到控制点或经办时拒绝', () => {
    const draft = clone(createCanonicalCase())
    expect(commitAcceptance(draft, { pointNo: 'NOPE', actorId: '吴工' }).code).toBe('POINT_NOT_FOUND')
    expect(commitAcceptance(draft, { pointNo: '19-S', actorId: '外人' }).code).toBe('ACTOR_NOT_FOUND')
  })
})

describe('持久化服务与 entries 投影（node 内存兜底）', () => {
  beforeEach(() => resetAttributionStore())

  it('acceptPointHandover 落盘案例并投影 handover/receipt/claim 到 entries', () => {
    const r = acceptPointHandover({ pointNo: '19-S', actorId: '吴工' })
    expect(r.ok).toBe(true)
    const c = getAttributionCase('19-S')
    expect(c.handovers).toHaveLength(1)

    const handoverRows = listRows('handover')
    expect(handoverRows.some((h) => h['登记编号'] === r.handover.id && String(h['接手人员']) === '吴工')).toBe(true)
    expect(listRows('workReceipt').some((x) => x['回执编号'] === r.receipt.receiptNo)).toBe(true)
    expect(listRows('pointClaim').some((x) => x['点号'] === '19-S')).toBe(true)
    // 标准案例投影后，吴工的 19-A 分派也在 entries 中
    expect(listRows('pointClaim').some((x) => x['点号'] === '19-A')).toBe(true)
    expect(listRows('workReceipt').some((x) => x['回执编号'] === 'RCPT-19A-20261206-01')).toBe(true)
  })

  it('外部夹具 entries 可被派生为案例（别名/JSON 矩形）', () => {
    resetAttributionStore()
    saveRows('control', [{
      id: 51, status: '已确认', pending: false, abnormal: false,
      点号: '19-S', X坐标: '381800.00', Y坐标: '3121200.00', 登记编号: 'CONT-19S',
    }])
    saveRows('zone', [
      { id: 1, status: '已确认', 测区名称: '山脊测区', 经办: '郑工', 资格证号: 'Q-SJ',
        坐标范围: 'X 381200-383600 Y 3120800-3122400',
        范围矩形: JSON.stringify({ xmin: 381200, ymin: 3120800, xmax: 383600, ymax: 3122400 }) },
      { id: 2, status: '已确认', 测区名称: '北坡测区', 经办: '吴工', 资格证号: 'Q-BP',
        坐标范围: 'X 380000-382400 Y 3120000-3121600',
        范围矩形: JSON.stringify({ xmin: 380000, ymin: 3120000, xmax: 382400, ymax: 3121600 }) },
    ])
    saveRows('dispatch', [
      { id: 1, 派工编号: 'PW-TEST-BP', 测区名称: '北坡测区', 签认状态: '已签认',
        覆盖点: '19-A、19-S', 测线编号: 'L19', 测线名称: '19号测线', 外围控制线: 'K-W1', 经办人: '吴工' },
    ])
    const c = getAttributionCase('19-S', { force: true })
    expect(c.zones).toHaveLength(2)
    expect(resolveAttribution(c, '19-S').legacy.shortName).toBe('山脊')
    expect(c.dispatches.some((d) => d.id === 'PW-TEST-BP')).toBe(true)
    const p = queryClaimPermission(c, '19-S', '吴工')
    expect(p.canClaim).toBe(true)
  })
})
