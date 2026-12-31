const { z } = require("zod");
const { usernameField } = require("./subdomain.service");
const { normalizeNigerianPhone } = require("../../utils/phone");
const { isInNigeria } = require("../../utils/geo");
const { STATE_NAMES } = require("../../utils/states");

const nigerianPhone = z.string().transform((value, ctx) => {
  const phone = normalizeNigerianPhone(value);
  if (!phone) {
    ctx.addIssue({ code: "custom", message: "Enter a valid Nigerian mobile number" });
    return z.NEVER;
  }
  return phone;
});

const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v === "" ? null : v))
    .nullable()
    .optional();

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use 24-hour HH:MM");
const dayHours = z.object({ open: time, close: time }).nullable();
const hoursSchema = z
  .object({ mon: dayHours, tue: dayHours, wed: dayHours, thu: dayHours, fri: dayHours, sat: dayHours, sun: dayHours })
  .partial();

const shopFields = {
  type: z.enum(["PHYSICAL", "ONLINE"]),
  name: z.string().trim().min(2, "Shop name is too short").max(80),
  categoryId: z.uuid().nullable().optional(),
  description: optionalText(1000),
  phone: nigerianPhone,
  whatsapp: nigerianPhone.nullable().optional(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  addressLine: optionalText(200),
  building: optionalText(120),
  floor: optionalText(40),
  line: optionalText(40),
  shopNumber: optionalText(40),
  landmark: optionalText(200),
  area: optionalText(80),
  state: z.enum(STATE_NAMES, { message: "Pick the state your shop is in" }).nullable().optional(),
  hours: hoursSchema.nullable().optional(),
};

const hasPin = (shop) => shop.latitude != null && shop.longitude != null;
const pinInNigeria = (shop) => !hasPin(shop) || isInNigeria(shop.latitude, shop.longitude);
const pinMessage = { message: "The map pin must be in Nigeria", path: ["latitude"] };
const pinPair = (shop) => (shop.latitude === undefined) === (shop.longitude === undefined);

// Online stores have no map pin; any pin sent with one is dropped.
const dropPinIfOnline = (shop) => (shop.type === "ONLINE" ? { ...shop, latitude: null, longitude: null } : shop);

const createShopSchema = z
  .object({
    ...shopFields,
    type: shopFields.type.default("PHYSICAL"),
    latitude: shopFields.latitude.optional(),
    longitude: shopFields.longitude.optional(),
    // The shop's username and store link (<username>.afia.ng). Left out: one is made from the name.
    username: usernameField.optional(),
    // First shop only: the code of the trader who invited this seller. Blank means nobody.
    inviteCode: z
      .string()
      .trim()
      .transform((v) => v.replace(/\s+/g, "").toUpperCase())
      .refine((v) => v === "" || /^[A-Z0-9]{6}$/.test(v), "Invite codes are 6 letters and numbers")
      .optional(),
  })
  .refine((s) => s.type === "ONLINE" || hasPin(s), { message: "Drop a pin on the map so buyers can find your shop", path: ["latitude"] })
  .refine(pinInNigeria, pinMessage)
  .transform(dropPinIfOnline);

const updateShopSchema = z
  .object(shopFields)
  .partial()
  .refine(pinPair, { message: "Send latitude and longitude together", path: ["longitude"] })
  .refine(pinInNigeria, pinMessage)
  .transform(dropPinIfOnline);

// "Closed today" switch. reopenOn is the Enugu date the shop opens again; null opens it now.
const closedSchema = z.object({
  reopenOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
    .nullable(),
  note: optionalText(120),
});

// Limits for staff. Discount is in basis points of the listed total (500 = 5%).
const staffRulesSchema = z.object({
  staffMaxDiscountBps: z.number().int().min(0).max(10_000),
});

module.exports = { createShopSchema, updateShopSchema, closedSchema, staffRulesSchema, hoursSchema };
