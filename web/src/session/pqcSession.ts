import * as jam from "@jamscript/client";
import { formatLocusId } from "@archelabs/locus";
import type { LocusWebSession } from "./types.js";

type Signer = LocusWebSession["ownershipSession"]["signer"] & { lock(): void };
type Factory = { fromSeed(seed: Uint8Array): Signer };

function signerFactory(): Factory | null {
  const value = Reflect.get(jam, "MlDsa65OwnershipSigner") as Factory | undefined;
  return typeof value?.fromSeed === "function" ? value : null;
}

export function canUnlockPqcWallet(): boolean {
  return signerFactory() !== null;
}

export async function unlockPqcWallet(seed: Uint8Array, scope: string): Promise<LocusWebSession> {
  const factory = signerFactory();
  if (!factory) throw new Error("The JamScript client does not support PQC wallets");
  const signer = factory.fromSeed(seed);
  try {
    const controller = await signer.getController();
    if (Number(controller.kind) !== 5 || controller.public.length !== 1952) throw new Error("Invalid PQC controller");
    const address = formatLocusId(controller);
    return {
      kind: "pqc",
      owner: controller,
      controller,
      ownershipSession: { signer, subject: controller },
      label: "ML-DSA-65",
      address,
      pqcScope: scope,
      cleanup: () => signer.lock(),
    };
  } catch (error) {
    signer.lock();
    throw error;
  }
}
