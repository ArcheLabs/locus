import {readFileSync,writeFileSync} from "node:fs";
import {randomInt} from "node:crypto";
import {resolve} from "node:path";
import {createRequire} from "node:module";
const require = createRequire(resolve(process.argv[2],"packages/client/package.json"));
const {blake2AsHex} = require("@polkadot/util-crypto");
const codeHash=blake2AsHex(readFileSync("art/jam-native-service.jam"),256);
const abi=JSON.parse(readFileSync("art/native.abi.json"));
if(codeHash!==abi.codeHash || abi.receiptFormat!=="packet-v1" || !abi.actions.every(a=>a.auth==="dual-v1"))
  throw Error("Expected signed Locus artifact with receipts");
writeFileSync("deploy.json", JSON.stringify({confirmation:"local",finalized:false,
  service:randomInt(65536,2**32-256),codeHash},null,2),{flag:"wx"});
