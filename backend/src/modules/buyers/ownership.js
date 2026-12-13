// "This order is yours": it was placed with the phone number on your account (proven by SMS code).
// An account with no phone owns no orders. Comparing null to null would otherwise match every
// walk-in sale that has no phone, so always use this, never `invoice.customerPhone === user.phone`.
const ownsOrder = (invoice, user) => Boolean(user?.phone) && invoice?.customerPhone === user.phone;

module.exports = { ownsOrder };
