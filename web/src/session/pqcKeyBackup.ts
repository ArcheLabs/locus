const seedLength = 32;
const saltLength = 16;
const ivLength = 12;
const tagLength = 16;
const iterations = 600_000;

const header = new TextEncoder().encode("LOCUS-ML-DSA-65-KEY-V1");
const backupLength = header.length + saltLength + ivLength + seedLength + tagLength;

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  if (password.length === 0) throw new Error("A backup password is required");
  const bytes = new TextEncoder().encode(password);
  try {
    const material = await crypto.subtle.importKey("raw", bytes, "PBKDF2", false, ["deriveKey"]);
    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    bytes.fill(0);
  }
}

export async function encryptPqcSeed(seed: Uint8Array, password: string): Promise<Uint8Array> {
  if (seed.length !== seedLength) throw new Error("Invalid ML-DSA-65 seed length");
  const plaintext = Uint8Array.from(seed);
  try {
    const salt = crypto.getRandomValues(new Uint8Array(saltLength));
    const iv = crypto.getRandomValues(new Uint8Array(ivLength));
    const key = await deriveKey(password, salt);
    const ciphertext = await crypto.subtle.encrypt(
      { name: "AES-GCM", iv, additionalData: header, tagLength: tagLength * 8 },
      key,
      plaintext,
    );
    const backup = new Uint8Array(backupLength);
    backup.set(header);
    backup.set(salt, header.length);
    backup.set(iv, header.length + saltLength);
    backup.set(new Uint8Array(ciphertext), header.length + saltLength + ivLength);
    return backup;
  } finally {
    plaintext.fill(0);
  }
}

export async function withDecryptedPqcSeed<T>(
  backup: Uint8Array,
  password: string,
  useSeed: (seed: Uint8Array) => T | Promise<T>,
): Promise<T> {
  if (
    backup.length !== backupLength ||
    header.some((byte, index) => byte !== backup[index])
  ) {
    throw new Error("Unsupported Locus PQC backup");
  }
  const bytes = Uint8Array.from(backup);
  const salt = bytes.slice(header.length, header.length + saltLength);
  const iv = bytes.slice(header.length + saltLength, header.length + saltLength + ivLength);
  const ciphertext = bytes.slice(header.length + saltLength + ivLength);
  const key = await deriveKey(password, salt);
  let seed: Uint8Array;
  try {
    seed = new Uint8Array(await crypto.subtle.decrypt(
      { name: "AES-GCM", iv, additionalData: header, tagLength: tagLength * 8 },
      key,
      ciphertext,
    ));
  } catch {
    throw new Error("The Locus PQC backup or password is invalid");
  }
  try {
    return await useSeed(seed);
  } finally {
    seed.fill(0);
  }
}
