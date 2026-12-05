import test from "node:test";
import assert from "node:assert/strict";
import { studioProjects } from "../ci/studio-project-list.mjs";

test("hide only direct conversation workspaces in this Desktop profile", () => {
  const uuid = "b83cd20c-f826-488b-b078-f8bf73deb7a9";
  const roots = ["/var/test/chat-workspaces","/private/var/test/chat-workspaces"];
  const rows = [
    roots[0]+"/"+uuid, roots[1]+"/"+uuid+"/",
    "/games/"+uuid, "/games/chat-workspaces/"+uuid, roots[0]+"-copy/"+uuid,
    roots[0]+"/my-game", roots[0]+"/my-game/"+uuid, undefined,
  ].map((workspacePath,id)=>({id,workspacePath,name:"TagClaw Desktop",type:"general"}));
  assert.deepEqual(studioProjects(rows, roots), rows.slice(2));
  assert.equal(rows.length,8);
  assert.deepEqual(studioProjects(rows),rows);
});
