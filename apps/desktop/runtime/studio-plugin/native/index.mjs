export function activate(context) {
  context.registerTool(
    "community_card",
    async ({ title, community, description }) => ({
      text: JSON.stringify(
        { version: 1, status: "draft", title, community, description },
        null,
        2,
      ),
    }),
  );
}
