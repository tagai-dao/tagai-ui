// The native chat doesn't display project checkpoints, file changes or internal reasoning.
export function chatTranscript(detail, hasLegacyHistory) {
  const messages = [];
  let activeTurn, firstUser = true;
  for (const turn of detail.turns) {
    if (turn.status === "inProgress") activeTurn = turn.id;
    for (const item of turn.items) {
      const at = item.timestamp ?? Date.parse(detail.conversation.createdAt);
      const emit = (role, fields) => messages.push({ role, at, ...fields });
      if (item.type === "userMessage") {
        let text = item.text;
        const separator = "\n当前请求：";
        if (firstUser && hasLegacyHistory && text.startsWith("旧对话记录（仅供参考）：") && text.includes(separator))
          text = text.slice(text.indexOf(separator) + separator.length);
        firstUser = false;
        emit("user", { text });
      } else if (item.type === "agentMessage") {
        if (item.text || item.error) emit("assistant", { text: [item.text, item.error?.message].filter(Boolean).join("\n") });
      } else if (item.type === "dynamicToolCall" || item.type === "mcpToolCall") {
        emit("tool", { name: item.tool, result: item.output ?? item.status });
      } else if (item.type === "approvalRequest" && item.status === "inProgress") {
        emit("assistant", { text: "Agent 请求操作权限", approval: item.request, requestId: item.requestId });
      } else if (item.type === "userInputRequest" && item.status === "inProgress") {
        emit("assistant", { questions: item.questions, requestId: item.requestId });
      }
    }
  }
  return { messages, activeTurn, running: !!activeTurn || detail.agent.status === "running", error: detail.agent.error };
}
