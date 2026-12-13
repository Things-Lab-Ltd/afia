// Gives a phone number access to the Afia admin panel: npm run admin:grant -- 08031234567
// Pass --revoke to take it away. The person logs in normally with their phone number.
require("dotenv").config({ quiet: true });
const prisma = require("../src/config/prismaClient");
const { normalizeNigerianPhone } = require("../src/utils/phone");

const main = async () => {
  const args = process.argv.slice(2);
  const revoke = args.includes("--revoke");
  const phone = normalizeNigerianPhone(args.find((a) => !a.startsWith("--")) ?? "");
  if (!phone) throw new Error("Usage: npm run admin:grant -- 08031234567 [--revoke]");
  const user = await prisma.user.upsert({
    where: { phone },
    update: { role: revoke ? "OWNER" : "ADMIN", tokenVersion: { increment: 1 } },
    create: { phone, role: revoke ? "OWNER" : "ADMIN" },
  });
  console.log(`${phone} is ${user.role === "ADMIN" ? "now an Afia admin" : "no longer an admin"}. They need to log in again.`);
};

main()
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
