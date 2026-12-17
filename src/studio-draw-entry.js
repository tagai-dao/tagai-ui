// Remove the fragment before importing the wallet SDK or application modules.
const encoded = location.hash.slice(1);
history.replaceState(null, "", location.pathname);
const load = (ticket, reply) =>
  import("./react_app/StudioDraw.jsx")
    .then(({ mount }) => mount(encoded, ticket, reply))
    .catch(() => {
      document.getElementById("review").textContent =
        "无法加载交易核对页，请返回 Studio 重试。";
    });

if (/^player-[a-f0-9-]{36}$/.test(encoded) && window.opener) {
  const origin = "https://play.tagclaw.com";
  const reply = (data) =>
    window.opener?.postMessage(
      { ...data, type: "tc-shop-result", nonce: encoded },
      origin,
    );
  const init = (e) => {
    if (
      e.origin !== origin ||
      e.source !== window.opener ||
      e.data?.type !== "tc-shop-order" ||
      e.data.nonce !== encoded
    )
      return;
    window.removeEventListener("message", init);
    load(e.data.ticket, reply);
  };
  window.addEventListener("message", init);
  reply({ phase: "ready" });
} else document.getElementById("review").textContent = "请从游戏商店重新发起交易。";
