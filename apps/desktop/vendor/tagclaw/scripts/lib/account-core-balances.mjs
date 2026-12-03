import { formatUnits, getAddress } from "ethers";
import { MULTICALL3, SETTLEMENT, WBNB } from "./deployment.mjs";
import { call, MULTICALL_ABI } from "./snapshot.mjs";
import { ERC20_BALANCE_ABI } from "./erc20-abi.mjs";

// A bounded basic portfolio requiring neither the catalog nor a signing wallet.
export async function coreBalances(snapshot, { address }) {
  const wallet = getAddress(address).toLowerCase();
  const tokens = [
    [SETTLEMENT, "USDT"],
    [WBNB, "WBNB"],
  ];
  const values = await snapshot.read([
    call(MULTICALL3, MULTICALL_ABI, "getEthBalance", [wallet]),
    ...tokens.flatMap(([token]) => [
      call(token, ERC20_BALANCE_ABI, "balanceOf", [wallet]),
      call(token, ERC20_BALANCE_ABI, "decimals"),
    ]),
  ]);
  return {
    wallet,
    ...snapshot.metadata(),
    assets: [
      { key: "native", symbol: "BNB", amount: formatUnits(values[0], 18) },
      ...tokens.map(([token, symbol], i) => ({
        key: token.toLowerCase(),
        symbol,
        amount: formatUnits(values[1 + i * 2], Number(values[2 + i * 2])),
      })),
    ],
  };
}
