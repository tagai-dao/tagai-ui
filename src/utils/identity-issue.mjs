import {
  encodeAbiParameters,
  parseAbiParameters,
  parseAbi,
  parseUnits,
  zeroAddress,
} from "viem";

// BSC IndexBroker V2, burn template with handle support. Only Pump-issued
// assets are supported here. External pricing requires a separate review.
export const factory = "0x835e047d4be6548e95f2cbb9ac02d62efa2508a0";
const template = "0x1ccecded84c825e413f1849fdf55423d07dc9ab6";
const amm = "0x2a1b1c08642ad98a691167efec7b4e43d2a1133b";
const pumps = [
  "0x2c2f4e8d85c02a065f109c74d9b27186ae65adfa",
  "0xcd4e721fc418f4d723c04c71e8d8eccb75c3cd34",
  "0x97f35b4631f4ffbf8050b17fda6579d6f60a289d",
  "0xee8d16f44c89b5f858e223ab77c6091e184aadf8",
  "0x01b2308653c7e371b28a862444a40c12ca18b353",
  "0x3b174db24a44d7172c1f4fb8ab387f3931681c24",
  "0x94c5293001c57727291fd4865107f0b34eed471f",
];
const abi = parseAbi([
  "function supportedNFTTemplate(address) view returns (bool)",
  "function ammTemplate() view returns(address)",
  "function supportedPump(address) view returns(bool)",
  "function createdTokens(address) view returns(bool)",
  "function decimals() view returns(uint8)",
  "function verifyContract(address) view returns(bool)",
]);
export async function resolvePump(client, s) {
  const read = (address, functionName, ...args) => ({
    address,
    functionName,
    args,
    abi,
  });
  const calls = [
    read(factory, "supportedNFTTemplate", template),
    read(factory, "ammTemplate"),
    read(s.token, "decimals"),
    read(
      "0xe10f967dd356504edb731612789d0d0f0ba2929f",
      "verifyContract",
      factory,
    ),
    ...pumps.flatMap((p) => [
      read(factory, "supportedPump", p),
      read(p, "createdTokens", s.token),
    ]),
  ];
  const results = await client.multicall({
    contracts: calls,
    blockNumber: BigInt(s.block),
    multicallAddress: "0xca11bde05977b3631167028862be2a173976ca11",
    batchSize: 0,
    allowFailure: true,
  });
  const [enabled, vault, decimals, registered, ...pairs] = results.map((r) =>
    r.status === "success" ? r.result : null,
  );
  const matches = pumps.filter(
    (_, i) => pairs[i * 2] === true && pairs[i * 2 + 1] === true,
  );
  if (
    !enabled ||
    vault?.toLowerCase() !== amm ||
    decimals !== 18 ||
    !registered ||
    matches.length !== 1
  )
    throw Error("当前代币、工厂或模板不支持自动发行，请前往 Nutbox 复核");
  return matches[0];
}
function price(v) {
  if (
    typeof v !== "string" ||
    !/^(0|[1-9]\d{0,40})(\.\d{1,18})?$/.test(v) ||
    parseUnits(v, 18) <= 0n
  )
    throw Error("请输入正数，最多 18 位小数");
  return parseUnits(v, 18);
}
export function metadata(fields) {
  const { name, symbol, ratio, nativePrice, maxSupply, pump } = fields || {};
  if (
    !pumps.includes(pump) ||
    typeof name !== "string" ||
    name.trim() !== name ||
    !name ||
    new TextEncoder().encode(name).length > 48 ||
    /[\p{C}]/u.test(name) ||
    typeof symbol !== "string" ||
    !/^[A-Z0-9]{1,16}$/.test(symbol) ||
    typeof maxSupply !== "string" ||
    !/^[1-9]\d{0,8}$/.test(maxSupply)
  )
    throw Error("请核对身份 NFT 名称、英文符号和发行上限");
  const config = encodeAbiParameters(
    parseAbiParameters("(uint16,uint16,uint8,bytes,address,address)"),
    [[100, 300, 3, "0x", zeroAddress, pump]],
  );
  return encodeAbiParameters(
    parseAbiParameters(
      "(string,address,address,address,uint256[],uint256[],uint256,uint256,uint256,uint256,uint256,uint16,bytes,bytes,bool,bool,address[],uint256[])",
    ),
    [
      [
        symbol,
        zeroAddress,
        zeroAddress,
        template,
        [0n, 2n, 4n, 6n],
        [10000n, 12000n, 15000n, 20000n],
        price(ratio),
        0n,
        0n,
        price(nativePrice),
        BigInt(maxSupply),
        0,
        config,
        "0x",
        false,
        false,
        ["0x000000000000000000000000000000000000dead"],
        [1n],
      ],
    ],
  );
}
