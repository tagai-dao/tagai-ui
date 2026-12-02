const towns = ["山口集市", "渡口", "海港"];
const rates = [4, 7, 10];
let stop, coins, tea, demand;
const el = (id) => document.getElementById(id);
function restart() {
  stop = 0;
  coins = 12;
  tea = 0;
  demand = 0;
  el("log").textContent = "带着 12 枚金币出发，沿途买卖茶叶赚取差价。";
  render();
}
function render() {
  const done = stop === rates.length;
  el("town").textContent = done
    ? "旅途结束"
    : (towns[stop] ?? `第 ${stop + 1} 站`);
  el("inventory").textContent = coins + " 枚金币 · " + tea + " 袋茶";
  el("quote").textContent = done
    ? "本次收益：" + (coins - 12) + " 枚金币"
    : "商人报价：" + (rates[stop] + demand) + " 金币 / 袋";
  el("buy").disabled = done || coins < rates[stop] + demand;
  el("sell").disabled = done || tea === 0;
  el("next").textContent = done
    ? "再走一次"
    : stop === rates.length - 1
      ? "结算剩余货物"
      : "去下一站";
}
el("buy").onclick = () => {
  coins -= rates[stop] + demand;
  tea++;
  demand++;
  render();
};
el("sell").onclick = () => {
  demand = Math.max(0, demand - 1);
  coins += rates[stop] + demand;
  tea--;
  render();
};
el("next").onclick = () => {
  if (stop === rates.length) return restart();
  if (stop === rates.length - 1) {
    coins += tea * rates[stop];
    tea = 0;
  }
  stop++;
  demand = 0;
  render();
};
restart();
