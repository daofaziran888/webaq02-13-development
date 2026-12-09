/**
 * 控制点归属核对 —— 场景模型
 *
 * 业务背景：控制点 19-S 同时落在「北坡」「山脊」两个有效测区矩形内。
 * 旧逻辑按测区登记顺序取第一个匹配（山脊排在前面时直接结论为山脊），
 * 既不核对矩形重叠，也不核对派工签认与经办资格，无法据此领取确切作业范围。
 *
 * 本模型描述一次重叠点归属核对所需的全部可核实资料：
 * 有效矩形 / 边界版本 / 正式派工 / 已领点 / 作业回执 / 外业交接。
 */

/** 平面矩形（局部坐标，米；x 为东向，y 为北向） */
export interface Rect {
  xmin: number
  ymin: number
  xmax: number
  ymax: number
}

/** 测区有效矩形及其依据的边界资料版本 */
export interface ZoneRectangle {
  zoneId: string
  /** 测区全称，如「北坡测区」 */
  zoneName: string
  /** 短名，如「北坡」，用于结论文案 */
  shortName: string
  /** 在登记/列表中的顺序（0 起）；旧的首匹配逻辑按此顺序 */
  order: number
  rect: Rect
  /** 矩形所依据的边界版本，如「原边界 B-V1.3（现行有效）」 */
  boundaryVersion: string
  /** 边界状态：生效中 / 即将生效 / 已失效 */
  boundaryStatus: '生效中' | '即将生效' | '已失效'
  /** 边界生效日期（ISO 日期） */
  effectiveAt?: string
  /** 测区经办（实际取得资格的人） */
  manager: string
  /** 资格证号 */
  certNo: string
  /** 资格是否有效 */
  qualificationValid: boolean
  /** 旧文本匹配用的点号前缀等标记（如 ['19']） */
  matchTokens: string[]
  /** 人类可读的坐标范围文本 */
  rangeText: string
}

/** 正式派工（已签认、仍覆盖重叠点） */
export interface DispatchOrder {
  id: string
  zoneName: string
  /** 签认状态 */
  signStatus: '已签认' | '待签认' | '已撤回'
  signedAt: string
  /** 派工覆盖的全部点号（含 19-S） */
  pointNos: string[]
  /** 测线编号，如 L19 */
  lineId: string
  /** 测线名称，如「19 号测线」 */
  lineName: string
  /** 衔接的外围控制线编号，如 K-W1 */
  controlLineId: string
  /** 当时有效资料/边界版本说明 */
  materialVersion: string
  /** 派工经办 */
  handler: string
  scopeText: string
}

/** 点的领取/分派记录（已合法分派的点长期保留） */
export interface PointClaim {
  id: string
  pointNo: string
  zoneName: string
  lineId: string
  handler: string
  dispatchId: string
  claimedAt: string
  /** 已领取 / 已接办 / 已完成 */
  status: '已领取' | '已接办' | '已完成'
  /** 完成后关联的作业回执号 */
  receiptNo?: string
  completedAt?: string
  note?: string
}

/** 作业回执（已完成点位保留原所属与回执，不随重新办理改写） */
export interface WorkReceipt {
  receiptNo: string
  pointNo: string
  zoneName: string
  handler: string
  /** 关联的外业交接编号（接办回执才有） */
  handoverId?: string
  status: '已签发' | '已作废'
  issuedAt: string
  /** 回执签发时的原所属版本（历史保留） */
  attributionVersion: string
  scopeSummary: string
  /** 历史完成回执 / 本次接办回执 */
  kind: '历史完成' | '接办回执'
}

/** 控制点登记快照（交接核对第一项） */
export interface PointRegistration {
  pointNo: string
  registerNo: string
  x: number
  y: number
  status: string
  controlRowId?: number
}

/** 外围控制线（两区都能接上的公共控制线） */
export interface ControlLine {
  id: string
  name: string
  /** 折线控制点坐标 */
  points: { name: string; x: number; y: number }[]
  connectsZones: string[]
}

/** 一份有效负责的外业交接（接办结果，含接班核对所需快照） */
export interface HandoverRecord {
  /** 业务交接编号，如 HAND-19S-20261209-01 */
  id: string
  /** 写入 handover 模块行时的数字 id */
  numericId?: number
  pointNo: string
  /** 交出方 */
  fromParty: string
  /** 接办人（实际取得资格的测区经办） */
  acceptor: string
  /** 接办人资格证号 */
  certNo: string
  zoneName: string
  lineId: string
  lineName: string
  /** 所领范围摘要 */
  scopeSummary: string
  /** 当时有效资料清单 */
  materials: string[]
  /** 控制点登记快照 */
  pointRegistration: PointRegistration
  /** 当时边界版本 */
  boundaryVersion: string
  /** 依据的派工编号 */
  dispatchIds: string[]
  /** 对应的唯一作业回执号 */
  receiptNo: string
  /** 有效 / 已撤回 / 已被取代 */
  status: '有效' | '已撤回' | '已被取代'
  createdAt: string
  /** 范围裁决：完整走测线 / 仅接重叠点 */
  scopeDecision: '完整走测线' | '重叠点接办'
  /** 另一方按裁决保留的已分派点 */
  loserRetainedPoints: string[]
}

/** 地图上的点位标记（测线点 / 重叠点 / 保留点） */
export interface MapMarker {
  name: string
  x: number
  y: number
  /** overlap 重叠待办点 / line 测线已领点 / retained 另一测区保留点 / control 控制线点 */
  kind: 'overlap' | 'line' | 'retained' | 'control'
  lineId?: string
  status?: string
  handler?: string
}

/** 重叠点归属核对的完整案例状态 */
export interface AttributionCase {
  /** 目标重叠点登记 */
  point: PointRegistration
  /** 参与核对的有效矩形（顺序即登记顺序） */
  zones: ZoneRectangle[]
  /** 两区正式派工 */
  dispatches: DispatchOrder[]
  /** 已领取/分派记录 */
  claims: PointClaim[]
  /** 作业回执（含历史） */
  receipts: WorkReceipt[]
  /** 外业交接记录（含历史） */
  handovers: HandoverRecord[]
  /** 外围控制线 */
  controlLines: ControlLine[]
  /** 地图标记点 */
  mapMarkers: MapMarker[]
  updatedAt: string
}

/** 经办选项 */
export interface ActorOption {
  id: string
  name: string
  zoneName: string
  certNo: string
  qualificationValid: boolean
  role: string
}

/** 归属结论 */
export interface AttributionConclusion {
  pointNo: string
  found: boolean
  coordinate: { x: number; y: number } | null
  /** 所有覆盖该点的有效矩形 */
  covering: ZoneRectangle[]
  /** 是否落在多个矩形重叠区 */
  overlap: boolean
  /** 是否存在真实冲突（重叠且至少两份已签认覆盖派工） */
  conflict: boolean
  /** 旧的登记顺序首匹配结论（复现生产页面现状） */
  legacy: { zoneName: string; shortName: string; basis: string } | null
  legacyText: string
  /** 新核对规则说明 */
  rule: string
  /** 裁决建议（同测线已领点优先延续） */
  recommendation: {
    actor: string
    zoneName: string
    certNo: string
    lineId: string
    reason: string
    scopeDecision: '完整走测线'
  } | null
  /** 当前已存在的有效交接（若已办理） */
  activeHandover: HandoverRecord | null
}

/** 领用权限与作业范围查询结果 */
export interface ClaimPermission {
  actor: ActorOption
  /** 两区经办都可共享查阅信息 */
  canView: boolean
  /** 当前是否可以提交接办（无有效交接占用且资格/派工齐备） */
  canClaim: boolean
  /** 权限判定依据（逐条可核对） */
  reasons: string[]
  /** 不允许时的阻断码 */
  blockCode:
    | 'NO_QUALIFICATION'
    | 'NO_SIGNED_DISPATCH'
    | 'EXCLUSIVE_HANDOVER'
    | 'ALREADY_ACCEPTED'
    | null
  scope: {
    lineId: string
    lineName: string
    /** 该经办派工覆盖的点 */
    dispatchedPoints: string[]
    /** 该经办已领取的同测线点 */
    claimedPoints: string[]
    /**  awarded 范围文案 */
    awardedText: string
    /** 另一方保留范围文案 */
    retainedText: string
  }
}

/** 接办事务结果 */
export interface AcceptResult {
  ok: boolean
  code:
    | 'ACCEPTED'
    | 'ALREADY_ACCEPTED'
    | 'EXCLUSIVE_HANDOVER_EXISTS'
    | 'NO_CLAIM_PERMISSION'
    | 'POINT_NOT_FOUND'
    | 'ACTOR_NOT_FOUND'
  message: string
  handover?: HandoverRecord
  receipt?: WorkReceipt
}

export const ATTRIBUTION_CASE_KEY = 'survey-field-desk:attribution-case:v1'
export const DEFAULT_POINT_NO = '19-S'
