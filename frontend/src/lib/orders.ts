import type { OrderStatus } from "./types";


// Words for each step, which differ for pickup and delivery.
export const orderStatusText = (status: OrderStatus, fulfillment: "PICKUP" | "DELIVERY" | null | undefined) =>
  ({
    NEW: "New",
    CONFIRMED: "Confirmed",
    ON_THE_WAY: "On the way",
    READY_FOR_PICKUP: "Ready for pickup",
    COMPLETED: fulfillment === "PICKUP" ? "Collected" : "Delivered",
  })[status];

// The next step a seller can take from here.
export const nextOrderStatus = (status: OrderStatus, fulfillment: "PICKUP" | "DELIVERY" | null | undefined): OrderStatus | null => {
  if (status === "NEW") return "CONFIRMED";
  if (status === "CONFIRMED") return fulfillment === "PICKUP" ? "READY_FOR_PICKUP" : "ON_THE_WAY";
  if (status === "ON_THE_WAY" || status === "READY_FOR_PICKUP") return "COMPLETED";
  return null;
};

export const nextOrderAction = (status: OrderStatus, fulfillment: "PICKUP" | "DELIVERY" | null | undefined) =>
  ({
    NEW: "Confirm order",
    CONFIRMED: fulfillment === "PICKUP" ? "Mark ready for pickup" : "Mark on the way",
    ON_THE_WAY: "Mark delivered",
    READY_FOR_PICKUP: "Mark collected",
    COMPLETED: "",
  })[status];
