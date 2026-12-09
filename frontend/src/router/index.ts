import { createRouter, createWebHistory } from 'vue-router'

// 运营概览仅在 "/" 访问时加载；控制点生产页 /control 的首次脚本传输不含概览页代码。
const Overview = () => import('@/views/Overview.vue')
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
