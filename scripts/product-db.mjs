import path from "node:path";
import { fileURLToPath } from "node:url";
import { openProductStore, emptyWorkspace } from "../server/product/store.mjs";
import { hashPassword } from "../server/product/auth.mjs";
import { ProductError } from "../server/product/errors.mjs";

export const syntheticAccounts = Object.freeze([
  { email: "admin@icecoach.test", name: "Local Admin", role: "admin", coachId: null },
  { email: "coach@icecoach.test", name: "Local Coach", role: "coach", coachId: "local-coach" },
  { email: "coach2@icecoach.test", name: "Other Coach", role: "coach", coachId: "other-coach" },
  { email: "student@icecoach.test", name: "Local Student", role: "student", coachId: null },
  { email: "student2@icecoach.test", name: "Other Student", role: "student", coachId: null },
]);
export const syntheticPassword = "LocalTest2026!";
function phoenixSeedDates(now) {
  const instant = new Date(now);
  if (!Number.isFinite(instant.getTime())) throw new ProductError(400, "seed-time", "测试数据日期无效。");
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Phoenix", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(instant).map(part => [part.type, part.value]));
  return Array.from({ length: 21 }, (_, index) =>
    new Date(Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day) + index + 1)).toISOString().slice(0, 10));
}
export async function seedProductDatabase({ databasePath, clock = () => new Date(), now = clock() }) {
  const store = openProductStore({ databasePath });
  try {
    if (store.getMetadata("synthetic-seed") === "v1") return { seeded: false, alreadySeeded: true };
    const dates = phoenixSeedDates(now);
    const seededAt = new Date(now).toISOString();
    const hashes = await Promise.all(syntheticAccounts.map(() => hashPassword(syntheticPassword)));
    return store.transaction(() => {
      // Recheck under the write lock after password derivation; another process may have written.
      if (store.getMetadata("synthetic-seed") === "v1") return { seeded: false, alreadySeeded: true };
      const initial = store.readWorkspace();
      if (store.listUsers().length || initial.revision !== 0 || JSON.stringify(initial.data) !== JSON.stringify(emptyWorkspace())) {
        throw new ProductError(409, "seed-nonempty", "仅允许对新空数据库显式安装测试数据，已有数据未修改。");
      }
      const users = syntheticAccounts.map((account, index) => store.createUser({ ...account, passwordHash: hashes[index], status: "active" }));
      const adminId = users.find(user => user.role === "admin").id;
      const data = emptyWorkspace();
      data.productTimezone = "America/Phoenix";
      data.rinks = [{ id: "local-rink", name: "Local Test Rink", address: "Synthetic local test venue", timezone: "America/Phoenix", active: true, closures: [] }];
      data.rinkPermissions = [];
      const lesson = { id: "local-30", name: "30 min private lesson", duration: 30, price: 60, custom: false };
      const photos = { "local-coach": "/assets/coaches/maya-chen.jpg", "other-coach": "/assets/coaches/alex-rivera.jpg" };
      for (const user of users.filter(account => account.role === "coach")) {
        const { coachId } = user;
        data.coachProfiles[coachId] = {
          coachId, name: user.name, rate: 60, basePriceUnitMinutes: 30,
          homeRink: "Local Test Rink", servedRinks: ["Local Test Rink"],
          lessonOptions: [{ ...lesson }], photoUrl: photos[coachId],
          bio: "Synthetic local testing account", teachingDisciplines: [], specialties: [],
          customSpecialties: [], selectedCustomSpecialties: [],
        };
        // Explicit fixture grants only these seeded identities, never newly registered users.
        data.rinkPermissions.push({ id: `seed-permission-${coachId}`, coachId, rinkId: "local-rink", status: "approved", updatedAt: seededAt, updatedBy: adminId });
        for (const date of dates) {
          for (let hour = 9; hour < 12; hour++) {
            for (const minute of [0, 30]) {
              const start = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
              const end = minute === 0 ? `${String(hour).padStart(2, "0")}:30` : `${String(hour + 1).padStart(2, "0")}:00`;
              data.slots.push({ id: `${coachId}-${date}-${start}`, coachId, date, start, end,
                location: "Local Test Rink", availabilityLocation: "Local Test Rink", lessonId: lesson.id,
                lessonName: lesson.name, lessonDuration: 30, lessonPrice: 60, booked: false, student: null });
            }
          }
        }
      }
      data.freestyleSessions = dates.map(date => ({ id: `seed-session-${date}`, rinkId: "local-rink", date,
        start: "09:00", end: "12:00", name: "Local test freestyle", price: 0, capacity: 20, active: true }));
      store.writeWorkspace({ expectedRevision: 0, data });
      store.setMetadata("synthetic-seed", "v1");
      store.appendAudit({ actorId: adminId, action: "synthetic-seed", details: { fixtureVersion: 1, firstDate: dates[0], lastDate: dates.at(-1) }, at: seededAt });
      return { seeded: true, firstDate: dates[0], lastDate: dates.at(-1), timezone: "America/Phoenix", accounts: syntheticAccounts.map(({ email, role }) => ({ email, role })), password: syntheticPassword, warning: "本地合成测试账户，请勿用于生产。" };
    });
  } finally { store.close(); }
}
export async function runProductDbCli(args) {
  const [command, flag, databasePath, ...extra] = args;
  if (!["init", "validate", "seed"].includes(command) || flag !== "--database" || !databasePath || extra.length) {
    throw new Error("Usage: node scripts/product-db.mjs init|validate|seed --database /ABS/OUTSIDE/ROOT.sqlite");
  }
  if (command === "seed") return seedProductDatabase({ databasePath });
  const store = openProductStore({ databasePath });
  try { return { command, ...store.validate(), databasePath }; }
  finally { store.close(); }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { console.log(JSON.stringify(await runProductDbCli(process.argv.slice(2)), null, 2)); }
  catch (error) { console.error(error.code || "error", error.message); process.exitCode = 1; }
}
