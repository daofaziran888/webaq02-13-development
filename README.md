# 测绘外业记录

登记测区控制点与观测手簿，管理仪器台账与坐标转换，生成测绘成果报告。

界面使用 Vue 3 + Vite + TypeScript。业务数据由
`frontend/src/data/` 下的本地数据层提供：首次打开用示例数据播种，之后的登记、筛选与状态流转
结果都持久化在浏览器 `localStorage` 里，刷新或重开浏览器都还在。dev server 已关掉自动打开页面，
启动后按终端打印的地址手工打开。

## 目录结构

```text
.
├── frontend/                 Vue 3 + Vite + TypeScript 前端（唯一运行单元）
│   ├── src/views/WorkbenchView.vue|tsx  全部模块共享工作台
│   ├── src/domain/           每个模块独立数据计算与状态逻辑
│   ├── src/api/local-service.ts   本地数据服务：列表、筛选、动作流转、导出
│   ├── src/data/             模块元数据 / 示例数据 / localStorage 持久化
│   └── vite.config.ts        dev server 配置（open: false，无 /api 代理）
├── .gitignore
└── docker-compose.yml
```

## 启动

```bash
cd frontend
npm ci
npm run dev
```

前端默认监听 `http://127.0.0.1:5173/`，dev server 不会自动打开浏览器，需要自己访问。

生产构建：

```bash
cd frontend
npm run build
```

## 业务模块

| 模块 | 目录 | 业务对象 | 主要字段 |
| --- | --- | --- | --- |
| 测区登记 | `zone` | 测区登记 | 测区名称、坐标范围、作业日期 |
| 控制点记 | `control` | 控制点记 | 点号、X坐标、Y坐标 |
| 水准观测 | `leveling` | 水准观测 | 起点号、终点号、高差值 |
| 导线记录 | `traverse` | 导线记录 | 测站编号、前视点、水平角 |
| 碎部点记 | `detail` | 碎部点记 | 点号、地物名称、连接关系 |
| 外业草图 | `sketch` | 外业草图 | 图幅编号、草图名称、绘制人员 |
| 卫星定位 | `gnss` | 卫星定位 | 点号、卫星数量、定位精度 |
| 实地拍照 | `photo` | 实地拍照 | 照片编号、拍摄对象、拍摄方位 |
| 仪器台账 | `instrument` | 仪器台账 | 仪器编号、检定日期、精度等级 |
| 标石记录 | `monument` | 标石记录 | 点号、标石类型、埋设日期 |
| 坐标转换 | `transform` | 坐标转换 | 源坐标系、目标系、转换参数 |
| 界址记录 | `boundary` | 界址记录 | 界址点号、相邻宗地、边长距离 |
| 内业审查 | `review` | 内业审查 | 图幅编号、审查结论、审查人员 |
| 测绘报告 | `report` | 测绘报告 | 项目名称、完成日期、提交单位 |
| 成果归档 | `archive` | 成果归档 | 档案编号、归档日期、保管期限 |
| 平差计算 | `calc` | 平差计算 | 项目编号、平差方法、闭合精度 |
| 元数据录 | `metadata` | 元数据录 | 项目编号、采用基准、比例尺 |
| 外业交接 | `handover` | 外业交接 | 交出人员、接手人员、交接区域 |

## 控制点归属核对（19-S 重叠点）

控制点记页面（`/control`）头部的「归属核对」按钮打开按需加载的核对控制台
（`src/views/control/AttributionConsole.vue` 与 `src/domain/attribution.ts`，
仅在点击后动态导入，不占用控制点生产页的首次脚本传输）：

- **归属结论**：以控制点登记坐标核对全部测区**有效矩形**（`src/data/attribution-model.ts`
  中的 `Rect`），识别北坡/山脊重叠；复现旧的「登记顺序首匹配」结论（山脊排在前面时
  直接显示归属山脊），并给出冲突裁决与同测线已领点优先延续建议。
- **查图**：控制台内置 SVG 示意图（矩形、重叠区、L19/L20 测线、K-W1 外围控制线），
  另保留 `/desk.html` 路线图册入口。
- **领用权限与作业范围**：`queryClaimPermission` 核对经办资格、已签认且覆盖该点的
  正式派工、同测线已领点；两区经办可共享查阅，但同一重叠点只允许一份有效负责交接。
- **确定接办**：`acceptPointHandover` 是带排他复查的事务，成功后追加唯一
  `HAND-*` 外业交接与 `RCPT-*` 作业回执，并把交接快照投影到 `handover` 模块行
  （含控制点登记、所领范围、当时有效资料、接办人）；另一方再提交被拒绝，
  同经办重复提交幂等。已合法分派的点（如吴工的 19-A）与历史回执只追加、不改写。
- 案例状态存于 `survey-field-desk:attribution-case:v1`；派工/领取/回执/交接同时
  投影到 `survey-field-desk:entries` 的 `dispatch`、`pointClaim`、`workReceipt`、
  `handover` 键。外部核验可直接向 `survey-field-desk:entries` 注入含矩形几何
  （`范围矩形` JSON 或扁平坐标字段）的夹具，领域层会派生案例。

性能约定：生产构建（`npm run build && npm run preview`）下，新 Chromium 打开
`/control` 且在点击「归属核对」前，全部脚本资源的 `encodedBodySize` 之和不超过
47500 B（基线约 54231 B）；核对控制台及其地图/领域逻辑在点击后才传输。

## 约定

- 所有模块共享 `frontend/src/views/WorkbenchView.vue|tsx`，读写统一走
  `frontend/src/api/local-service.ts`。
- 字段、状态、动作与流转目标集中在 `frontend/src/data/modules.ts`；示例数据在
  `frontend/src/data/seed.ts`。
- 状态流转由 `local-service.ts` 统一落盘，模块级字段校验和动作规则在
  `frontend/src/domain/<模块>.ts`，共享页面不写业务判断。
- 想回到初始数据：清掉浏览器里 `survey-field-desk:entries` 这一项，或调用 `resetModule(模块)`。
