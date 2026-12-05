// Desktop chat sessions have always been registered under
// <profile>/chat-workspaces/<conversation UUID>. Do not use display names
// or project type: users can choose both for genuine Studio projects.
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export function studioProjects(rows, chatRoots = []) {
  return rows.filter(({workspacePath}) => {
    if (typeof workspacePath !== "string") return true;
    const folder = workspacePath.replace(/\/+$/, "");
    const split = folder.lastIndexOf("/");
    return !uuid.test(folder.slice(split + 1)) || !chatRoots.includes(folder.slice(0, split));
  });
}
