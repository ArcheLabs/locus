import * as jam from "@jamscript/client";
import { formatLocusId, parseLocusId, type LocusClient } from "@archelabs/locus";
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

export async function unlockPqcWallet(seed: Uint8Array, scope: string, locus: LocusClient, subjectId: string): Promise<LocusWebSession> {
  const factory = signerFactory();
  if (!factory) throw new Error("The JamScript client does not support PQC wallets");
  const signer = factory.fromSeed(seed);
  try {
    const controller = await signer.getController();
    if (Number(controller.kind) !== 5 || controller.public.length !== 1952) throw new Error("Invalid PQC controller");
    const address = formatLocusId(controller);
    const owner = subjectId ? parseLocusId(subjectId) : controller;
    if (subjectId && formatLocusId(owner) !== address && await locus.getControllerStatusFinalized(owner, controller) !== "active") {
      throw new Error("This wallet has no finalized PQC controller grant for the requested Locus ID.");
    }
    return {
      kind: "pqc",
      owner,
      controller,
      ownershipSession: { signer, subject: owner },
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
