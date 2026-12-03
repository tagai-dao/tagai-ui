import { createApp, h } from "vue";
import { createRouter, createWebHistory, RouterView } from "vue-router";
import Detail from "../../../src/views/DesktopGame.vue";
const router = createRouter({
  history: createWebHistory(),
  routes: [{ path: "/bsc/games/:id", component: Detail }],
});
createApp({ render: () => h(RouterView) })
  .use(router)
  .mount("#app");
