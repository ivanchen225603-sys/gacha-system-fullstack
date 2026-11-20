import { createRouter, createWebHashHistory } from 'vue-router'
import PoolsView from '@/views/PoolsView.vue'
import RecordsView from '@/views/RecordsView.vue'
import SimulationView from '@/views/SimulationView.vue'
import AuditView from '@/views/AuditView.vue'
export const ADMIN_MENU = [
  { path: '/pools', title: '卡池配置', component: PoolsView },
  { path: '/draws', title: '抽卡流水', component: RecordsView },
  { path: '/simulate', title: '规则实验室', component: SimulationView },
  { path: '/audit', title: '操作审计', component: AuditView },
]
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', redirect: '/pools' },
    ...ADMIN_MENU.map((item) => ({
      path: item.path,
      component: item.component,
      meta: { title: item.title },
    })),
    { path: '/:pathMatch(.*)*', redirect: '/pools' },
  ],
})
