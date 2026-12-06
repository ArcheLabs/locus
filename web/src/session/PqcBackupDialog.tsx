import { useEffect, useRef, useState } from "react";
import { ActionButton } from "../components/ActionButton.js";
import { Modal } from "../components/Modal.js";
import { encryptPqcSeed, withDecryptedPqcSeed } from "./pqcKeyBackup.js";

type Props = { onClose: () => void; onUnlock?: (seed: Uint8Array, subjectId: string) => Promise<void> };

export function PqcBackupDialog({ onClose, onUnlock }: Props) {
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [subjectId, setSubjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const active = useRef(false);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function run() {
    if (busy || !password) return;
    setError("");
    setStatus("");
    if (!window.isSecureContext || !globalThis.crypto?.subtle) {
      setError("Open Locus over HTTPS to use wallet backups.");
      return;
    }
    if (!file && password !== confirmation) {
      setError("The backup passwords must match.");
      return;
    }
    setBusy(true);
    try {
      if (file) {
        if (file.size > 128) throw new Error("Unsupported Locus PQC backup");
        const backup = new Uint8Array(await file.arrayBuffer());
        await withDecryptedPqcSeed(backup, password, (seed) => active.current && onUnlock ? onUnlock(seed, subjectId.trim()) : undefined);
        if (active.current) setStatus("Backup verified. Keep the file and password for wallet recovery.");
      } else {
        const seed = crypto.getRandomValues(new Uint8Array(32));
        try {
          const backup = await encryptPqcSeed(seed, password);
          if (!active.current) return;
          const url = URL.createObjectURL(new Blob([Uint8Array.from(backup)], { type: "application/octet-stream" }));
          const link = document.createElement("a");
          link.href = url;
          link.download = "locus-pqc-wallet.bin";
          document.body.append(link);
          link.click();
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          setStatus("Encrypted backup downloaded. Keep the file and password for wallet recovery.");
        } finally {
          seed.fill(0);
        }
      }
      if (active.current) {
        setPassword("");
        setConfirmation("");
      }
    } catch (cause) {
      if (active.current) setError(file && cause instanceof Error ? cause.message : "Could not create the encrypted backup.");
    } finally {
      if (active.current) setBusy(false);
    }
  }

  return (
    <Modal open title="PQC wallet backup" onClose={onClose}>
      <p className="modal-lead">Create an encrypted ML-DSA-65 wallet backup or verify one you already have.</p>
      <form className="account-picker" onSubmit={(event) => { event.preventDefault(); void run(); }}>
        <label htmlFor="pqc-backup-file">Existing backup (optional)</label>
        <input id="pqc-backup-file" type="file" accept=".bin,application/octet-stream" disabled={busy} onChange={(event) => { setFile(event.target.files?.[0] ?? null); setStatus(""); setError(""); }} />
        {file && onUnlock && <>
          <label htmlFor="pqc-subject-id">Delegate for Locus ID (optional)</label>
          <input id="pqc-subject-id" value={subjectId} maxLength={2700} disabled={busy} onChange={(event) => setSubjectId(event.target.value)} />
        </>}
        <label htmlFor="pqc-backup-password">Backup password</label>
        <input id="pqc-backup-password" type="password" autoComplete={file ? "current-password" : "new-password"} value={password} disabled={busy} required onChange={(event) => setPassword(event.target.value)} />
        {!file && <>
          <label htmlFor="pqc-backup-confirmation">Confirm password</label>
          <input id="pqc-backup-confirmation" type="password" autoComplete="new-password" value={confirmation} disabled={busy} required onChange={(event) => setConfirmation(event.target.value)} />
        </>}
        <ActionButton type="submit" variant="primary" fullWidth disabled={busy || !password}>{busy ? "Processing…" : file ? onUnlock ? "Unlock PQC wallet" : "Verify backup" : "Download encrypted backup"}</ActionButton>
      </form>
      {error && <div className="transaction-error" role="alert">{error}</div>}
      {status && <p role="status">{status}</p>}
    </Modal>
  );
}
