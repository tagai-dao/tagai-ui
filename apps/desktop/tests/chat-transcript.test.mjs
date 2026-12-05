import test from "node:test";
import assert from "node:assert/strict";
import { chatTranscript } from "../electron/chat-transcript.mjs";
import { orderTimeline } from "../src/order-timeline.mjs";

test("Desktop transcript preserves messages, tools and pending consent, but not project or reasoning details", () => {
  const state = chatTranscript({conversation:{createdAt:new Date(0).toISOString()},agent:{status:"running"},turns:[
    {id:"turn",status:"inProgress",items:[
      {type:"userMessage",text:"旧对话记录（仅供参考）：[]\n当前请求：Hello",changes:{files:["hidden"]}},
      {type:"reasoning",text:"hidden"},
      {type:"mcpToolCall",tool:"lookup",output:"found"},
      {type:"agentMessage",text:"Here",timestamp:42},
      {type:"approvalRequest",status:"inProgress",request:{tool:"read"},requestId:"gate"},
    ]},
  ]}, true);
  assert.deepEqual(state.messages.map(m=>m.role),["user","tool","assistant","assistant"]);
  assert.equal(state.messages[0].text,"Hello");
  assert.equal(state.messages[1].result,"found");
  assert.equal(state.messages[2].at,42);
  assert.equal(state.messages[3].requestId,"gate");
  assert.equal(state.activeTurn,"turn");
  assert.ok(!JSON.stringify(state).includes("hidden"));
});
test("ordinary chat joins legacy and scoped order cards, never another project's", () => {
  const rows = ["chat-id","studio:folder","studio:other"].map((conversationId,id)=>({conversationId,id}));
  assert.deepEqual(orderTimeline([],rows,[],"chat-id","studio:folder").map(e=>e.order.id),[0,1]);
});
