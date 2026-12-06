import { useState } from "react";
import { parseLocusId, type LocusClient } from "@archelabs/locus";
import { ActionButton } from "../components/ActionButton.js";

export function PqcControllerPanel({ locus, enabled }: { locus: LocusClient; enabled: boolean }) {
  const [controllerId, setControllerId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  async function updateGrant(operation: "add" | "revoke") {
    if (busy || !enabled) return;
    setError("");
    setStatus("");
    if (controllerId.trim().length > 2700) {
      setError("Enter a valid ML-DSA-65 Locus ID.");
      return;
    }
    let controller;
    try {
      controller = parseLocusId(controllerId);
      if (Number(controller.kind) !== 5) throw new Error("Invalid controller kind");
    } catch {
      setError("Enter a valid ML-DSA-65 Locus ID.");
      return;
    }
    setBusy(true);
    try {
      const submitted = await (operation === "add" ? locus.addController(controller) : locus.revokeController(controller));
      setStatus(`Waiting for finalization. Transaction ${submitted.transactionId}`);
      const result = await locus.waitForActionByHash(submitted.transactionId, submitted.actionHash, { timeoutMs: 180_000 });
      if (result.actionReceipt.status !== "applied") throw new Error("The controller change was rejected on-chain.");
      setStatus(operation === "add" ? "PQC controller authorized and finalized." : "PQC controller revoked and finalized.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to confirm the controller change.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="account-center-section">
      <h3>PQC controller</h3>
      <label>
        ML-DSA-65 Locus ID
        <input aria-label="ML-DSA-65 Locus ID" value={controllerId} disabled={busy} onChange={(event) => setControllerId(event.target.value)} />
      </label>
      <ActionButton size="small" disabled={!enabled || busy || !controllerId.trim()} onClick={() => void updateGrant("add")}>Authorize controller</ActionButton>
      <ActionButton size="small" variant="danger" disabled={!enabled || busy || !controllerId.trim()} onClick={() => void updateGrant("revoke")}>Revoke controller</ActionButton>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
