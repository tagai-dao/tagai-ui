export function orderState(order, now = Date.now()) {
  return order.status === "PREVIEW" &&
    Number.isFinite(order.plan?.expiresAt) &&
    order.plan.expiresAt * 1000 <= now
    ? "EXPIRED"
    : order.status;
}
export function orderTimeline(messages, orders, events, conversationId) {
  return [
    ...messages.map((message, index) => ({
      kind: "message",
      id: `message:${index}`,
      at: message.at || 0,
      message,
    })),
    ...orders
      .filter((row) => row.conversationId === conversationId)
      .map((order) => ({
        kind: "order",
        id: `order:${order.id}`,
        at: order.createdAt || 0,
        order,
      })),
    ...events
      .filter((row) => row.conversationId === conversationId)
      .map((message) => ({
        kind: "message",
        id: `event:${message.id}`,
        at: message.at || 0,
        message,
      })),
  ].sort((a, b) => a.at - b.at);
}
