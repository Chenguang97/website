import { startServicePage } from "./service/startup.js";
export const ready = startServicePage({ role: "coach", load: async () => {
  const { initializeCoachApp } = await import("./coach/app.js");
  const app = initializeCoachApp();
  const { readAvailabilityChanges } = await import("./core/state.js");
  const { hasUnsavedCoachProfileChanges } = await import("./coach/profile/save-controller.js");
  return { destroy: () => app.destroy(), beforeLogout() {
    if (!hasUnsavedCoachProfileChanges() && !readAvailabilityChanges().dirty) return true;
    return window.confirm("你有尚未保存的更改，确定要放弃这些更改并退出当前账号吗？");
  } };
} });
