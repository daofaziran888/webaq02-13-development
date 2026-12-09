import type { AttributionCase } from './attribution-model'

/**
 * 19-S 重叠点标准案例（与业务描述一致）：
 * - 19-S 位于北坡、山脊两个有效矩形的重叠区；登记顺序中山脊排在前面，
 *   旧的首匹配逻辑会直接给出「归属测区 山脊」。
 * - 拆分边界 B-V2 即将于 2026-12-15 生效；现行有效资料为原边界 B-V1.3。
 * - 原测区（北坡）与另一测区（山脊）各有一份已签认、仍覆盖 19-S 的正式派工，
 *   两区都能接上同一条外围控制线 K-W1。
 * - 吴工（北坡经办）已领取同一测线 L19 上的另一个点 19-A（且已有完成回执），
 *   尚未接领 19-S；山脊经办郑工保留 L20 上已分派的 20-R、20-T。
 */
export function createCanonicalCase(nowIso = '2026-12-09T09:00:00+08:00'): AttributionCase {
  return {
    updatedAt: nowIso,
    point: {
      pointNo: '19-S',
      registerNo: 'CONT-19S',
      x: 381800,
      y: 3121200,
      status: '已确认',
      controlRowId: 101,
    },
    zones: [
      {
        zoneId: 'Z-SJ',
        zoneName: '山脊测区',
        shortName: '山脊',
        // 山脊排在登记顺序最前 —— 复现旧页面首匹配结论
        order: 0,
        rect: { xmin: 381200, ymin: 3120800, xmax: 383600, ymax: 3122400 },
        boundaryVersion: '拆分边界 B-V2（2026-12-15 拟生效）',
        boundaryStatus: '即将生效',
        effectiveAt: '2026-12-15',
        manager: '郑工',
        certNo: 'QUAL-SJ-2026-006',
        qualificationValid: true,
        matchTokens: ['19'],
        rangeText: 'X 381200–383600，Y 3120800–3122400；覆盖 19 号测线重叠段',
      },
      {
        zoneId: 'Z-BP',
        zoneName: '北坡测区',
        shortName: '北坡',
        order: 1,
        rect: { xmin: 380000, ymin: 3120000, xmax: 382400, ymax: 3121600 },
        boundaryVersion: '原边界 B-V1.3（现行有效）',
        boundaryStatus: '生效中',
        effectiveAt: '2026-09-01',
        manager: '吴工',
        certNo: 'QUAL-BP-2026-017',
        qualificationValid: true,
        matchTokens: ['19'],
        rangeText: 'X 380000–382400，Y 3120000–3121600；含 19 号测线北坡段',
      },
    ],
    dispatches: [
      {
        id: 'DISP-SJ-2026-118',
        zoneName: '山脊测区',
        signStatus: '已签认',
        signedAt: '2026-12-02',
        pointNos: ['19-S', '20-R', '20-T'],
        lineId: 'L20',
        lineName: '20 号测线',
        controlLineId: 'K-W1',
        materialVersion: '拆分边界 B-V2 矩形 + 山脊测区派工底图（2026-12-02 签认版）',
        handler: '郑工',
        scopeText: '山脊侧作业：20-R、20-T 及重叠点 19-S；接 K-W1 外围控制线 K-02/K-03',
      },
      {
        id: 'DISP-BP-2026-091',
        zoneName: '北坡测区',
        signStatus: '已签认',
        signedAt: '2026-09-20',
        pointNos: ['19-A', '19-S'],
        lineId: 'L19',
        lineName: '19 号测线',
        controlLineId: 'K-W1',
        materialVersion: '原边界 B-V1.3 矩形 + 北岭路线图册 v2（2026-09 版）',
        handler: '吴工',
        scopeText: '北坡侧 L19 完整测线：19-A → 19-S；接 K-W1 外围控制线 K-01/K-02',
      },
    ],
    claims: [
      {
        id: 'CLM-BP-19A',
        pointNo: '19-A',
        zoneName: '北坡测区',
        lineId: 'L19',
        handler: '吴工',
        dispatchId: 'DISP-BP-2026-091',
        claimedAt: '2026-12-03T10:20:00+08:00',
        status: '已完成',
        receiptNo: 'RCPT-19A-20261206-01',
        completedAt: '2026-12-06T16:40:00+08:00',
        note: '吴工已领取并完成同一测线 L19 上的 19-A，合法分派持续有效',
      },
      {
        id: 'CLM-SJ-20R',
        pointNo: '20-R',
        zoneName: '山脊测区',
        lineId: 'L20',
        handler: '郑工',
        dispatchId: 'DISP-SJ-2026-118',
        claimedAt: '2026-11-25T09:00:00+08:00',
        status: '已完成',
        receiptNo: 'RCPT-20R-20261128-02',
        completedAt: '2026-11-28T15:10:00+08:00',
        note: '山脊侧已完成点位，原所属与回执保留',
      },
      {
        id: 'CLM-SJ-20T',
        pointNo: '20-T',
        zoneName: '山脊测区',
        lineId: 'L20',
        handler: '郑工',
        dispatchId: 'DISP-SJ-2026-118',
        claimedAt: '2026-12-04T14:00:00+08:00',
        status: '已领取',
        note: '山脊侧已分派点，裁决后仍归山脊保留',
      },
    ],
    receipts: [
      {
        receiptNo: 'RCPT-19A-20261206-01',
        pointNo: '19-A',
        zoneName: '北坡测区',
        handler: '吴工',
        status: '已签发',
        issuedAt: '2026-12-06T16:45:00+08:00',
        attributionVersion: '原边界 B-V1.3（北坡测区）',
        scopeSummary: 'L19 测线 19-A 点位观测与交接回执',
        kind: '历史完成',
      },
      {
        receiptNo: 'RCPT-20R-20261128-02',
        pointNo: '20-R',
        zoneName: '山脊测区',
        handler: '郑工',
        status: '已签发',
        issuedAt: '2026-11-28T15:20:00+08:00',
        attributionVersion: '拆分边界 B-V2 草案（山脊测区）',
        scopeSummary: 'L20 测线 20-R 点位观测与交接回执',
        kind: '历史完成',
      },
    ],
    handovers: [],
    controlLines: [
      {
        id: 'K-W1',
        name: '外围控制线 K-W1（北岭山麓）',
        points: [
          { name: 'K-01', x: 380400, y: 3120500 },
          { name: 'K-02', x: 381900, y: 3120700 },
          { name: 'K-03', x: 383400, y: 3120900 },
        ],
        connectsZones: ['北坡测区', '山脊测区'],
      },
    ],
    mapMarkers: [
      { name: '19-A', x: 380850, y: 3121180, kind: 'line', lineId: 'L19', status: '已完成', handler: '吴工' },
      { name: '19-S', x: 381800, y: 3121200, kind: 'overlap', lineId: 'L19', status: '未接领', handler: '吴工/郑工共有查阅' },
      { name: '19-E', x: 382350, y: 3121260, kind: 'line', lineId: 'L19', status: '测线拐点' },
      { name: '20-R', x: 382900, y: 3121800, kind: 'retained', lineId: 'L20', status: '已完成', handler: '郑工' },
      { name: '20-T', x: 383200, y: 3121300, kind: 'retained', lineId: 'L20', status: '已领取', handler: '郑工' },
    ],
  }
}
