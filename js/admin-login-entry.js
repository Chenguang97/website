import { initializeAuthPage } from "./service/auth-page.js";
export const authController = initializeAuthPage({ role: "admin" });
export const ready = authController.ready;
