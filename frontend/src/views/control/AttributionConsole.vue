<template>
  <div class="attr-backdrop" data-testid="attribution-console" @click.self="emit('close')">
    <div class="attr-modal" role="dialog" aria-modal="true" aria-label="控制点归属核对">
      <header class="attr-head">
        <div class="attr-title-box">
          <h3>控制点归属核对 <span class="attr-point-badge" data-testid="attribution-point">{{ pointNo }}</span></h3>
          <p class="attr-sub">从控制点归属结论查询领用权限与确切作业范围，由实际取得资格的测区经办办理唯一外业交接。</p>
        </div>
        <button class="btn ghost attr-close" type="button" data-testid="attribution-close" @click="emit('close')">关闭</button>
      </header>

      <!-- 一、归属结论 -->
      <section class="attr-section" data-testid="attribution-conclusion">
        <h4 class="attr-h">一、控制点归属结论</h4>
        <div class="conclusion-banner" :class="conclusion.conflict ? 'is-conflict' : conclusion.overlap ? 'is-overlap' : 'is-single'">
          <p v-if="conclusion.overlap" class="conclusion-title" data-testid="conclusion-title">
            <span class="conflict-dot"></span>
            重叠归属{{ conclusion.conflict ? '冲突' : '提示' }}：
            {{ conclusion.covering.map((z) => z.shortName).join(' × ') }} 两个有效矩形均覆盖 {{ pointNo }}
          </p>
          <p v-else class="conclusion-title">
            唯一矩形覆盖：{{ conclusion.covering[0]?.shortName ?? '无有效矩形' }}
          </p>
          <p class="legacy-line" data-testid="conclusion-legacy">
            生产页面旧结论（排序首匹配）：<strong>{{ conclusion.legacyText || '无' }}</strong>
            <span v-if="conclusion.legacy" class="legacy-basis">（{{ conclusion.legacy.basis }}）</span>
          </p>
          <p class="rule-line" data-testid="conclusion-rule">{{ conclusion.rule }}</p>
          <p v-if="conclusion.recommendation" class="reco-line" data-testid="attribution-recommendation">
            裁决建议：由 <strong>{{ conclusion.recommendation.actor }}</strong>（{{ conclusion.recommendation.zoneName }}，
            资格证号 {{ conclusion.recommendation.certNo }}）接续 {{ conclusion.recommendation.lineId }} 完整走测线；
            {{ conclusion.recommendation.reason }}。
          </p>
          <p v-if="conclusion.activeHandover" class="active-line" data-testid="conclusion-active">
            该点已有有效外业交接：{{ conclusion.activeHandover.acceptor }}（{{ conclusion.activeHandover.zoneName }}，
            {{ conclusion.activeHandover.id }}），回执 {{ conclusion.activeHandover.receiptNo }}。
          </p>
        </div>
        <ul class="zone-rect-list">
          <li v-for="zone in conclusion.covering" :key="zone.zoneId" class="zone-rect-item" :data-testid="`cover-zone-${zone.shortName}`">
            <span class="zone-tag" :style="{ background: zoneColorBg(zone.shortName), color: zoneColor(zone.shortName) }">{{ zone.shortName }}</span>
            <span class="zone-rect-text">
              {{ zone.zoneName }} · {{ zone.boundaryVersion }}（{{ zone.boundaryStatus }}）<br />
              矩形范围：{{ rectLabel(zone.rect) }}；登记排序第 {{ zone.order + 1 }} 位；经办 {{ zone.manager }}（{{ zone.certNo }}）
            </span>
          </li>
        </ul>
      </section>

      <!-- 二、查图 -->
      <section class="attr-section" data-testid="attribution-map-section">
        <h4 class="attr-h">二、查图：有效矩形 · 重叠区 · 测线与外围控制线</h4>
        <AttributionMap :case-data="caseData" :point-no="pointNo" />
        <p class="atlas-link-line">
          另有独立的
          <a :href="atlasHref" target="_blank" rel="noreferrer" data-testid="open-atlas">现场路线图册（北岭步道三段 · 沿线剖面）</a>
          可在新 Chromium 页面中查阅。
        </p>
      </section>

      <!-- 三、核对范围与领用权限 -->
      <section class="attr-section" data-testid="attribution-scope">
        <h4 class="attr-h">三、核对范围与领用权限</h4>
        <div class="actor-switch" data-testid="actor-switch">
          <span class="actor-switch-label">当前经办（两区可共享同一重叠点查阅信息）：</span>
          <button
            v-for="option in actors"
            :key="option.id"
            type="button"
            class="actor-btn"
            :class="{ active: option.id === actorId }"
            :data-testid="`actor-option-${option.name}`"
            @click="selectActor(option.id)"
          >
            {{ option.name }} · {{ option.zoneName }}
            <em v-if="!option.qualificationValid" class="actor-bad">资格失效</em>
          </button>
        </div>

        <div v-if="permission" class="perm-card" :class="permission.canClaim ? 'perm-ok' : 'perm-block'" data-testid="permission-card">
          <p class="perm-verdict" data-testid="permission-verdict">
            领用权限：<strong>{{ permission.canClaim ? '具备，可办理该重叠点接办' : '不具备新接办条件（仅可查阅）' }}</strong>
            <span v-if="actor" class="perm-actor">— {{ actor.name }}（{{ actor.zoneName }}，{{ actor.role }}）</span>
          </p>
          <ul class="perm-reasons" data-testid="permission-reasons">
            <li v-for="(reason, i) in permission.reasons" :key="i">{{ reason }}</li>
          </ul>
          <dl class="scope-grid" data-testid="scope-grid">
            <dt>可办理作业范围</dt>
            <dd data-testid="scope-awarded">{{ permission.scope.awardedText }}</dd>
            <dt>同测线已领点</dt>
            <dd data-testid="scope-claimed">{{ permission.scope.claimedPoints.length ? permission.scope.claimedPoints.join('、') : '无' }}</dd>
            <dt>另一方范围保留</dt>
            <dd data-testid="scope-retained">{{ permission.scope.retainedText }}</dd>
          </dl>
        </div>

        <table class="dispatch-table" data-testid="dispatch-table">
          <thead>
            <tr><th>正式派工</th><th>测区</th><th>签认</th><th>覆盖点</th><th>测线 / 外围控制线</th><th>经办</th><th>当时有效资料</th></tr>
          </thead>
          <tbody>
            <tr v-for="d in caseData.dispatches" :key="d.id" :data-testid="`dispatch-${d.id}`">
              <td>{{ d.id }}</td>
              <td>{{ d.zoneName }}</td>
              <td><span class="sign-badge" :class="d.signStatus === '已签认' ? 'signed' : 'pending'">{{ d.signStatus }}</span>{{ d.signedAt }}</td>
              <td>{{ d.pointNos.join('、') }}<span v-if="d.pointNos.includes(pointNo)" class="point-cover-flag">含 {{ pointNo }}</span></td>
              <td>{{ d.lineName }}（{{ d.lineId }}）<br />{{ d.controlLineId }}</td>
              <td>{{ d.handler }}</td>
              <td class="material-cell">{{ d.materialVersion }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <!-- 四、确定接办 -->
      <section class="attr-section accept-section" data-testid="attribution-accept">
        <h4 class="attr-h">四、确定接办（提交唯一有效外业交接）</h4>
        <label class="confirm-line">
          <input type="checkbox" v-model="confirmed" data-testid="accept-confirm-check" />
          已核对控制点登记、所领范围、当时有效资料与接办人资格
        </label>
        <p class="accept-actor-line" data-testid="accept-actor">
          本次接办经办：<strong>{{ actor?.name ?? '—' }}</strong>（{{ actor?.zoneName ?? '—' }}，{{ actor?.role ?? '' }}）
        </p>
        <div class="accept-actions">
          <button
            type="button"
            class="btn primary accept-btn"
            data-testid="confirm-accept"
            :disabled="submitting"
            @click="submit"
          >
            {{ submitting ? '提交中…' : '确定接办' }}
          </button>
          <button type="button" class="btn" data-testid="attribution-recheck" @click="refresh">重新核对</button>
        </div>
        <p v-if="formMessage" class="accept-message" :class="result?.ok ? 'msg-ok' : 'msg-err'" data-testid="accept-message" role="status">
          {{ formMessage }}
        </p>
        <p class="accept-invariant">
          提交保证：同一重叠点不会让两边都拿到作业回执；吴工已合法领取的 19-A 等已分派点与历史回执保持不变。
        </p>
      </section>

      <!-- 五、外业交接核对 -->
      <section v-if="verifiedHandover" class="attr-section verify-section" data-testid="handover-verify">
        <h4 class="attr-h">五、实际接班：外业交接核对</h4>
        <dl class="verify-grid">
          <dt>控制点登记</dt>
          <dd data-testid="verify-point">
            {{ verifiedHandover.pointRegistration.pointNo }}（登记编号 {{ verifiedHandover.pointRegistration.registerNo }}，
            X={{ verifiedHandover.pointRegistration.x.toFixed(2) }}，Y={{ verifiedHandover.pointRegistration.y.toFixed(2) }}，
            状态 {{ verifiedHandover.pointRegistration.status }}）
          </dd>
          <dt>所领范围</dt>
          <dd data-testid="verify-scope">{{ verifiedHandover.scopeSummary }}</dd>
          <dt>当时有效资料</dt>
          <dd data-testid="verify-materials">
            <ul class="material-list">
              <li v-for="(m, i) in verifiedHandover.materials" :key="i">{{ m }}</li>
            </ul>
          </dd>
          <dt>接办人</dt>
          <dd data-testid="verify-acceptor">
            {{ verifiedHandover.acceptor }}（{{ verifiedHandover.certNo }}）· {{ verifiedHandover.zoneName }} · 范围裁决：{{ verifiedHandover.scopeDecision }}
          </dd>
          <dt>作业回执</dt>
          <dd data-testid="verify-receipt">
            {{ verifiedHandover.receiptNo }}（已签发）· 交接编号 {{ verifiedHandover.id }} · 依据派工 {{ verifiedHandover.dispatchIds.join('、') }}
          </dd>
          <dt>另一方保留</dt>
          <dd data-testid="verify-loser">{{ verifiedHandover.loserRetainedPoints.join('、') || '无' }}（仅保留已分派点，不含 {{ pointNo }}）</dd>
        </dl>

        <h5 class="history-h">点位作业与回执留痕（历史所属保留）</h5>
        <table class="history-table" data-testid="receipt-history">
          <thead>
            <tr><th>作业回执</th><th>点号</th><th>原所属测区</th><th>经办</th><th>签发时间</th><th>类型</th><th>归属版本</th></tr>
          </thead>
          <tbody>
            <tr v-for="r in caseData.receipts" :key="r.receiptNo" :data-testid="`receipt-${r.receiptNo}`">
              <td>{{ r.receiptNo }}</td>
              <td>{{ r.pointNo }}</td>
              <td>{{ r.zoneName }}</td>
              <td>{{ r.handler }}</td>
              <td>{{ r.issuedAt.replace('T', ' ').slice(0, 16) }}</td>
              <td>{{ r.kind }}</td>
              <td>{{ r.attributionVersion }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import AttributionMap from './AttributionMap.vue'
import {
  acceptPointHandover,
  buildActorOptions,
  installAttributionDebugApi,
  latestValidHandover,
  queryClaimPermission,
  rectLabel,
  resolveAttribution,
} from '@/domain/attribution'
import { getAttributionCase } from '@/data/attribution-store'
import { DEFAULT_POINT_NO, type AcceptResult, type AttributionCase } from '@/data/attribution-model'

const props = defineProps<{ pointNo?: string }>()
const emit = defineEmits<{ (e: 'close'): void; (e: 'accepted'): void }>()

const pointNo = ref(props.pointNo?.trim() || DEFAULT_POINT_NO)
const caseData = ref<AttributionCase>(getAttributionCase(pointNo.value))

const actors = computed(() => buildActorOptions(caseData.value))
const conclusion = computed(() => resolveAttribution(caseData.value, pointNo.value))
const actorId = ref<string>(conclusion.value.recommendation?.actor ?? actors.value[0]?.id ?? '吴工')
const actor = computed(() => actors.value.find((a) => a.id === actorId.value) ?? null)
const permission = computed(() => queryClaimPermission(caseData.value, pointNo.value, actorId.value))

// 默认勾选核对确认：自动化/现场人员可直接提交，复选框仍可取消
const confirmed = ref(true)
const submitting = ref(false)
const result = ref<AcceptResult | null>(null)
const formMessage = ref('')

const verifiedHandover = computed(
  () => latestValidHandover(caseData.value, pointNo.value) ?? result.value?.handover ?? null,
)

const atlasHref = '/desk.html'

function zoneColor(shortName: string): string {
  if (shortName.includes('北坡')) return '#175849'
  if (shortName.includes('山脊')) return '#b45309'
  return '#1f6feb'
}
function zoneColorBg(shortName: string): string {
  if (shortName.includes('北坡')) return '#dce9cc'
  if (shortName.includes('山脊')) return '#f7e3cc'
  return '#dbeafe'
}

function selectActor(id: string) {
  actorId.value = id
  result.value = null
  formMessage.value = ''
}

async function submit() {
  if (submitting.value) return
  submitting.value = true
  formMessage.value = ''
  try {
    // 本地数据事务为同步落盘；让出一帧以呈现提交态
    await Promise.resolve()
    const r = acceptPointHandover({ pointNo: pointNo.value, actorId: actorId.value })
    result.value = r
    formMessage.value = r.message
    if (r.ok && r.code === 'ACCEPTED') {
      caseData.value = getAttributionCase(pointNo.value, { force: true })
      emit('accepted')
    }
  } catch (error) {
    formMessage.value = error instanceof Error ? error.message : '接办提交失败'
  } finally {
    submitting.value = false
  }
}

function refresh() {
  result.value = null
  formMessage.value = ''
  confirmed.value = true
  caseData.value = getAttributionCase(pointNo.value, { force: true })
}

onMounted(() => {
  installAttributionDebugApi()
})
</script>

<style scoped>
.attr-backdrop { position: fixed; inset: 0; background: rgb(15 23 42 / 45%); display: grid; place-items: center; padding: 18px; z-index: 60; overflow: auto; }
.attr-modal { width: min(1020px, 100%); max-height: 94vh; overflow-y: auto; background: #fff; border-radius: 14px; box-shadow: 0 24px 60px rgb(15 23 42 / 28%); padding: 20px 22px; }
.attr-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; border-bottom: 2px solid #e6ede7; padding-bottom: 12px; margin-bottom: 14px; }
.attr-head h3 { margin: 0; font-size: 22px; color: #163e32; letter-spacing: -0.02em; }
.attr-point-badge { display: inline-block; margin-left: 8px; padding: 2px 10px; border-radius: 999px; background: #fee2e2; color: #b91c1c; font-size: 15px; vertical-align: middle; }
.attr-sub { margin: 6px 0 0; font-size: 12.5px; color: #50665e; line-height: 1.6; }
.attr-close { flex: none; min-height: 36px; }
.attr-section { margin-bottom: 18px; }
.attr-h { font-size: 15.5px; margin: 0 0 10px; color: #192e27; padding-left: 10px; border-left: 4px solid #175849; line-height: 1.3; }
.conclusion-banner { border-radius: 10px; padding: 12px 14px; border: 1px solid var(--border, #cfdbd5); background: #fafcf9; }
.conclusion-banner.is-conflict { border-color: #f0b4b4; background: #fdf3f3; }
.conclusion-banner.is-overlap { border-color: #f0d9a8; background: #fdf8ec; }
.conclusion-banner.is-single { border-color: #b9d6c6; background: #f2f8f4; }
.conclusion-title { margin: 0 0 6px; font-size: 14.5px; font-weight: 700; color: #192e27; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.conflict-dot { width: 10px; height: 10px; border-radius: 50%; background: #dc2626; box-shadow: 0 0 0 4px rgba(220, 38, 38, 0.15); }
.legacy-line { margin: 4px 0; font-size: 13px; color: #7c2d12; }
.legacy-line strong { color: #b91c1c; }
.legacy-basis { color: #9a6a4a; font-size: 12px; }
.rule-line { margin: 6px 0; font-size: 12.5px; color: #344e40; line-height: 1.7; }
.reco-line { margin: 6px 0 0; font-size: 13px; color: #163e32; background: #eef5e9; border-radius: 8px; padding: 8px 10px; line-height: 1.6; }
.active-line { margin: 6px 0 0; font-size: 13px; color: #166534; font-weight: 600; }
.zone-rect-list { list-style: none; margin: 10px 0 0; padding: 0; display: flex; flex-direction: column; gap: 8px; }
.zone-rect-item { display: flex; gap: 10px; align-items: flex-start; border: 1px solid #e2e8e2; border-radius: 8px; padding: 8px 10px; background: #fff; }
.zone-tag { flex: none; font-weight: 700; font-size: 13px; border-radius: 6px; padding: 3px 10px; margin-top: 2px; }
.zone-rect-text { font-size: 12.5px; color: #344e40; line-height: 1.7; }
.atlas-link-line { font-size: 12.5px; color: #50665e; margin: 8px 2px 0; }
.actor-switch { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 10px; }
.actor-switch-label { font-size: 12.5px; color: #50665e; }
.actor-btn { border: 1px solid #9eafa4; background: #fff; border-radius: 999px; padding: 7px 14px; font-size: 13px; cursor: pointer; color: #192e27; }
.actor-btn.active { background: #175849; border-color: #175849; color: #fff; font-weight: 700; }
.actor-bad { color: #b91c1c; font-style: normal; margin-left: 6px; }
.perm-card { border-radius: 10px; padding: 12px 14px; border: 1px solid var(--border, #cfdbd5); margin-bottom: 12px; }
.perm-ok { background: #f2f8f4; border-color: #b9d6c6; }
.perm-block { background: #fdf3f3; border-color: #f0b4b4; }
.perm-verdict { margin: 0 0 6px; font-size: 14px; }
.perm-actor { color: #50665e; font-size: 12.5px; font-weight: 400; }
.perm-reasons { margin: 0 0 8px; padding-left: 20px; font-size: 12.5px; color: #344e40; line-height: 1.8; }
.scope-grid { display: grid; grid-template-columns: 130px 1fr; gap: 6px 12px; margin: 0; font-size: 12.5px; }
.scope-grid dt { color: #50665e; font-weight: 600; }
.scope-grid dd { margin: 0; color: #192e27; line-height: 1.7; }
.dispatch-table, .history-table { width: 100%; border-collapse: collapse; background: #fff; font-size: 12px; }
.dispatch-table th, .dispatch-table td, .history-table th, .history-table td { border: 1px solid #d8e0d8; padding: 7px 8px; text-align: left; vertical-align: top; line-height: 1.6; }
.dispatch-table th, .history-table th { background: #e6ede7; color: #344e40; white-space: nowrap; }
.material-cell { max-width: 260px; color: #50665e; }
.sign-badge { display: inline-block; border-radius: 999px; padding: 1px 8px; font-size: 11px; margin-right: 4px; }
.sign-badge.signed { background: #dcfce7; color: #166534; }
.sign-badge.pending { background: #fef3c7; color: #92400e; }
.point-cover-flag { display: inline-block; margin-left: 6px; background: #fee2e2; color: #b91c1c; border-radius: 4px; padding: 0 6px; font-size: 11px; font-weight: 700; }
.accept-section { background: #f7faf7; border: 1px solid #cfdbd5; border-radius: 12px; padding: 14px 16px; }
.confirm-line { display: flex; align-items: center; gap: 8px; font-size: 13px; color: #344e40; margin-bottom: 12px; cursor: pointer; }
.accept-actor-line { margin: 0 0 10px; font-size: 13px; color: #344e40; }
.accept-actor-line strong { color: #163e32; }
.accept-actions { display: flex; gap: 10px; flex-wrap: wrap; }
.accept-btn { min-height: 44px; font-size: 15px; padding: 0 26px; }
.accept-message { margin: 10px 0 0; padding: 9px 12px; border-radius: 8px; font-size: 13px; line-height: 1.7; }
.msg-ok { background: #dcfce7; color: #166534; border: 1px solid #86efac; }
.msg-err { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; }
.accept-invariant { margin: 10px 0 0; font-size: 12px; color: #50665e; }
.verify-section { border: 2px solid #b9d6c6; border-radius: 12px; padding: 14px 16px; background: #fbfdfc; }
.verify-grid { display: grid; grid-template-columns: 110px 1fr; gap: 10px 14px; margin: 0; }
.verify-grid dt { font-size: 12.5px; color: #50665e; font-weight: 700; padding-top: 2px; }
.verify-grid dd { margin: 0; font-size: 13px; color: #192e27; line-height: 1.7; }
.material-list { margin: 0; padding-left: 18px; }
.history-h { font-size: 13.5px; margin: 16px 0 8px; color: #163e32; }
.history-table { margin-top: 4px; }
@media (max-width: 720px) {
  .attr-modal { padding: 14px; }
  .verify-grid, .scope-grid { grid-template-columns: 1fr; }
  .verify-grid dt, .scope-grid dt { margin-top: 4px; }
}
</style>
