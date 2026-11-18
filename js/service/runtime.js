import { isPublicTimetable } from "./navigation.js";
import { createProductClient } from "./client.js";
import { connectServiceSource, synchronizeServiceIdentity } from "../core/config.js";
export const productClient = createProductClient({ onChange: synchronizeServiceIdentity, publicView: isPublicTimetable() });
connectServiceSource(productClient);
export { readServiceContext, requireServiceProjection } from "../core/config.js";
