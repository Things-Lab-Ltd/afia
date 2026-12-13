// What each role in a shop may do. The owner is the user on Shop.ownerId; managers and staff are ShopMembers.
const ROLE_PERMISSIONS = {
  OWNER: ["*"],
  MANAGER: [
    "shop.view",
    "shop.status", // "Closed today" switch
    "product.view",
    "product.edit",
    "product.cost",
    "stock.adjust",
    "sale.create",
    "sale.pay",
    "sale.cancel",
    "sale.viewAll",
    "sale.discount", // not bound by the staff discount limit or minimum prices
    "sale.confirmTransfer", // ticks a bank transfer as received
    "day.close",
    "stock.count",
    "shift.clock",
    "approvals.decide",
    "expense.record",
    "expense.manage", // sees and removes everyone's expenses
    "purchase.manage", // suppliers, stock bought in, paying suppliers
    "order.manage", // storefront orders: see all of them, move them along
    "promo.manage", // discount codes, flash sales, bundles, answering offers
    "question.answer", // buyers' questions on products (answers are public)
    "review.reply", // public replies to buyers' reviews
    "customer.view",
    "reports.view",
    "activity.view",
  ],
  // Staff can count the till at close of day, but never see what it should hold.
  // Stock counts by staff are blind too, and wait for the owner to apply them.
  // Staff can record what they spend from the drawer (e.g. transport); they see only their own.
  // Storefront orders belong to the shop, not to whoever is on shift, so staff see and handle them all.
  STAFF: ["shop.view", "product.view", "sale.create", "sale.pay", "customer.view", "day.close", "stock.count", "shift.clock", "expense.record", "order.manage", "question.answer"],
};

const can = (role, permission) => {
  const allowed = ROLE_PERMISSIONS[role] ?? [];
  return allowed.includes("*") || allowed.includes(permission);
};

const permissionsFor = (role) =>
  role === "OWNER"
    ? [...new Set(Object.values(ROLE_PERMISSIONS).flat().filter((p) => p !== "*")), "shop.edit", "shop.delete", "staff.manage"]
    : [...ROLE_PERMISSIONS[role]];

// Never allowed from a shared shop phone, whoever unlocked it: these change who can get in.
const DEVICE_DENIED = ["shop.edit", "shop.delete", "staff.manage"];

module.exports = { ROLE_PERMISSIONS, can, permissionsFor, DEVICE_DENIED };
