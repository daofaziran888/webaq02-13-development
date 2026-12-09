<template>
  <div class="attr-map-wrap" data-testid="attribution-map">
    <div class="map-toolbar">
      <label class="map-layer"><input type="checkbox" v-model="layers.rects" /> 有效矩形</label>
      <label class="map-layer"><input type="checkbox" v-model="layers.lines" /> 测线</label>
      <label class="map-layer"><input type="checkbox" v-model="layers.control" /> 外围控制线</label>
      <label class="map-layer"><input type="checkbox" v-model="layers.labels" /> 标注</label>
    </div>
    <svg :viewBox="`0 0 ${W} ${H}`" class="attr-svg" role="img" aria-label="19-S 与北坡、山脊有效矩形重叠示意图">
      <defs>
        <pattern id="overlap-hatch" width="8" height="8" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
          <rect width="8" height="8" fill="rgba(220,38,38,0.10)" />
          <line x1="0" y1="0" x2="0" y2="8" stroke="rgba(220,38,38,0.45)" stroke-width="2" />
        </pattern>
      </defs>

      <!-- 网格 -->
      <g class="map-grid">
        <line v-for="gx in gridX" :key="`gx-${gx}`" :x1="gx" y1="0" :x2="gx" :y2="H" />
        <line v-for="gy in gridY" :key="`gy-${gy}`" :x1="0" :y1="gy" :x2="W" :y2="gy" />
      </g>

      <!-- 有效矩形 -->
      <g v-if="layers.rects">
        <g
          v-for="zone in caseData.zones"
          :key="zone.zoneId"
          class="map-zone"
          :data-testid="`map-zone-${zone.shortName}`"
          @click="selectZone(zone)"
        >
          <rect
            :x="px(zone.rect.xmin)"
            :y="py(zone.rect.ymax)"
            :width="px(zone.rect.xmax) - px(zone.rect.xmin)"
            :height="py(zone.rect.ymin) - py(zone.rect.ymax)"
            :fill="zoneColor(zone.shortName).fill"
            :stroke="zoneColor(zone.shortName).stroke"
            stroke-width="2.5"
            rx="4"
          />
          <text
            v-if="layers.labels"
            :x="px(zone.rect.xmin) + 10"
            :y="py(zone.rect.ymax) + 22"
            class="zone-label"
            :fill="zoneColor(zone.shortName).stroke"
          >
            {{ zone.shortName }}测区矩形
          </text>
          <text
            v-if="layers.labels"
            :x="px(zone.rect.xmin) + 10"
            :y="py(zone.rect.ymax) + 40"
            class="zone-version"
          >
            {{ zone.boundaryStatus }}
          </text>
        </g>

        <!-- 重叠区 -->
        <rect
          v-if="overlap"
          :x="px(overlap.xmin)"
          :y="py(overlap.ymax)"
          :width="px(overlap.xmax) - px(overlap.xmin)"
          :height="py(overlap.ymin) - py(overlap.ymax)"
          fill="url(#overlap-hatch)"
          stroke="#dc2626"
          stroke-width="2"
          stroke-dasharray="6 4"
          class="map-overlap"
          data-testid="map-overlap"
          @click="selectOverlap"
        />
        <text
          v-if="overlap && layers.labels"
          :x="px((overlap.xmin + overlap.xmax) / 2)"
          :y="py((overlap.ymin + overlap.ymax) / 2) - 10"
          text-anchor="middle"
          class="overlap-label"
        >
          重叠区
        </text>
      </g>

      <!-- 外围控制线 -->
      <g v-if="layers.control">
        <g v-for="line in caseData.controlLines" :key="line.id">
          <polyline
            :points="line.points.map((p) => `${px(p.x)},${py(p.y)}`).join(' ')"
            fill="none"
            stroke="#334155"
            stroke-width="2.5"
            stroke-dasharray="9 6"
            class="control-line"
            :data-testid="`map-control-${line.id}`"
            @click="selectLine(line.name, `外围控制线 ${line.id}：${line.points.map((p) => p.name).join(' → ')}，两区均可接入`)"
          />
          <g v-for="p in line.points" :key="p.name" class="map-marker control" @click.stop="selectPoint(p.name, `控制点 ${p.name}（${line.id}）坐标 X=${p.x}，Y=${p.y}`)">
            <circle :cx="px(p.x)" :cy="py(p.y)" r="5" fill="#334155" />
            <text v-if="layers.labels" :x="px(p.x) + 8" :y="py(p.y) + 4" class="control-label">{{ p.name }}</text>
          </g>
        </g>
      </g>

      <!-- 测线 -->
      <g v-if="layers.lines">
        <polyline
          v-for="seg in lineSegments"
          :key="seg.lineId"
          :points="seg.points.map((m) => `${px(m.x)},${py(m.y)}`).join(' ')"
          fill="none"
          :stroke="seg.color"
          stroke-width="3"
          stroke-linecap="round"
          class="survey-line"
          :data-testid="`map-line-${seg.lineId}`"
        />
      </g>

      <!-- 点位标记 -->
      <g
        v-for="m in caseData.mapMarkers"
        :key="m.name"
        class="map-marker"
        :class="`marker-${m.kind}`"
        :data-testid="`map-marker-${m.name}`"
        @click="selectMarker(m)"
      >
        <circle
          v-if="m.kind === 'overlap'"
          :cx="px(m.x)"
          :cy="py(m.y)"
          r="13"
          fill="none"
          stroke="#dc2626"
          stroke-width="2"
          class="pulse-ring"
        />
        <circle
          :cx="px(m.x)"
          :cy="py(m.y)"
          :r="m.kind === 'overlap' ? 8 : 6"
          :fill="markerColor(m.kind)"
          stroke="#fff"
          stroke-width="2"
        />
        <text
          v-if="layers.labels"
          :x="px(m.x) + (m.kind === 'overlap' ? 12 : 9)"
          :y="py(m.y) - 8"
          class="point-label"
          :class="{ 'point-label-overlap': m.kind === 'overlap' }"
        >
          {{ m.name }}
        </text>
      </g>
    </svg>

    <div class="map-caption" data-testid="map-caption">
      <template v-if="selected">
        <strong>{{ selected.title }}</strong>
        <span>{{ selected.detail }}</span>
      </template>
      <template v-else>
        <span>点击矩形、测线或点位可查看可核实资料；示意图按登记坐标等比绘制，非等比例截屏。</span>
      </template>
    </div>

    <ul class="map-legend" data-testid="map-legend">
      <li><span class="swatch" style="background: rgba(23,88,73,.25); border: 2px solid #175849"></span>北坡有效矩形</li>
      <li><span class="swatch" style="background: rgba(180,83,9,.18); border: 2px solid #b45309"></span>山脊有效矩形</li>
      <li><span class="swatch hatch"></span>19-S 重叠区</li>
      <li><span class="swatch dot" style="background:#dc2626"></span>重叠点 19-S</li>
      <li><span class="swatch dot" style="background:#175849"></span>吴工已领 19-A</li>
      <li><span class="swatch dot" style="background:#b45309"></span>山脊保留点</li>
      <li><span class="swatch dashed"></span>外围控制线 K-W1</li>
    </ul>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { rectIntersection, rectLabel } from '@/domain/attribution'
import type { AttributionCase, MapMarker, ZoneRectangle } from '@/data/attribution-model'

const props = defineProps<{ caseData: AttributionCase; pointNo: string }>()

const W = 760
const H = 460
const PAD = 46

const layers = ref({ rects: true, lines: true, control: true, labels: true })
const selected = ref<{ title: string; detail: string } | null>(null)

interface Bounds { minX: number; minY: number; maxX: number; maxY: number }

const bounds = computed<Bounds>(() => {
  const xs: number[] = []
  const ys: number[] = []
  for (const z of props.caseData.zones) {
    xs.push(z.rect.xmin, z.rect.xmax)
    ys.push(z.rect.ymin, z.rect.ymax)
  }
  for (const line of props.caseData.controlLines) {
    for (const p of line.points) {
      xs.push(p.x)
      ys.push(p.y)
    }
  }
  for (const m of props.caseData.mapMarkers) {
    xs.push(m.x)
    ys.push(m.y)
  }
  if (!xs.length) return { minX: 0, minY: 0, maxX: 1, maxY: 1 }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) }
})

const scale = computed(() => {
  const bw = Math.max(1, bounds.value.maxX - bounds.value.minX)
  const bh = Math.max(1, bounds.value.maxY - bounds.value.minY)
  return Math.min((W - PAD * 2) / bw, (H - PAD * 2) / bh)
})

function px(x: number): number {
  return PAD + (x - bounds.value.minX) * scale.value
}
function py(y: number): number {
  return H - PAD - (y - bounds.value.minY) * scale.value
}

const gridX = computed(() => {
  const out: number[] = []
  for (let i = 1; i < 8; i++) out.push((W / 8) * i)
  return out
})
const gridY = computed(() => {
  const out: number[] = []
  for (let i = 1; i < 6; i++) out.push((H / 6) * i)
  return out
})

const overlap = computed(() => {
  const [a, b] = props.caseData.zones
  if (!a || !b) return null
  return rectIntersection(a.rect, b.rect)
})

const lineSegments = computed(() => {
  const groups = new Map<string, MapMarker[]>()
  for (const m of props.caseData.mapMarkers) {
    if (!m.lineId || m.kind === 'control') continue
    const list = groups.get(m.lineId) ?? []
    list.push(m)
    groups.set(m.lineId, list)
  }
  return [...groups.entries()].map(([lineId, points]) => ({
    lineId,
    points,
    color: lineId === 'L19' ? '#175849' : '#b45309',
  }))
})

function zoneColor(shortName: string): { fill: string; stroke: string } {
  if (shortName.includes('北坡')) return { fill: 'rgba(23,88,73,0.14)', stroke: '#175849' }
  if (shortName.includes('山脊')) return { fill: 'rgba(180,83,9,0.13)', stroke: '#b45309' }
  return { fill: 'rgba(31,111,235,0.10)', stroke: '#1f6feb' }
}

function markerColor(kind: MapMarker['kind']): string {
  switch (kind) {
    case 'overlap': return '#dc2626'
    case 'line': return '#175849'
    case 'retained': return '#b45309'
    case 'control': return '#334155'
  }
}

function selectZone(zone: ZoneRectangle) {
  selected.value = {
    title: `${zone.zoneName}有效矩形（登记顺序 #${zone.order + 1}）`,
    detail: `${rectLabel(zone.rect)}；依据「${zone.boundaryVersion}」（${zone.boundaryStatus}${zone.effectiveAt ? `，生效日期 ${zone.effectiveAt}` : ''}）；经办 ${zone.manager}（${zone.certNo}）。`,
  }
}
function selectOverlap() {
  if (!overlap.value) return
  selected.value = {
    title: `${props.pointNo} 重叠区`,
    detail: `两矩形交集：${rectLabel(overlap.value)}。控制点 ${props.pointNo} 坐标落在交集内，旧的排序首匹配不能消除冲突。`,
  }
}
function selectPoint(name: string, detail: string) {
  selected.value = { title: name, detail }
}
function selectMarker(m: MapMarker) {
  const state = m.status ? `；状态：${m.status}` : ''
  const handler = m.handler ? `；经办：${m.handler}` : ''
  selected.value = {
    title: `点位 ${m.name}`,
    detail: `坐标 X=${m.x}，Y=${m.y}${m.lineId ? `；测线 ${m.lineId}` : ''}${state}${handler}。`,
  }
}
function selectLine(name: string, detail: string) {
  selected.value = { title: name, detail }
}
</script>

<style scoped>
.attr-map-wrap { border: 1px solid var(--border, #cfdbd5); border-radius: 10px; background: #fbfdfc; padding: 10px; }
.map-toolbar { display: flex; flex-wrap: wrap; gap: 12px; margin-bottom: 6px; font-size: 12px; color: #50665e; }
.map-layer { display: inline-flex; align-items: center; gap: 4px; cursor: pointer; }
.attr-svg { width: 100%; height: auto; display: block; background:
  linear-gradient(#eef3ef 1px, transparent 1px),
  linear-gradient(90deg, #eef3ef 1px, transparent 1px);
  background-size: 48px 48px; border-radius: 8px; }
.map-grid line { stroke: #e6ede7; stroke-width: 1; }
.map-zone { cursor: pointer; }
.map-zone:hover rect { stroke-width: 4; }
.map-overlap { cursor: pointer; }
.control-line, .survey-line { cursor: pointer; }
.map-marker { cursor: pointer; }
.zone-label { font-size: 15px; font-weight: 700; }
.zone-version { font-size: 11px; fill: #50665e; }
.overlap-label { font-size: 14px; font-weight: 800; fill: #b91c1c; }
.point-label { font-size: 13px; font-weight: 700; fill: #192e27; paint-order: stroke; stroke: #fff; stroke-width: 3px; }
.point-label-overlap { fill: #b91c1c; font-size: 15px; }
.control-label { font-size: 11px; fill: #334155; paint-order: stroke; stroke: #fff; stroke-width: 3px; }
.pulse-ring { transform-origin: center; transform-box: fill-box; animation: pulse 1.8s ease-out infinite; }
@keyframes pulse {
  0% { opacity: 0.9; transform: scale(0.7); }
  70% { opacity: 0; transform: scale(1.6); }
  100% { opacity: 0; transform: scale(1.6); }
}
.map-caption { min-height: 38px; margin-top: 8px; padding: 8px 10px; background: #f2f5f0; border-radius: 6px; font-size: 12.5px; color: #344e40; display: flex; flex-direction: column; gap: 2px; }
.map-caption strong { font-size: 13px; color: #163e32; }
.map-legend { list-style: none; display: flex; flex-wrap: wrap; gap: 10px 16px; margin: 10px 0 0; padding: 0; font-size: 12px; color: #50665e; }
.map-legend li { display: inline-flex; align-items: center; gap: 6px; }
.swatch { width: 16px; height: 12px; border-radius: 3px; display: inline-block; }
.swatch.dot { border-radius: 50%; width: 12px; height: 12px; }
.swatch.dashed { height: 0; border-top: 3px dashed #334155; border-radius: 0; width: 22px; }
.swatch.hatch { background: repeating-linear-gradient(45deg, rgba(220,38,38,.25) 0 3px, rgba(220,38,38,.08) 3px 6px); border: 1px dashed #dc2626; }
</style>
