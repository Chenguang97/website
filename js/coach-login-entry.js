import { initializeAuthPage } from "./service/auth-page.js";
export const authController = initializeAuthPage({ role: "coach" });
export const ready = authController.ready;
